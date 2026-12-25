// @ts-check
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
import { isRecord } from "./sheet-rows.mjs";
import { raceOfCharacter } from "./actor-read.mjs";
import { holdsAbility } from "./capabilities.mjs";
import { ageDeltas } from "../importer/transforms/age-adjustments.mjs";

/** The five age categories in the order the table prints them. */
export const AGE_CATEGORIES = Object.freeze(["youth", "adult", "middleAged", "old", "ancient"]);

/** The place in `AGE_CATEGORIES` an unstated age is taken to be in: Adult. */
export const UNSTATED_AGE_CATEGORY = 1;

/** The ruledata document that holds the three aging tables. */
export const AGING_DOC = "influence";

/** @typedef {Record<string, [number|string, number|string]|null|undefined>} AgingRow One race's `characterAging` row: a band's years as stored (an override may hold text). */

/** @typedef {{flags?: object, system?: {details?: {age?: unknown}}, items?: Iterable<import("./library.mjs").LibraryDoc>} | null | undefined} AgingActor An actor as aging reads it. */

/**
 * The first year of each category in a race's row, NaN for a category the race has none of.
 * @param {AgingRow} row
 * @returns {number[]}
 */
function firstYears(row) {
  return AGE_CATEGORIES.map((key) => {
    const band = row[key];
    return Array.isArray(band) ? Number(band[0]) : NaN;
  });
}

/**
 * The index into `AGE_CATEGORIES` an age falls in for one race's row of the
 * Character Aging table: the last category whose first year the age has
 * reached (a category the race lacks is skipped; an age below every first year
 * reads as the first category). An unstated age (not a finite number) reads as
 * `UNSTATED_AGE_CATEGORY` for any row at all; a row with no usable category
 * gives null for a stated age.
 * @param {AgingRow|null|undefined} row one race's `characterAging` row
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
 * @param {Record<string, Record<string, number>|null|undefined>|null|undefined} progressive the `ageAdjustments` rows' progressive sets, by category key
 * @param {number|null|undefined} categoryIndex an index into `AGE_CATEGORIES`; null or any other value gives no adjustment
 * @returns {Record<string, number>}
 */
