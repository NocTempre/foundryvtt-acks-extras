// @ts-check
/**
 * An encounter recipe from what a creature's own Combat and Ecology prose and
 * its encounter lines state: the parts a group is made of, as data the recipe
 * engine evaluates (`extras.encounter.recipe`). Pure. An entry states each part
 * and where its figures and words stand in a section's text (`recipeCells`,
 * read by `placed-values.mjs`), so no figure and no word of the page ships. A
 * part with a place that does not read is left out, and a creature that states
 * no part has no recipe at all: the unit sizes the encounter lines give join
 * only a recipe the prose started.
 *
 * Part shape (`monsters/monster-extras.mjs` declares it): `key`, `label` (the
 * word as printed), `role` (`RECIPE_ROLES`), `source` (the creature the part
 * is made of: `templateCell` names a Role cell of the family template, `name`
 * a creature as printed), `count` (`dice` or `literal`; `ratioOf` with
 * `percent` and `round` for a share of another part, `"unit"` being a share of
 * the units the sentence names, counted in whole units (the gangs of a
 * warband, the warbands of a lair or village) and rounded as printed;
 * `perUnit` for a count rolled once per unit; `forEvery` with `ratioOf` and a
 * `dice` or `literal` for a count thrown once for every so many of `ratioOf`,
 * `RECIPE_BODIES` naming every body of the unit),
 * `chance` (percent, null for always), `when` (the units, and state and place
 * where a line fixes them, or a guard sentence names its one place), `branch` (parts of one group are alternatives, a
 * band naming the share of a die where the page prints one), `moraleWhileAlive`
 * (a bonus while the part lives), `cite` and `basis` (`page`; `table` is the
 * evaluator's, for a printed table). A rounding the page does not print is
 * left blank. `origin` is `REGISTER_ORIGIN` on every part this reader writes: a
 * repair replaces a part that carries it and keeps one a hand changed (its
 * origin blank).
 */
import { REGISTER_ORIGIN } from "../lib/magic-vocab.mjs";
import { noteBlank } from "./blank-reads.mjs";
import { valueOf } from "./placed-values.mjs";

/** @typedef {import("./placed-values.mjs").Place} Place */
/** @typedef {{number?: Place, percent?: Place, round?: Place, perUnit?: Place, forEvery?: Place}} CountPlaces */
/**
 * One part as an entry states it: the section its places stand in, its kind (`KINDS`), the Role cell it is
 * (`role`) or is equal to (`as`), what a share or a block count is of, and the group its alternatives share.
 * @typedef {{in: string, kind: string, role?: string, as?: string, of?: string, or?: string, label: Place, units: Place[], count?: CountPlaces, chance?: Place, place?: Place, morale?: Place}} PartCells
 */
/** @typedef {{number?: string, percent?: number, round?: string, perUnit?: string, forEvery?: number}} CountRead */
/** @typedef {{kind: string, role: string, as: string, of: string, or: string, label: string, units: string[], count: CountRead, chance: number|null, place: string, morale: number|null}} PartRead a part's own values, its places read */
/** @typedef {{dice: string, literal: number|null, ratioOf: string, percent: number|null, round: string, perUnit: string, forEvery: number|null}} Count */
/** @typedef {{uuid: string, templateCell: string, stat: string, name: string}} Source */
/** @typedef {{key: string, origin: string, label: string, role: string, source: Source, count: Count, chance: number|null, when: {state: string, place: string, units: string[]}, branch: {group: string, band: string}, moraleWhileAlive: number|null, fixedHp: null, cite: string, basis: string}} RecipePart */
/** @typedef {{number?: string, noun?: string, unit?: string}} Side */
/** @typedef {{[place: string]: {[state: string]: Side|undefined}|undefined}} Encounter */

/** Where every part this reader writes was read from. */
export const RECIPE_BASIS = "page";

/** Each kind of part: the role it plays, the start of its key, and what the local check counts it as. */
const KINDS = Object.freeze({
  split: { role: "body", key: "", counts: "split" },
  leader: { role: "leader", key: "leader-", counts: "leader" },
  dependant: { role: "dependant", key: "dependant-", counts: "dependant" },
  caster: { role: "caster", key: "caster-", counts: "caster" },
  defender: { role: "guard", key: "chieftain-guard", counts: "chieftainGuard" },
  escort: { role: "guard", key: "escort-", counts: "chieftainGuard" },
  guard: { role: "guard", key: "guard-", counts: "guard" },
  captive: { role: "captive", key: "captives", counts: "captive" },
});

/** @type {(kind: string) => {role: string, key: string, counts: string}|undefined} */
const kindOf = (kind) => /** @type {Record<string, {role: string, key: string, counts: string}>} */ (KINDS)[kind];

/**
 * A creature word as a key segment: lowercase letters and digits, runs of anything else one hyphen.
 * @type {(word: string) => string}
 */
const wordKey = (word) =>
  word
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-+|-+$/gu, "");

/**
 * The part's key before a repeat is numbered: its role or, where it names a creature, the creature's word.
 * @type {(cells: {kind: string, role: string, label: string}) => string}
 */
