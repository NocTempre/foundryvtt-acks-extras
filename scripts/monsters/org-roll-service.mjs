/**
 * What the Group generator window reads before anything is rolled: the choices the page leaves
 * to the Judge that the picked variant can reach, what a Roll of it will make, and the options of
 * a unit's slots. Everything is read from the family
 * template and the pure readers in `organisation-preview.mjs`; nothing is rolled and nothing
 * is written. Every string it returns is worded here, from imported labels and lang keys.
 */
import { MODULE_ID } from "./constants.mjs";
import { RECIPE_BODIES } from "./config.mjs";
import { makeLoc } from "../lib/util.mjs";
import { roleNamed } from "../lib/placed-values.mjs";
import { registryBands } from "../lib/template-bands.mjs";
import { axesOf, variantOptionOf } from "../lib/template-logic.mjs";
import { recipeFrom, roleOfCell, splitShares } from "./organisation-logic.mjs";
import { troopOptions } from "./org-chart-logic.mjs";
import { reachedWords } from "./encounter-recipe.mjs";
import { GEAR_AXIS, GRADE_SOURCE, TRAIT_AXIS, TROOP_AXIS, importedOrganisation } from "./organisation.mjs";
import { silentChoices, slotOptions, slotUnit, willMake } from "./organisation-preview.mjs";

const loc = makeLoc("ACKS-MONSTERS");

/** The family's `variant` axis option for a key, with the encounter line it carries (or null). */
function encounterOf(family, variant) {
  return variantOptionOf(family, variant)?.flags?.[MODULE_ID]?.extras?.encounter ?? null;
}

/** The optional rule each organisation axis stands for: a rule is offered, and applies, only where the family carries its axis. */
const RULE_AXES = Object.freeze({ troops: TROOP_AXIS, traits: TRAIT_AXIS, gear: GEAR_AXIS });

/**
 * Which optional rules a family can apply: each of `troops`, `traits` and `gear` is true only
 * where the family template lists the axis it works through.
 * @param {Actor|null} family
 * @returns {{troops: boolean, traits: boolean, gear: boolean}}
 */
export function rulesCarried(family) {
  const keys = new Set(axesOf(family).map((a) => a.key));
  return Object.fromEntries(Object.entries(RULE_AXES).map(([rule, axis]) => [rule, keys.has(axis)]));
}

/**
 * The documents a roll of the recipe makes, read from the unit words the state's line walks:
 * a group for each unit, a faction card where the chain holds units of units (the shape of a
 * village; whether the throw lands on one is the roll's own test, so it is "possible"), and a
 * treasure pot where the state is a lair or may be one.
 * @returns {{key: string}[]}
 */
function documentsOf({ recipe, encounter, context, state }) {
  const sides = state === "chance" ? ["lair", "wandering"] : [state];
  const chains = sides.map((side) => reachedWords({ recipe, encounter, context, state: side }));
  const out = [{ key: "groups" }];
  if (chains.some((chain) => chain.length >= 3)) out.push({ key: "faction" });
  if (state !== "wandering") out.push({ key: "pot" });
  return out;
}

/**
 * The recipe's leader parts whose figures the leaders table gives: this variant's own `table` cell stands for the rank, and the table still holds its figures.
 * @param {{key: string, role?: string, source?: {templateCell?: string}}[]} recipe
 * @param {{rows: {label: string, cells: Record<string, unknown>}[]}} leaders
 * @param {Actor} family
 * @param {string} variant
 * @returns {Set<string>} part keys
 */
function gradedParts(recipe, leaders, family, variant) {
  const { cells = [] } = /** @type {{cells?: {key: string}[]}} */ (family.system);
  const graded = new Set(cells.map((c) => c.key));
  const ranks = new Set(leaders.rows.filter((r) => r.cells[variant]).map((r) => roleNamed(r.label)).filter((role) => graded.has(`${variant}|${role}|${GRADE_SOURCE}`)));
  return new Set(recipe.filter((p) => p.role === "leader" && ranks.has(roleOfCell(p.source?.templateCell))).map((p) => p.key));
}

/**
 * The tip of each part a table gives in place of the family's own page, as a lang key.
 * @param {{key: string, basis?: string}[]} recipe
 * @param {Set<string>} graded
 * @returns {Map<string, string>} by part key
 */
function tablesOf(recipe, graded) {
  /** @type {Map<string, string>} */
  const tables = new Map();
  for (const { key, basis } of recipe) if (basis === "table") tables.set(key, "organisation.willMake.villageTip");
  for (const key of graded) tables.set(key, "organisation.willMake.gradeTip");
  return tables;
}

