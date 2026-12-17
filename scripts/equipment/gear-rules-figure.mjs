// @ts-check
/* global game */
/**
 * The world figure that stores the eight `equipment` tables and the class
 * builder's armour limits (`thiefLimits`) a reader at rest needs without a
 * load: the shield forms, the dual weapon style, the heavy helmet, the unarmed
 * strike's die, the weapon-switch costs, the sizes Weapon Finesse takes, the
 * non-proficient package and the limits, each with the page it was read from.
 * The loadout's hold and veto, the wear and Defend reads, the armour verdict of
 * an ability and a sheet's hypothetical armour class all read them
 * synchronously, where no entry can load a table first. The figure keeper (`lib/rules/figure-keeper.mjs`)
 * recomputes it when one of them is written and at the first lowest-GM `ready`
 * after an update. `module.mjs` imports this file for that registration alone.
 *
 * A reader asks `gearRule` and `gearCite`: the table where it is in hand, else
 * the stored figure, else null (the loadout's own figure derives from these
 * tables, and the keeper orders no two figures, so the table answers first). A
 * null member is "not imported"; `gearRulesKnown` says whether a null can
 * mean that. A change to what `computeWorld` stores raises `version`.
 *
 * This file imports lib leaves, `constants.mjs` and the builder's id only: the readers import it,
 * and its parsers live here so that none of them is read back from a reader at
 * module level.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { BUILDER_DOC_ID } from "../classes/builder-logic.mjs";
import { citeOf, inHand, optTable } from "../lib/tables.mjs";
import { ACCESS_COSTS } from "../lib/vocab.mjs";
import { numOrNull } from "../lib/util.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { ABSENT } from "../lib/rules/stored-figure.mjs";
import { WorldFigure, storedWorldFigure } from "../lib/rules/world-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";

/** The id of the figure, and the setting that holds it (`worldFigureKey` written out). */
const GEAR_FIGURE = "gearRules";

/** The setting of the gear figure. */
const SETTING_GEAR_RULES = "figureGearRules";

/** The figure's version: raised when `computeWorld` stores something it did not, so the keeper recomputes a stored one. */
const GEAR_FIGURE_VERSION = 3;

/** The full key of that setting, as a `createSetting`/`updateSetting` hook names it. */
export const GEAR_RULES_SETTING_KEY = `${MODULE_ID}.${SETTING_GEAR_RULES}`;

/**
 * The tables of the `equipment` document the figure stores, by what each is.
 * Written as literals in `module.mjs` `expectTables` as well, since the
 * producers gate reads that call from source.
 */
export const GEAR_TABLES = Object.freeze({
  forms: "shieldVariants",
  dualStyle: "dualWeaponStyle",
  helm: "heavyHelm",
  unarmed: "unarmedStrike",
  switch: "weaponSwitch",
  finesse: "weaponFinesse",
  penalty: "nonProficientUse",
  attackThrow: "zeroLevelAttackThrow",
});

/** The raw table of the class-builder document the armour limits are read from. */
export const THIEF_LIMITS_TABLE = "thiefLimits";

/** The steps whose cost the `weaponSwitch` table gives (RR p. 294). */
export const SWITCH_STEPS = Object.freeze(["sheatheDraw", "sheathe", "drop", "pickUp", "readyShield"]);

/** @typedef {Record<string, unknown>} ShieldProfile one form's profile as the table holds it */

/** @typedef {{surprise: number | null, listening: number | null, mortalWounds: number | null}} HelmFigures */

/**
 * What the figure stores.
 * @typedef {object} GearRules
 * @property {Record<string, ShieldProfile> | null} forms the shield forms, a row that did not read dropped
 * @property {number | null} dualStyle
 * @property {HelmFigures} helm
 * @property {string | null} unarmedDie
 * @property {Record<string, string | null>} switch each step's `ACCESS_COSTS` id
 * @property {string[]} finesseSizes
 * @property {{penalty: number | null, attackThrow: number | null}} nonProficient
 * @property {Record<string, unknown> | null} thiefLimits the merged armour limits table of the class builder, parsed by `armour-limits.mjs`
 * @property {Record<string, string | null>} cites the page each table was read from, by table id
 */

/** The member of `GearRules` each table feeds, apart from `cites`. */
const MEMBER_TABLES = Object.freeze({
  forms: [GEAR_TABLES.forms],
  dualStyle: [GEAR_TABLES.dualStyle],
  helm: [GEAR_TABLES.helm],
  unarmedDie: [GEAR_TABLES.unarmed],
  switch: [GEAR_TABLES.switch],
  finesseSizes: [GEAR_TABLES.finesse],
  nonProficient: [GEAR_TABLES.penalty, GEAR_TABLES.attackThrow],
  thiefLimits: [THIEF_LIMITS_TABLE],
});

/**
 * The document one table is read from: the class builder's for the armour limits, `equipment` for the rest.
 * @param {string} table
 * @returns {string}
 */
const docOfTable = (table) => (table === THIEF_LIMITS_TABLE ? BUILDER_DOC_ID : RULEDATA_DOC);

/** Every table the figure reads. */
const ALL_TABLES = Object.freeze(Object.values(GEAR_TABLES));

/**
 * One table of the `equipment` document as the registry holds it now.
 * @param {string} table
 * @returns {Record<string, unknown>} the table, or `{}`
 */
function rowOf(table) {
  const row = optTable(RULEDATA_DOC, table);
  return isRecord(row) ? row : {};
}

/**
 * `text` as the unarmed strike's die, or null: a die is `NdM` and nothing else.
 * @param {unknown} text
 * @returns {string | null}
 */
export function asUnarmedDie(text) {
  return typeof text === "string" && /^\d*d\d+$/iu.test(text.trim()) ? text.trim() : null;
}