export function cumulativeAdjustment(progressive, categoryIndex) {
  /** @type {Record<string, number>} */
  const sum = {};
  if (typeof categoryIndex !== "number" || !Number.isInteger(categoryIndex) || categoryIndex < 0) return sum;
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
 * @param {({attr: string, min: number}|null|undefined)[]|null|undefined} requirements the class's `requirements`
 * @param {number|null} [absolute] the imported absolute floor
 * @returns {number|null}
 */
export function scoreFloor(score, requirements, absolute = null) {
  /** @type {(number|null)[]} */
  const figures = [absolute];
  for (const row of Array.isArray(requirements) ? requirements : []) {
    if (row?.attr === score) figures.push(row.min);
  }
  /** @type {number[]} */
  const known = [];
  for (const n of figures) {
    if (typeof n === "number" && Number.isFinite(n)) known.push(n);
  }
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
  if (!(delta < 0) || !Number.isFinite(stored) || floor === null || !Number.isFinite(floor)) return delta;
  if (stored <= floor) return 0;
  return Math.max(delta, floor - stored);
}

/**
 * An adjustment set clamped score by score: each score key of `adjustment` is
 * kept above `scoreFloor` for it, read against the stored score.
 * @param {Record<string, number>|null|undefined} scores the stored scores by key
 * @param {Record<string, number>|null|undefined} adjustment the adjustment asked for by key
 * @param {{requirements?: ({attr: string, min: number}|null|undefined)[]|null, floor?: number|null}} [options] the class requirements and the imported absolute floor
 * @returns {Record<string, number>}
 */
export function clampAdjustments(scores, adjustment, { requirements = null, floor = null } = {}) {
  /** @type {Record<string, number>} */
  const out = {};
  for (const [score, delta] of Object.entries(adjustment ?? {})) {
    out[score] = clampAdjustment(Number(scores?.[score]), delta, scoreFloor(score, requirements, floor));
  }
  return out;
}

/**
 * The `ageBand` extraction's mark for a category with no last year (a band
 * printed as "N+"): a last year at or past it reads as open-ended.
 */
export const OPEN_END = 999;

/**
 * The last listed year of a race's row: the last year of its last band that
 * has one, null for a row with none. An open band (`OPEN_END`) lists no last
 * year, so its first year stands for it and 999 is never taken as an age.
 * @param {AgingRow|null|undefined} row one race's `characterAging` row
 * @returns {number|null}
 */
export function lastListedYear(row) {
  for (const key of [...AGE_CATEGORIES].reverse()) {
    const band = row?.[key];
    if (!Array.isArray(band)) continue;
    const last = Number(band[1]);
    if (Number.isFinite(last) && last < OPEN_END) return last;
    if (Number.isFinite(last) && Number.isFinite(Number(band[0]))) return Number(band[0]);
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
 * @param {AgingRow|null|undefined} row one race's `characterAging` row
 * @param {number|{old?: number|null, ancient?: number|null}|null|undefined} con one CON for both categories, or the CON on entering each
 * @returns {{key: "old"|"ancient"|"last", age: number|null, yearly: boolean}[]}
 */
export function oldAgeThresholds(row, con) {
  /** @type {{key: "old"|"ancient"|"last", age: number|null, yearly: boolean}[]} */
  const out = [];
  for (const key of /** @type {const} */ (["old", "ancient"])) {
    const band = row?.[key];
    if (!Array.isArray(band) || !Number.isFinite(Number(band[0]))) continue;
    const own = (typeof con === "object" && con !== null ? con[key] : con) ?? Number.NaN;
    out.push({ key, age: Number.isFinite(own) ? Number(band[0]) + own : null, yearly: false });
  }
  const last = lastListedYear(row);
  if (last !== null) out.push({ key: "last", age: last, yearly: true });
  return out;
}

/**
 * The old-age Death saves a raise from age `from` to age `to` owes: exactly
 * what a birthday for each year in `(from, to]` would owe. Each of the Old and
 * Ancient thresholds (the band's first year plus the CON stamped for it) that
 * falls in `(from, to]` is owed once, and one more is owed for every year in
 * `(from, to]` at or past the row's last listed year. The one place that
 * counts them, so a change to what a jump owes is a change here. A category
 * the row lacks, or whose stamp is not a finite number, owes none. Ordered by
 * age; a lowered or unchanged age owes none.
 * @param {AgingRow|null|undefined} row one race's `characterAging` row
 * @param {{old?: number|null, ancient?: number|null}|null|undefined} stamps the CON stamped on entering each category
 * @param {number|null|undefined} from the age before the raise
 * @param {number|null|undefined} to the age after it
 * @returns {{key: "old"|"ancient"|"last", age: number}[]}
 */
export function oldAgeSavesOwed(row, stamps, from, to) {
  /** @type {{key: "old"|"ancient"|"last", age: number}[]} */
  const out = [];
  const start = Math.floor(Number(from));
  const end = Math.floor(Number(to));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return out;
  for (const { key, age } of oldAgeThresholds(row, stamps ?? {})) {
    if (key !== "last" && age !== null && age > start && age <= end) out.push({ key, age });
  }
  const last = lastListedYear(row);
  if (last !== null) {
    for (let year = Math.max(last, start + 1); year <= end; year += 1) out.push({ key: "last", age: year });
  }
  return out.sort((a, b) => a.age - b.age);
}

/* -------------------------------------------- */
/*  Readers: the imported tables                */
/* -------------------------------------------- */

/**
 * One imported table of the aging document as an object, or null.
 * @param {string} tableId
 * @returns {Record<string, unknown>|null}
 */
function agingTable(tableId) {
  const table = optTable(AGING_DOC, tableId);
  return isRecord(table) ? table : null;
}

/**
 * The race an aging read uses: the character's own race (`raceOfCharacter`:
 * the vitals' race, else the registered reader's), else human. One with Elven
 * Bloodline (RR p. 110) ages as an elf does.
 * @param {AgingActor} actor
 * @returns {string}
 */
export function agingRaceOf(actor) {
  if (holdsAbility(actor, "kw:elvenbloodline", /^elven bloodline$/iu)) return "elf";
  return raceOfCharacter(actor) ?? "human";
}

/**
 * One race's row of the imported Character Aging table, a race the table has
 * no row for counting as human. Null where the table is not imported.
 * @param {string} race a race key
 * @returns {AgingRow|null}
 */
export function agingRow(race) {
  const table = agingTable("characterAging");
  /**
   * @param {string} key
   * @returns {AgingRow|null}
   */
  const pick = (key) => {
    const row = table?.[key];
    return isRecord(row) ? /** @type {AgingRow} */ (row) : null;
  };
  return pick(race) ?? pick("human");
}

/**
 * An actor's age category: an index into `AGE_CATEGORIES`, read off its race's
 * row (`agingRow`, `ageCategoryOf`) and its `system.details.age`. Null where
 * the table is not imported.
 * @param {AgingActor} actor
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
  /** @type {Record<string, Record<string, number>>} */
  const out = {};
  for (const key of AGE_CATEGORIES) {
    const entry = table[key];
    const set = ageDeltas(isRecord(entry) ? entry["progressive"] : undefined);
    if (!set) return null;
    out[key] = set;
  }
  return out;
}

/** The imported absolute score floor, or null where it is not imported. */
export function agingFloor() {
  const n = agingTable("agingRule")?.["floor"];
  return typeof n === "number" && Number.isInteger(n) ? n : null;
}

/** The imported old-age save window's dice, in months, as `NdM`, or null where it is not imported. */
export function agingWindowDice() {
  const dice = agingTable("agingRule")?.["window"];
  return typeof dice === "string" && /^\d+d\d+$/u.test(dice) ? dice : null;
}
