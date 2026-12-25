// @ts-check
/**
 * What a monster's attributes, Hit Dice and age do to its figures, and how one
 * is tamed and trained (MM 349-357), from the staging records of the `creatures` document. The order of
 * the sizes, the ages and the attacks is the page's; every figure is the
 * page's, and one not read is blank.
 */
import { roleKey } from "../../lib/animal-training.mjs";
import { CREATURES_DOC, GROWN_AGES, GROWTH_SIZES } from "../../lib/creature-growth.mjs";

/** The document the tables join. */
export const CREATURES_DOC_ID = CREATURES_DOC;

const RULES = Object.freeze(["loadProse", "trickProse", "speedProse", "startProse", "agelessProse", "advanceProse", "beyondProse", "gainProse", "combatantProse", "agePerProse", "ageProse"]);

/** What the taming and the teaching are read from. */
const TEACHING = Object.freeze(["periodProse", "laterProse", "limitProse", "trainerProse", "handProse", "spiritProse", "meetProse", "bondProse", "estrangedProse"]);
/** Each role's paragraph, in the page's order. */
const ROLES = Object.freeze(["roleProse1", "roleProse2", "roleProse3", "roleProse4", "roleProse5", "roleProse6", "roleProse7"]);

/**
 * The engine tables and the raw tables each is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [CREATURES_DOC_ID]: { growthSizes: ["sizeGrid"], growthAges: ["ageGrid", "ageProse", "ageScoreProse"], ageAttacks: ["averageGrid"], creatureRules: [...RULES], trainingRules: [...TEACHING], roleRules: [...ROLES], trickRows: ["trickList"], raceTraining: ["raceGrid"] },
});

/** @typedef {Record<string, string | number | null | undefined>} Cells */
/** @typedef {Record<string, unknown>} Raw */

const text = (/** @type {unknown} */ value) => (typeof value === "string" ? value.trim() : "");
const cellsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => /** @type {Cells} */ (raw[id] ?? {});
const rowsOf = (/** @type {Raw} */ raw, /** @type {string} */ id) => Object.values(/** @type {Record<string, Cells> | undefined} */ (raw[id]) ?? {});

/** The first whole figure of a cell with the sign it prints, null for a cell not read. */
function figure(/** @type {unknown} */ value) {
  const found = /-?\d+/u.exec(text(value).replaceAll(/[−–]/gu, "-"));
  return found ? Number(found[0]) : null;
}

/** An attack's average, a band read as its middle. */
function average(/** @type {unknown} */ value) {
  const ends = text(value).split(/[-–]/u, 2).map(Number);
  return ends.reduce((sum, end) => sum + end, 0) / ends.length;
}

/** The attack columns' keys, left to right. */
const attackKeys = (/** @type {Cells} */ row) => Object.keys(row).filter((key) => /^d\d+$/u.test(key));

/** The dice an attack has at an age, "" where the page prints a dash. */
const diceAt = (/** @type {unknown} */ value) => (/\d/u.test(text(value)) ? text(value) : "");

/** The ages, each with what it takes from a creature. */
function ageRows(/** @type {Raw} */ raw) {
  const { babySizes, juvenileSizes } = cellsOf(raw, "ageProse");
  const { scoreMost, scoreMiddle, scoreLeast } = cellsOf(raw, "ageScoreProse");
  const scores = [scoreMost, scoreMiddle, scoreLeast, scoreLeast, scoreMiddle, scoreMost];
  const smaller = [babySizes, juvenileSizes];
  return rowsOf(raw, "ageGrid").slice(0, GROWN_AGES.length).map((row, i) => ({
    id: GROWN_AGES[i],
    ac: figure(row["ac"]),
    speed: figure(row["speed"]),
    hdPct: figure(row["hd"]),
    loadPct: figure(row["load"]),
    damagePct: figure(row["damage"]),
    score: scores[i] ?? null,
    smaller: smaller[i] ?? 0,
    dice: attackKeys(row).map((key) => diceAt(row[key])),
  }));
}

/** The tricks the page lists, each with what it says of it. */
const tricksOf = (/** @type {Raw} */ raw) => /** @type {{tricksKnown?: {label: string, text: string}[]}|undefined} */ (raw["trickList"])?.tricksKnown ?? [];

/** The sentences' figures as one record. */
function rulesOf(/** @type {Raw} */ raw) {
  const read = /** @type {Record<string, unknown>} */ (Object.fromEntries(RULES.flatMap((id) => Object.entries(cellsOf(raw, id)))));
  const [over = Number.NaN, under = Number.NaN] = text(read["leastHd"]).split("/", 2).map(Number);
  const years = /** @type {unknown[]} */ (read["agelessYears"] ?? []);
  return { ...read, leastHd: Number.isFinite(over / under) ? over / under : null, agelessYears: years.map(Number) };
}

/**
 * The engine tables from the raw ones, none for a table with no row.
 * @param {Raw} [raw]
 * @returns {Record<string, object>}
 */
export function assembleCreatures(raw = {}) {
  const [averages] = rowsOf(raw, "averageGrid");
  /** @type {Record<string, object[]>} */
  const rows = {
    growthSizes: rowsOf(raw, "sizeGrid").slice(0, GROWTH_SIZES.length).map((row, i) => ({ id: GROWTH_SIZES[i], maximum: figure(row["maximum"]) })),
    growthAges: ageRows(raw),
    ageAttacks: averages ? attackKeys(averages).map((key, i) => ({ id: String(i + 1), average: average(averages[key]) })) : [],
    roleRules: ROLES.filter((id) => raw[id]).map((id) => ({ id: roleKey(ROLES.indexOf(id) + 1), tricks: cellsOf(raw, id)["tricks"] ?? null, able: cellsOf(raw, id)["able"] ?? null, unable: cellsOf(raw, id)["unable"] ?? null })),
    trickRows: tricksOf(raw).map(({ label, text: told }, i) => ({ id: `trick${i + 1}`, label, text: told })),
    raceTraining: rowsOf(raw, "raceGrid").map((row, i) => ({ id: `race${i + 1}`, race: text(row["label"]), bond: text(row["bond"]), estranged: text(row["estranged"]) })),
  };
  const tables = Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0).map(([id, list]) => [id, { rows: list }]));
  return {
    ...tables,
    ...(raw["advanceProse"] ? { creatureRules: rulesOf(raw) } : {}),
    ...(raw["periodProse"] ? { trainingRules: Object.fromEntries(TEACHING.flatMap((id) => Object.entries(cellsOf(raw, id)))) } : {}),
  };
}
