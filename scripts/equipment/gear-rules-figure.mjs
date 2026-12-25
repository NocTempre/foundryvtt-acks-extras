// @ts-check
/**
 * The gear rules as an instance figure: each character and monster actor stores,
 * at `flags["acks-extras"].gearRules`, the twelve `equipment` tables and the
 * class builder's armour limits (`thiefLimits`) its readers need: the shield
 * forms, the dual weapon style, the heavy helmet, the unarmed strike's die, the
 * weapon-switch costs, the sizes Weapon Finesse takes, the non-proficient
 * package, what gear adds to a throw, what aiming by a mirror does, what garlic does, the save wolfsbane asks for and the limits, each with the page it was read from. The figure
 * keeper (`lib/rules/figure-keeper.mjs`) stamps a new actor in its own create
 * and recomputes every actor when one of the tables is written. `module.mjs`
 * imports this file for that registration alone.
 *
 * A reader asks `gearRule` and `gearCite` for a holder (an actor, or an item,
 * which reads its owner) and reads that stamp alone, never a table; a null
 * member is "not imported", and `gearRulesKnown` says whether the holder
 * carries a stamp at all. A keeper's compute reads the tables through
 * `gearRulesTableFigure`. A change to what the stamp holds raises `version`.
 *
 * This file imports lib leaves, `constants.mjs` and the builder's id only: the readers import it,
 * and its parsers live here so that none of them is read back from a reader at
 * module level.
 */
import { BUILDER_DOC_ID } from "../classes/builder-logic.mjs";
import { citeOf, isOverridden, optTable } from "../lib/tables.mjs";
import { ACCESS_COSTS, ACTOR_TYPE, carryOwner } from "../lib/vocab.mjs";
import { numOrNull } from "../lib/util.mjs";
import { SAVE_KINDS } from "../lib/conditions.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { ABSENT } from "../lib/rules/stored-figure.mjs";
import { instanceFigure, storedFigure } from "../lib/rules/instance-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";

/** The id of the figure, and the key of its flag. */
export const GEAR_FIGURE = "gearRules";

/** The figure's version: raised when the stamp holds something it did not, so the keeper recomputes every actor's. */
const GEAR_FIGURE_VERSION = 8;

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
  aids: "gearAids",
  mirror: "mirrorAim",
  garlic: "garlicWard",
  wolfsbane: "wolfsbaneStrike",
});

/** The raw table of the class-builder document the armour limits are read from. */
export const THIEF_LIMITS_TABLE = "thiefLimits";

/** The steps whose cost the `weaponSwitch` table gives (RR p. 294). */
export const SWITCH_STEPS = Object.freeze(["sheatheDraw", "sheathe", "drop", "pickUp", "readyShield"]);

/** @typedef {Record<string, unknown>} ShieldProfile one form's profile as the table holds it */

/** @typedef {{surprise: number | null, listening: number | null, mortalWounds: number | null}} HelmFigures */

/** @typedef {{gear: string, helps: string, bonus: number}} GearAid what a piece of gear, known by the words in its name, adds to the throws `helps` names */

/**
 * What the stamp holds.
 * @typedef {object} GearRules
 * @property {Record<string, ShieldProfile> | null} forms the shield forms, a row that did not read dropped
 * @property {number | null} dualStyle
 * @property {HelmFigures} helm
 * @property {string | null} unarmedDie
 * @property {Record<string, string | null>} switch each step's `ACCESS_COSTS` id
 * @property {string[]} finesseSizes
 * @property {{penalty: number | null, attackThrow: number | null}} nonProficient
 * @property {GearAid[]} aids
 * @property {number | null} mirror what aiming by a mirror does to an attack throw
 * @property {number | null} garlic what garlic does to a vampire's attack throw
 * @property {{save: string | null, rounds: number | null}} wolfsbane the save a lycanthrope struck with wolfsbane makes, a key of `SAVE_KINDS`, and the rounds it then flees
 * @property {Record<string, unknown> | null} thiefLimits the merged armour limits table of the class builder, parsed by `armour-limits.mjs`
 * @property {Record<string, string | null>} cites the page each table was read from, by table id
 */

/** @typedef {Exclude<keyof GearRules, "cites">} GearMember a member of the stamp that is a figure */