/**
 * One figure of a table as a finite number, `Number`'s reading of what it holds, else null.
 * @param {string} table
 * @param {string} key
 * @returns {number | null}
 */
function finiteOf(table, key) {
  const value = Number(rowOf(table)[key]);
  return Number.isFinite(value) ? value : null;
}

/**
 * The parsers, one per member: each reads its table from the registry and answers what `GearRules` holds for it.
 * @type {{[K in keyof typeof MEMBER_TABLES]: () => GearRules[K]}}
 */
const PARSERS = {
  forms() {
    const table = optTable(RULEDATA_DOC, GEAR_TABLES.forms);
    if (!isRecord(table)) return null;
    const forms = Object.entries(table).filter(([, profile]) => isRecord(profile) && !profile["__missing"]);
    return forms.length ? /** @type {Record<string, ShieldProfile>} */ (Object.fromEntries(forms)) : null;
  },
  dualStyle: () => numOrNull(rowOf(GEAR_TABLES.dualStyle)["attack"]),
  helm() {
    const row = rowOf(GEAR_TABLES.helm);
    return { surprise: numOrNull(row["surprise"]), listening: numOrNull(row["listening"]), mortalWounds: numOrNull(row["mortalWounds"]) };
  },
  unarmedDie: () => asUnarmedDie(rowOf(GEAR_TABLES.unarmed)["damage"]),
  switch() {
    const row = rowOf(GEAR_TABLES.switch);
    return Object.fromEntries(SWITCH_STEPS.map((step) => {
      const value = row[step];
      return [step, typeof value === "string" && Object.hasOwn(ACCESS_COSTS, value) ? value : null];
    }));
  },
  finesseSizes() {
    const list = rowOf(GEAR_TABLES.finesse)["sizes"];
    return Array.isArray(list) ? /** @type {unknown[]} */ (list).flatMap((size) => (typeof size === "string" && size !== "" ? [size] : [])) : [];
  },
  nonProficient: () => ({ penalty: finiteOf(GEAR_TABLES.penalty, "zeroLevelPenalty"), attackThrow: finiteOf(GEAR_TABLES.attackThrow, "attackThrow") }),
  thiefLimits() {
    const table = optTable(BUILDER_DOC_ID, THIEF_LIMITS_TABLE);
    return isRecord(table) ? table : null;
  },
};

/**
 * The figure as computed from the tables in hand.
 * @returns {GearRules}
 */
function computeFigure() {
  return {
    forms: PARSERS.forms(),
    dualStyle: PARSERS.dualStyle(),
    helm: PARSERS.helm(),
    unarmedDie: PARSERS.unarmedDie(),
    switch: PARSERS.switch(),
    finesseSizes: PARSERS.finesseSizes(),
    nonProficient: PARSERS.nonProficient(),
    thiefLimits: PARSERS.thiefLimits(),
    cites: Object.fromEntries([...ALL_TABLES, THIEF_LIMITS_TABLE].map((table) => [table, citeOf(docOfTable(table), table)])),
  };
}

/**
 * One member of the gear rules as a reader at rest reads it: the table where it
 * is in hand (it starts no load), else the stored figure, else null.
 * @template {keyof typeof MEMBER_TABLES} K
 * @param {K} key
 * @returns {GearRules[K] | null}
 */
export function gearRule(key) {
  const doc = key === "thiefLimits" ? BUILDER_DOC_ID : RULEDATA_DOC;
  if (inHand(doc, [...MEMBER_TABLES[key]])) return /** @type {GearRules[K]} */ (PARSERS[key]());
  const stored = /** @type {Partial<GearRules> | null} */ (storedWorldFigure(GEAR_FIGURE));
  return stored?.[key] ?? null;
}

/**
 * The page one gear table was read from, for a tooltip: read from the registry
 * where the table is in hand, else the stored page, else null (a Judge's
 * override and no import have none).
 * @param {string} table one of `GEAR_TABLES`, or `THIEF_LIMITS_TABLE`
 * @returns {string | null}
 */
export function gearCite(table) {
  if (inHand(docOfTable(table), [table])) return citeOf(docOfTable(table), table);
  const stored = /** @type {Partial<GearRules> | null} */ (storedWorldFigure(GEAR_FIGURE));
  return stored?.cites?.[table] ?? null;
}

/**
 * Whether the gear rules are known: the keeper has stored them, or every table is in hand to read them from. A writer derived from them writes nothing while this is false, since a null member then means "not computed yet" and not "not imported".
 * @returns {boolean}
 */
export function gearRulesKnown() {
  return Boolean(storedWorldFigure(GEAR_FIGURE)) || inHand(RULEDATA_DOC, [...ALL_TABLES]);
}

/**
 * The world's setting store as this file registers into it: the module's own keys are not in Foundry's setting types.
 * @typedef {{register: (scope: string, key: string, data: object) => unknown}} SettingStore
 */

/** @returns {SettingStore} the game's settings */
const settingStore = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/** The nine tables' figures. */
class GearRulesFigure extends WorldFigure {
  id = GEAR_FIGURE;

  version = GEAR_FIGURE_VERSION;

  tables = { [RULEDATA_DOC]: [...ALL_TABLES], [BUILDER_DOC_ID]: [THIEF_LIMITS_TABLE] };

  absent = ABSENT.BLANK;

  /** @override */
  install() {
    settingStore().register(MODULE_ID, SETTING_GEAR_RULES, { scope: "world", config: false, type: Object, default: {} });
  }

  /** @override */
  computeWorld() {
    return computeFigure();
  }
}

/** The gear figure, registered with the keeper. */
figureKeeper.register(new GearRulesFigure());
