/**
 * Character aging (RR 19): which age category an age falls in, the running sum
 * of the per-category attribute adjustments, the floor that sum is clamped
 * above, and the ages an old-age Death save falls due at. Foundry-free, and
 * nothing reads `game` at import: the procedure takes rows and numbers, and the
 * readers at the end fetch the three imported tables (`characterAging`,
 * `ageAdjustments`, `agingRule`) through the registry only when called.
 *
 * Every figure is the Judge's own import: a race's years per category, the
 * adjustment per category, the absolute floor and the save window's dice are
 * passed in, never stated here. What ships is how they combine: the cumulative
 * column is derived (the sum of the progressive rows from the first category
 * through the one reached), a reduction is shrunk so a score does not fall
 * below its floor, and an increase is never touched. Where each rule's
 * judgement was made is `docs/lib/DECISIONS.md`, "Aging's procedure lives in lib".
 */

import { optTable } from "./tables.mjs";
import { raceOfCharacter } from "./actor-read.mjs";
import { ageDeltas } from "../importer/transforms/age-adjustments.mjs";

/** The five age categories in the order the table prints them. */
export const AGE_CATEGORIES = Object.freeze(["youth", "adult", "middleAged", "old", "ancient"]);

/** The place in `AGE_CATEGORIES` an unstated age is taken to be in: Adult. */
export const UNSTATED_AGE_CATEGORY = 1;

/** The ruledata document that holds the three aging tables. */
export const AGING_DOC = "influence";

/** The first year of each category in a race's row, NaN for a category the race has none of. */
function firstYears(row) {
  return AGE_CATEGORIES.map((key) => (Array.isArray(row?.[key]) ? Number(row[key][0]) : NaN));
}

/**
 * The index into `AGE_CATEGORIES` an age falls in for one race's row of the
 * Character Aging table: the last category whose first year the age has
 * reached (a category the race lacks is skipped; an age below every first year
 * reads as the first category). An unstated age (not a finite number) reads as
 * `UNSTATED_AGE_CATEGORY` for any row at all; a row with no usable category
 * gives null for a stated age.
 * @param {Record<string, [number, number]|null>|null} row one race's `characterAging` row
 * @param {number} age the character's age in years
 * @returns {number|null}
 */
export function ageCategoryOf(row, age) {
  if (!row || typeof row !== "object") return null;
  if (!Number.isFinite(age)) return UNSTATED_AGE_CATEGORY;
  const firsts = firstYears(row);
  if (!firsts.some(Number.isFinite)) return null;
  let index = 0;
  firsts.forEach((first, i) => {
    if (Number.isFinite(first) && age >= first) index = i;
  });
  return index;
}

/**
 * The cumulative attribute adjustment on entering a category: the running sum
 * of the progressive rows from the first category through it, per score key.
 * A score whose sum is zero stays in the result as 0. A category with no row
 * adds nothing.
 * @param {Record<string, Record<string, number>|null|undefined>} progressive the `ageAdjustments` rows' progressive sets, by category key
 * @param {number|null} categoryIndex an index into `AGE_CATEGORIES`; null or any other value gives no adjustment
 * @returns {Record<string, number>}
 */
export function cumulativeAdjustment(progressive, categoryIndex) {
  const sum = {};
  if (!Number.isInteger(categoryIndex) || categoryIndex < 0) return sum;
  for (const key of AGE_CATEGORIES.slice(0, categoryIndex + 1)) {
    const set = progressive?.[key];
    if (!set || typeof set !== "object") continue;
    for (const [score, delta] of Object.entries(set)) {
      if (Number.isFinite(delta)) sum[score] = (sum[score] ?? 0) + delta;
    }
  }
  return sum;
}

/**
 * The lowest an aging adjustment may take one score: the larger of the class's
 * requirement for it and the printed absolute floor. Null where neither is
 * known, which means no floor.
 * @param {string} score a score key
 * @param {{attr: string, min: number}[]|null} requirements the class's `requirements`
 * @param {number|null} [absolute] the imported absolute floor
 * @returns {number|null}
 */
export function scoreFloor(score, requirements, absolute = null) {
  const figures = [absolute];
  for (const row of Array.isArray(requirements) ? requirements : []) {
    if (row?.attr === score) figures.push(row.min);
  }
  const known = figures.filter((n) => typeof n === "number" && Number.isFinite(n));
  return known.length ? Math.max(...known) : null;
}

/**
 * One adjustment kept above a floor: a reduction is shrunk so the stored score
 * plus it is not below the floor, a score already at or below the floor takes
 * 0, and an increase (or a zero) passes unchanged, so a clamp never raises a
 * score. With no floor, or a stored score that is not a number, the adjustment
 * stands.
 * @param {number} stored the score as stored
 * @param {number} delta the adjustment asked for
 * @param {number|null} floor the lowest the score may be taken to
 * @returns {number}
 */
export function clampAdjustment(stored, delta, floor) {
  if (!(delta < 0) || !Number.isFinite(stored) || !Number.isFinite(floor)) return delta;
  if (stored <= floor) return 0;
  return Math.max(delta, floor - stored);
}