/** The readings the Group generator window draws. */
export const orgRollService = {
  /**
   * The window's two readings and the unit slots for a variant at the picks made so far.
   * `slots` are the empty unit rows the window's Units section lists, each its key, its depth below the chart's top
   * and the word the top row holds; `slotUnits` answers each the unit word a Roll of that row rolls.
   * @param {{family: Actor, variant: string, context?: string, state?: string, rules?: object, chosen?: object, leaderSource?: string, villageSource?: string, slots?: {key: string, depth: number, topKind?: string}[]}} args
   * @returns {{choices: object[], make: {line: object|null, rows: object[]}, shares: object[], troops: object[], special: string, slotUnits: Object<string, {word: string, sure: boolean}>, carried: {troops: boolean, traits: boolean, gear: boolean}, documents: {key: string}[]}|null} `shares` are the ones the evaluator splits by in this state and under these rules (a rule the family has no axis for is read as off), `special` the share a troop pick is read for (blank where none is), `carried` the rules the family has an axis for, `documents` what a roll makes; null where the variant carries no encounter line
   */
  describe({ family, variant, context = "wilderness", state = "wandering", rules: asked = {}, chosen = {}, leaderSource = "", villageSource = "page", slots = [] } = {}) {
    const encounter = encounterOf(family, variant);
    if (!encounter) return null;
    const carried = rulesCarried(family);
    const rules = Object.fromEntries(Object.keys(RULE_AXES).map((k) => [k, Boolean(asked[k]) && carried[k]]));
    const org = importedOrganisation();
    /** @type {object[]} */
    const printed = encounter.recipe ?? [];
    const recipe = recipeFrom(printed, { org, variant, villageSource });
    const graded = leaderSource === GRADE_SOURCE ? gradedParts(recipe, org.leaders, family, variant) : /** @type {Set<string>} */ (new Set());
    const tables = tablesOf(recipe, graded);
    const { shares: imported } = splitShares({ org, rules });
    const { shares, troopShare } = slotOptions({ recipe, encounter, context, state, shares: imported });
    const choices = silentChoices({ recipe, rules, chosen, splitting: shares.length > 0 }).map((c) => ({
      name: c.group ? `branch:${c.group}` : c.key,
      label: c.group ? loc("organisation.choice.branch", { group: c.group }) : loc(`organisation.choice.${c.key}`),
      tip: loc(c.group ? "organisation.choice.branchTip" : `organisation.choice.${c.key}Tip`),
      options: c.options.map((o) => ({ key: o.key, label: o.label ?? loc(`organisation.choiceOption.${c.key}.${o.key}`), selected: o.key === c.current })),
    }));
    const made = willMake({ recipe, encounter, context, state, chosen, shares: imported, shareCite: org.organisation?.cite ?? "" });
    // What a for-every row counts: the label of the part its key names, every body of the unit where the key is `RECIPE_BODIES`, else the key as printed.
    const countedOf = (key) => recipe.find((p) => p.key === key)?.label || (key === RECIPE_BODIES ? loc("organisation.willMake.ofBodies") : key);
    const rows = made.rows.map((r) => {
      const formula = r.forEvery ? loc("organisation.willMake.every", { formula: r.formula, n: r.forEvery, of: countedOf(r.of) }) : r.formula;
      const tableTip = tables.get(r.key);
      const cite = graded.has(r.key) ? org.leaders.cite : r.cite;
      return {
        label: r.label,
        table: tableTip ? loc("organisation.willMake.table") : "",
        formula,
        cite,
        chance: r.chance == null ? "" : loc("organisation.willMake.chance", { n: r.chance }),
        // A for-every row's tip names its parts (the die, the block size, what is counted) beside the page.
        tip: loc(tableTip ?? "organisation.willMake.rowTip", { label: r.forEvery ? `${r.label} (${formula})` : r.label, cite }),
      };
    });
    const line = made.line ? { text: `${made.line.noun} ${made.line.number}`, tip: loc("organisation.willMake.lineTip", { where: `${variant}, ${context}, ${state}` }) } : null;
    const slotUnits = Object.fromEntries(slots.map((s) => [s.key, slotUnit({ recipe, encounter, context, state, topKind: s.topKind ?? "", depth: s.depth })]));
    const system = family?.system?.toObject?.() ?? family?.system;
    return { choices, make: { line, rows }, shares, troops: troopOptions({ system, variant, bandOf: registryBands() }), special: troopShare, slotUnits, carried, documents: documentsOf({ recipe, encounter, context, state }) };
  },
};