function keyOf({ kind, role, label }) {
  const start = kindOf(kind)?.key ?? "";
  const whole = start && !start.endsWith("-");
  return whole ? start : `${start}${role || wordKey(label)}`;
}

/**
 * The parts an entry states over its sections' texts, their places read; a part with a place that does not
 * read is left out and named in `problems`.
 * @param {PartCells[]} cells the entry's `recipeCells`
 * @param {(section: string) => string} textOf a section's paragraphs joined by one space
 * @returns {{parts: PartRead[], problems: string[]}}
 */
export function readParts(cells, textOf) {
  /** @type {string[]} */
  const problems = [];
  const parts = cells.flatMap(({ in: section, kind, role = "", as = "", of = "", or = "", ...places }, i) => {
    const read = valueOf(/** @type {import("./placed-values.mjs").Tree} */ (places), textOf(section), String);
    if (!read || !kindOf(kind)) {
      problems.push(`part ${i + 1} (${kind} ${role}) does not read`);
      return [];
    }
    return [/** @type {PartRead} */ ({ count: {}, chance: null, place: "", morale: null, ...read, kind, role, as, of, or })];
  });
  return { parts, problems };
}

/**
 * What a cookbook entry found by its id states of a recipe.
 * @param {unknown} found
 */
export const recipeCellsOf = (found) => /** @type {{entry?: {recipeCells?: PartCells[]}}|null|undefined} */ (found)?.entry?.recipeCells;

/**
 * The parts of a group an executed creature's fields hold.
 * @param {unknown} node
 */
export const groupPartsOf = (node) => /** @type {{fields: {groupParts?: PartRead[]}}} */ (node).fields.groupParts;

/**
 * The parts an entry's prose states, what does not read noted; undefined where the entry states none.
 * @param {PartCells[]|undefined} cells the entry's `recipeCells`
 * @param {(section: string) => string} textOf
 * @param {string} id
 * @returns {PartRead[]|undefined}
 */
export function statedParts(cells, textOf, id) {
  if (!cells) return undefined;
  const { parts, problems } = readParts(cells, textOf);
  for (const problem of problems) noteBlank(id, problem);
  return parts;
}

/**
 * A count as the part's `count` fields: a plain figure is a literal, anything else dice.
 * @type {(number: string|undefined) => {dice?: string, literal?: number}}
 */
function numberOf(number) {
  if (!number) return {};
  return /^\d+$/u.test(number) ? { literal: Number(number) } : { dice: number.toLowerCase() };
}

/**
 * One part in the stored shape, every field present. `fixedHp` is always null here: only a Judge types one, and a stored figure then differs from the page's null.
 * @type {(p: {key: string, label: string, role: string, source?: Partial<Source>, count: Partial<Count>, chance?: number|null, units: string[], state?: string, place?: string, group?: string, morale?: number|null, cite: string}) => RecipePart}
 */
const part = ({ key, label, role, source = {}, count, chance = null, units, state = "", place = "", group = "", morale = null, cite }) => ({
  key,
  origin: REGISTER_ORIGIN,
  label,
  role,
  source: { uuid: "", templateCell: "", stat: "", name: "", ...source },
  count: { dice: "", literal: null, ratioOf: "", percent: null, round: "", perUnit: "", forEvery: null, ...count },
  chance,
  when: { state, place, units: [...units] },
  branch: { group, band: "" },
  moraleWhileAlive: morale,
  fixedHp: null,
  cite,
  basis: RECIPE_BASIS,
});

/** The four sides of an encounter, each with the key of the part its size makes. */
const SIDES = ["dungeon", "wilderness"].flatMap((place) => ["wandering", "lair"].map((state) => ({ place, state, key: `size-${place}-${state}` })));

/** @type {ReadonlySet<string>} */
const SIZE_KEYS = new Set(SIDES.map(({ key }) => key));

/**
 * The parts the encounter lines' sizes make: a body count, or the units a side counts.
 * @type {(encounter: Encounter|null, cite: string) => RecipePart[]}
 */
function sizeParts(encounter, cite) {
  return SIDES.flatMap(({ place, state, key }) => {
    const side = encounter?.[place]?.[state];
    if (!side?.number) return [];
    const noun = (side.noun ?? "").trim().toLowerCase();
    const unit = (side.unit ?? "").trim().toLowerCase().replace(/s$/u, "");
    return [part({
      key,
      label: noun,
      role: unit ? "unit" : "body",
      source: unit ? { name: unit } : {},
      count: numberOf(side.number.replaceAll(/\s+/gu, "")),
      units: noun ? [noun] : [],
      state,
      place,
      cite,
    })];
  });
}

/**
 * Each part's key, a creature word that comes again numbered.
 * @type {(parts: PartRead[]) => string[]}
 */
function keysOf(parts) {
  /** @type {string[]} */
  const keys = [];
  for (const read of parts) {
    const base = keyOf(read);
    let key = base;
    for (let n = 2; keys.includes(key); n++) key = `${base}-${n}`;
    keys.push(key);
  }
  return keys;
}

/**
 * A leader or a caster is one where the page counts none.
 * @type {(read: PartRead) => Partial<Count>}
 */