/**
 * An adjustment set clamped score by score: each score key of `adjustment` is
 * kept above `scoreFloor` for it, read against the stored score.
 * @param {Record<string, number>} scores the stored scores by key
 * @param {Record<string, number>} adjustment the adjustment asked for by key
 * @param {{requirements?: {attr: string, min: number}[]|null, floor?: number|null}} [options] the class requirements and the imported absolute floor
 * @returns {Record<string, number>}
 */
export function clampAdjustments(scores, adjustment, { requirements = null, floor = null } = {}) {
  const out = {};
  for (const [score, delta] of Object.entries(adjustment ?? {})) {
    out[score] = clampAdjustment(Number(scores?.[score]), delta, scoreFloor(score, requirements, floor));
  }
  return out;
}

/** The last year of a race's last band that has one, or null. */
function lastListedYear(row) {
  for (const key of [...AGE_CATEGORIES].reverse()) {
    const band = row?.[key];
    if (Array.isArray(band) && Number.isFinite(Number(band[1]))) return Number(band[1]);
  }
  return null;
}

/**
 * The ages an old-age Death save falls due at for one race's row: the Old
 * band's first year plus the CON in force on entering it, the Ancient band's
 * first year plus the CON in force on entering that, and the row's last listed
 * year, then each year after (`yearly`). A row with no Old or Ancient band owes
 * only the last. An entry whose CON is not a finite number has `age` null, a
 * save whose date waits on a CON. The caller stamps the CON in force on
 * entering each category and the save's window; this returns the ages, in
 * order, for it to schedule.
 * @param {Record<string, [number, number]|null>|null} row one race's `characterAging` row
 * @param {number|{old?: number, ancient?: number}} con one CON for both categories, or the CON on entering each
 * @returns {{key: "old"|"ancient"|"last", age: number|null, yearly: boolean}[]}
 */
export function oldAgeThresholds(row, con) {
  const out = [];
  for (const key of ["old", "ancient"]) {
    const band = row?.[key];
    if (!Array.isArray(band) || !Number.isFinite(Number(band[0]))) continue;
    const own = Number(typeof con === "object" && con !== null ? con[key] : con);
    out.push({ key, age: Number.isFinite(own) ? Number(band[0]) + own : null, yearly: false });
  }
  const last = lastListedYear(row);
  if (last !== null) out.push({ key: "last", age: last, yearly: true });
  return out;
}

/* -------------------------------------------- */
/*  Readers: the imported tables                */
/* -------------------------------------------- */

/** One imported table of the aging document as an object, or null. */
function agingTable(tableId) {
  const table = optTable(AGING_DOC, tableId);
  return table && typeof table === "object" && !Array.isArray(table) ? table : null;
}

/**
 * The race an aging read uses: the character's own race (`raceOfCharacter`:
 * the vitals' race, else the registered reader's), else human.
 * @param {object} actor
 * @returns {string}
 */
export function agingRaceOf(actor) {
  return raceOfCharacter(actor) || "human";
}

/**
 * One race's row of the imported Character Aging table, a race the table has
 * no row for counting as human. Null where the table is not imported.
 * @param {string} race a race key
 * @returns {Record<string, [number, number]|null>|null}
 */
export function agingRow(race) {
  const table = agingTable("characterAging");
  const pick = (key) => (table?.[key] && typeof table[key] === "object" && !Array.isArray(table[key]) ? table[key] : null);
  return pick(race) ?? pick("human");
}

/**
 * An actor's age category: an index into `AGE_CATEGORIES`, read off its race's
 * row (`agingRow`, `ageCategoryOf`) and its `system.details.age`. Null where
 * the table is not imported.
 * @param {object} actor
 * @returns {number|null}
 */
export function actorAgeCategory(actor) {
  return ageCategoryOf(agingRow(agingRaceOf(actor)), Number(actor?.system?.details?.age));
}

/**
 * The imported progressive adjustments by category key (`{str?, ...}` each),
 * each stored cell read through the importer's `ageDeltas` transform; null
 * where the table is not imported, lacks a category, or holds a cell that does
 * not read.
 * @returns {Record<string, Record<string, number>>|null}
 */
export function progressiveAdjustments() {
  const table = agingTable("ageAdjustments");
  if (!table) return null;
  const out = {};
  for (const key of AGE_CATEGORIES) {
    const set = ageDeltas(table[key]?.progressive);
    if (!set) return null;
    out[key] = set;
  }
  return out;
}

/** The imported absolute score floor, or null where it is not imported. */
export function agingFloor() {
  const n = agingTable("agingRule")?.floor;
  return Number.isInteger(n) ? n : null;
}

/** The imported old-age save window's dice, in months, as `NdM`, or null where it is not imported. */
export function agingWindowDice() {
  const dice = agingTable("agingRule")?.window;
  return typeof dice === "string" && /^\d+d\d+$/.test(dice) ? dice : null;
}
