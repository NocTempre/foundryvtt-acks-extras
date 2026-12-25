// @ts-check
/**
 * What a proficiency earns its holder (RR pp. 111-117), from the staging
 * records the `wages` extraction keeps (four grids by rank, two sentences) to
 * the engine table `earnings`, one editable row for each proficiency. It reads
 * no source. A proficiency whose first figure was not read has no row.
 */
/** The document the table joins, beside what a hireling costs. */
export const EARNINGS_DOC_ID = "wages";

/** The proficiency each grid belongs to, by its raw table. */
const GRIDS = Object.freeze({ earnHealing: "Healing", earnKnowledge: "Knowledge", earnPerformance: "Performance", earnProfession: "Profession" });

/** The proficiency each sentence belongs to; `each` where every further rank earns the first's again. */
const SENTENCES = Object.freeze({ earnLabor: { proficiency: "Labor", each: false }, earnGambling: { proficiency: "Gambling", each: true } });

/**
 * The engine table and the raw tables it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [EARNINGS_DOC_ID]: { earnings: ["earnHealing", "earnKnowledge", "earnPerformance", "earnProfession", "earnLabor", "earnGambling"] },
});

/** @typedef {{proficiency: string, unit: string, rank1: string, rank2: string | null, rank3: string | null, each: boolean}} EarningsRow The gold a dedicated `unit` earns at each rank, a figure or dice. */
/** @typedef {Record<string, {gp?: string | number | null} | null | undefined>} RawGrid */
/** @typedef {{gp?: string | number | null, unit?: string | null}} RawSentence */

/**
 * A figure or dice as the row stores it, null where none was read.
 * @param {string | number | null | undefined} said
 * @returns {string | null}
 */
const amount = (said) => (said === null || said === undefined || said === "" ? null : String(said));

/**
 * The engine table from the raw ones, or nothing.
 * @param {Record<string, unknown>} [raw]
 * @returns {{earnings?: {rows: EarningsRow[]}}}
 */
export function assembleEarnings(raw = {}) {
  /** @type {EarningsRow[]} */
  const rows = [];
  for (const [table, proficiency] of Object.entries(GRIDS)) {
    const grid = /** @type {RawGrid | undefined} */ (raw[table]);
    const [rank1, rank2, rank3] = ["rank1", "rank2", "rank3"].map((rank) => amount(grid?.[rank]?.gp));
    if (rank1) rows.push({ proficiency, unit: "month", rank1, rank2: rank2 ?? null, rank3: rank3 ?? null, each: false });
  }
  for (const [table, { proficiency, each }] of Object.entries(SENTENCES)) {
    const said = /** @type {RawSentence | undefined} */ (raw[table]);
    const rank1 = amount(said?.gp);
    if (rank1 && said?.unit) rows.push({ proficiency, unit: said.unit.toLowerCase(), rank1, rank2: null, rank3: null, each });
  }
  return rows.length > 0 ? { earnings: { rows } } : {};
}