function countFor({ kind, of, count }) {
  const { number, ...rest } = count;
  const own = numberOf(number);
  const one = kind === "leader" || kind === "caster" || (kind === "escort" && !number);
  return { ...(one ? { literal: 1 } : {}), ...own, ...rest, ...(of ? { ratioOf: of } : {}) };
}

/**
 * The recipe a creature's stated parts and encounter lines make. `variant` is
 * the key of the family variant its Role cells are filed under. An empty list
 * where the prose states no part.
 * @param {{parts?: PartRead[], encounter?: Encounter|null, variant?: string, cite?: string}} read
 * @returns {RecipePart[]}
 */
export function encounterRecipe({ parts = [], encounter = null, variant = "", cite = "" }) {
  if (!parts.length) return [];
  /** @type {(role: string) => Partial<Source>} */
  const cell = (role) => ({ templateCell: variant ? `${variant}|${role}` : role });
  const keys = keysOf(parts);
  const stated = parts.map((read, i) => {
    const { kind, role, as, or, label, units, chance, place, morale } = read;
    const same = as || role;
    const source = same ? cell(same) : { name: label };
    return part({
      key: keys[i] ?? "",
      label,
      role: kindOf(kind)?.role ?? "",
      source: kind === "split" ? {} : source,
      count: countFor(read),
      chance,
      units: [...new Set(units)],
      place,
      group: or,
      morale,
      cite,
    });
  });
  return [...sizeParts(encounter, cite), ...stated];
}

/**
 * Every place of a part but its units', which stand where the paragraph says the group is met.
 * @type {(cells: PartCells) => Place[]}
 */
const ownPlaces = ({ label, count = {}, chance, place, morale }) =>
  [label, ...Object.values(count), chance, place, morale].filter((at) => at !== undefined);

/**
 * Where each part of a recipe was read from: `sentences` over a section's text as `{at, to}`, in, the
 * indexes of those that hold a place of the part. Empty where the text no longer reads as the entry states.
 * @param {PartCells[]|undefined} cells the entry's `recipeCells`
 * @param {{[section: string]: {at: number, to: number}[]}} sentences
 * @param {(section: string) => string} textOf
 * @returns {{[key: string]: {field: string, index: number}[]}}
 */
export function partSentences(cells, sentences, textOf) {
  const { parts, problems } = readParts(cells ?? [], textOf);
  if (problems.length) return {};
  const keys = keysOf(parts);
  return Object.fromEntries((cells ?? []).map((stated, i) => {
    const places = ownPlaces(stated);
    const held = (sentences[stated.in] ?? []).flatMap(({ at, to }, index) => (places.some((p) => p.at >= at && p.to <= to) ? [{ field: stated.in, index }] : []));
    return [keys[i] ?? "", held];
  }));
}

/**
 * The part kinds the local check counts, by the key a reader gives each.
 * @type {(p: {key?: string}|null|undefined) => string}
 */
export function partKind(p) {
  const key = p?.key ?? "";
  if (SIZE_KEYS.has(key)) return "size";
  if (key === "archers" || key === "warriors") return "split";
  return Object.values(KINDS).find((kind) => kind.key && key.startsWith(kind.key))?.counts ?? "other";
}

/**
 * `extras` with `encounter.recipe` set to `recipe`, or `extras` as it is when
 * there is none, so a creature whose prose states no part is unchanged.
 * @template {{encounter?: object}} Extras
 * @param {Extras} extras
 * @param {object[]} recipe
 */
export function attachRecipe(extras, recipe) {
  if (!recipe.length) return extras;
  return { ...extras, encounter: { ...extras.encounter, recipe } };
}

/**
 * The `cookbook` stamp's `read` node that keeps the recipe as the import read
 * it (`cookbook.read.recipe`), whole: the copy a held part is compared with and
 * reset from. `{}` where nothing was read, unless `replace` is set, which
 * writes an empty copy so a repair's update (it merges objects, replaces
 * arrays) clears one a former read left.
 * @param {object[]|null|undefined} recipe the parts `encounterRecipe` returned
 * @param {{replace?: boolean}} [options]
 * @returns {{read?: {recipe: object[]}}}
 */
export function recipeReadStamp(recipe, { replace = false } = {}) {
  const parts = Array.isArray(recipe) ? recipe : [];
  if (!parts.length && !replace) return {};
  return { read: { recipe: structuredClone(parts) } };
}

/** @typedef {{families?: {[id: string]: {members?: {id: string, variant?: string}[]}}}} Cookbook */

/**
 * The printed variant label a family declares for a member entry, or null for
 * an entry in no family. `cookbooks` are the loaded cookbooks; the caller
 * folds the label to the key the family template files its cells under.
 * @param {string} id
 * @param {Iterable<Cookbook>|null|undefined} cookbooks
 * @returns {string|null}
 */
export function memberVariant(id, cookbooks) {
  for (const cb of cookbooks ?? []) {
    for (const fam of Object.values(cb.families ?? {})) {
      const member = (fam.members ?? []).find((m) => m.id === id);
      if (member) return member.variant ?? null;
    }
  }
  return null;
}