/**
 * The document one table is read from: the class builder's for the armour limits, `equipment` for the rest.
 * @param {string} table
 * @returns {string}
 */
const docOfTable = (table) => (table === THIEF_LIMITS_TABLE ? BUILDER_DOC_ID : RULEDATA_DOC);

/** Every table of the `equipment` document the figure reads. */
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
 * `value` as a saving throw's key, or null.
 * @param {unknown} value
 * @returns {string | null}
 */
function saveKey(value) {
  return SAVE_KINDS.find((kind) => kind === value) ?? null;
}

/**
 * What wolfsbane does, off its table's row or the stamp.
 * @param {unknown} row
 * @returns {GearRules["wolfsbane"]}
 */
function wolfsbaneOf(row) {
  const said = isRecord(row) ? row : {};
  return { save: saveKey(said["save"]), rounds: numOrNull(said["rounds"]) };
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
 * The words of a list, a blank or non-word entry dropped.
 * @param {unknown} list
 * @returns {string[]}
 */
const wordsOf = (list) => (Array.isArray(list) ? /** @type {unknown[]} */ (list).flatMap((word) => (typeof word === "string" && word !== "" ? [word] : [])) : []);

/**
 * The rows of the gear aids that name a piece, a throw and a figure.
 * @param {unknown} rows
 * @returns {GearAid[]}
 */
const aidsOf = (rows) => (Array.isArray(rows) ? /** @type {unknown[]} */ (rows) : []).flatMap((row) => {
  if (!isRecord(row)) return [];
  const { gear, helps } = row;
  const bonus = numOrNull(row["bonus"]);
  return typeof gear === "string" && gear !== "" && typeof helps === "string" && bonus !== null ? [{ gear, helps, bonus }] : [];
});

/**
 * The parsers, one per member: each reads its table from the registry and answers what `GearRules` holds for it.
 * @type {{[K in GearMember]: () => GearRules[K]}}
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
  finesseSizes: () => wordsOf(rowOf(GEAR_TABLES.finesse)["sizes"]),
  nonProficient: () => ({ penalty: finiteOf(GEAR_TABLES.penalty, "zeroLevelPenalty"), attackThrow: finiteOf(GEAR_TABLES.attackThrow, "attackThrow") }),
  aids: () => aidsOf(rowOf(GEAR_TABLES.aids)["rows"]),
  mirror: () => numOrNull(rowOf(GEAR_TABLES.mirror)["attack"]),
  garlic: () => numOrNull(rowOf(GEAR_TABLES.garlic)["attack"]),
  wolfsbane: () => wolfsbaneOf(rowOf(GEAR_TABLES.wolfsbane)),
  thiefLimits() {
    const table = optTable(BUILDER_DOC_ID, THIEF_LIMITS_TABLE);
    return isRecord(table) ? table : null;
  },
};

/**
 * The gear rules read from the tables in hand: what the keeper stamps. Reads the tables, so it is for a caller with them in hand.
 * @returns {GearRules}
 */
export function gearRulesTableFigure() {
  return {
    forms: PARSERS.forms(),
    dualStyle: PARSERS.dualStyle(),
    helm: PARSERS.helm(),
    unarmedDie: PARSERS.unarmedDie(),
    switch: PARSERS.switch(),
    finesseSizes: PARSERS.finesseSizes(),
    nonProficient: PARSERS.nonProficient(),
    aids: PARSERS.aids(),
    mirror: PARSERS.mirror(),
    garlic: PARSERS.garlic(),
    wolfsbane: PARSERS.wolfsbane(),
    thiefLimits: PARSERS.thiefLimits(),
    cites: Object.fromEntries([...ALL_TABLES, THIEF_LIMITS_TABLE].map((table) => [table, isOverridden(docOfTable(table), table) ? null : citeOf(docOfTable(table), table)])),
  };
}

/**
 * The merged armour limits table of the class builder as the registry holds it now, null where none is imported. Reads the table, so it is for a caller that loaded it (the importer's binding).
 * @returns {GearRules["thiefLimits"]}
 */
export const thiefLimitsTableFigure = () => PARSERS.thiefLimits();

/**
 * The shield forms as the registry holds the `shieldVariants` table now, null where none is imported. Reads the table, so it is for a caller that loaded it.
 * @returns {GearRules["forms"]}
 */
export const shieldFormsTableFigure = () => PARSERS.forms();

/**
 * The heavy helmet's figures as the registry holds the `heavyHelm` table now. Reads the table, so it is for a caller that loaded it.
 * @returns {GearRules["helm"]}
 */
export const helmTableFigure = () => PARSERS.helm();

/**
 * The unarmed strike's die as the registry holds the table now, null where none is imported. Reads the table, so it is for a caller that loaded it.
 * @returns {GearRules["unarmedDie"]}
 */
export const unarmedDieTableFigure = () => PARSERS.unarmedDie();

/**
 * The readers, one per member: each narrows what a stamp holds to what `GearRules` says it is.
 * @type {{[K in GearMember]: (stored: unknown) => GearRules[K]}}
 */
const READERS = {
  forms: (stored) => (isRecord(stored) ? Object.fromEntries(Object.entries(stored).flatMap(([form, profile]) => (isRecord(profile) ? [[form, profile]] : []))) : null),
  dualStyle: numOrNull,
  helm: (stored) => {
    const row = isRecord(stored) ? stored : {};
    return { surprise: numOrNull(row["surprise"]), listening: numOrNull(row["listening"]), mortalWounds: numOrNull(row["mortalWounds"]) };
  },
  unarmedDie: asUnarmedDie,
  switch: (stored) => {
    const row = isRecord(stored) ? stored : {};
    return Object.fromEntries(SWITCH_STEPS.map((step) => {
      const cost = row[step];
      return [step, typeof cost === "string" ? cost : null];
    }));
  },
  finesseSizes: wordsOf,
  nonProficient: (stored) => {
    const row = isRecord(stored) ? stored : {};
    return { penalty: numOrNull(row["penalty"]), attackThrow: numOrNull(row["attackThrow"]) };
  },
  aids: aidsOf,
  mirror: numOrNull,
  garlic: numOrNull,
  wolfsbane: wolfsbaneOf,
  thiefLimits: (stored) => (isRecord(stored) ? stored : null),
};

/**
 * One member of the gear rules a holder's actor stores, null where it stores no stamp.
 * @template {GearMember} K
 * @param {K} key
 * @param {unknown} holder an actor, or an item, which reads its owner's stamp
 * @returns {GearRules[K] | null}
 */
export function gearRule(key, holder) {
  const stored = storedFigure(carryOwner(holder), GEAR_FIGURE);
  return stored ? READERS[key](stored[key]) : null;
}

/**
 * The page one gear table was read from, for a tooltip: the stamp's page, else
 * null (a table the Judge changed and no import have none).
 * @param {string} table one of `GEAR_TABLES`, or `THIEF_LIMITS_TABLE`
 * @param {unknown} holder an actor, or an item, which reads its owner's stamp
 * @returns {string | null}
 */
export function gearCite(table, holder) {
  const cites = storedFigure(carryOwner(holder), GEAR_FIGURE)?.["cites"];
  const cite = isRecord(cites) ? cites[table] : null;
  return typeof cite === "string" ? cite : null;
}

/**
 * Whether the holder's actor stores the gear rules. A writer derived from them writes nothing while this is false, since a null member then means "not computed yet" and not "not imported".
 * @param {unknown} holder an actor, or an item, which reads its owner's stamp
 * @returns {boolean}
 */
export function gearRulesKnown(holder) {
  return storedFigure(carryOwner(holder), GEAR_FIGURE) !== null;
}

/**
 * The actor types that store the gear rules.
 * @type {Set<string>}
 */
const GEARED_TYPES = new Set([ACTOR_TYPE.character, ACTOR_TYPE.monster]);

/** The gear figure, registered with the keeper. */
figureKeeper.register(
  instanceFigure({
    id: GEAR_FIGURE,
    version: GEAR_FIGURE_VERSION,
    documentName: "Actor",
    flagKey: GEAR_FIGURE,
    applies: (actor) => GEARED_TYPES.has(String(actor.type)),
    tables: { [RULEDATA_DOC]: [...ALL_TABLES], [BUILDER_DOC_ID]: [THIEF_LIMITS_TABLE] },
    absent: ABSENT.BLANK,
    compute: gearRulesTableFigure,
  }),
);
