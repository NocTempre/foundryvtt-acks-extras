// @ts-check
/**
 * How many days of prayer or study a caster may miss, and in how many days,
 * before Disfavored or Forgetful comes (RR p. 181).
 *
 * A transform over the staging record the `conditions` extraction keeps, whose
 * reads hold both counts as numbers. It puts them on the row each condition has
 * in the table `conditions-binding.mjs` assembles, and leaves a row as it
 * stands where the page gave no count.
 */
import { CONDITIONS_DOC_ID, PRODUCES as CONDITIONS_PRODUCES, assembleConditionTables, rawKey } from "../conditions-binding.mjs";
import { CONDITIONS, CONDITIONS_TABLE } from "../../lib/conditions.mjs";

/** @typedef {Record<string, Record<string, number>>} ConditionRows */
/** @typedef {Record<string, Record<string, unknown> | null | undefined>} RawTables */

/** The raw table each condition's two counts are read into. */
const READS = Object.freeze({ disfavored: "prayerMissedProse", forgetful: "studyMissedProse" });

const bound = /** @type {Record<string, Record<string, string[]>>} */ (/** @type {unknown} */ (CONDITIONS_PRODUCES))[CONDITIONS_DOC_ID];

/**
 * The engine table and the raw tables it is read from, these two among them (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [CONDITIONS_DOC_ID]: { [CONDITIONS_TABLE]: [...(bound?.[CONDITIONS_TABLE] ?? []), ...Object.values(READS)] },
});

/**
 * The conditions table from the raw ones, the counts of missed days on their rows.
 * @param {RawTables} [raw]
 * @returns {{modifiers?: ConditionRows}}
 */
export function assembleConditions(raw = {}) {
  const { modifiers = {} } = /** @type {{modifiers?: ConditionRows}} */ (assembleConditionTables(/** @type {Record<string, Record<string, string>>} */ (raw)));
  const rows = { ...modifiers };
  for (const [condition, table] of Object.entries(READS)) {
    const { missed = "", within = "" } = /** @type {Record<string, {castFail?: {missed: string, within: string}}>} */ (CONDITIONS)[condition]?.castFail ?? {};
    const counts = [missed, within].flatMap((slot) => {
      const count = raw[table]?.[rawKey(condition, slot)];
      return typeof count === "number" ? [/** @type {const} */ ([slot, count])] : [];
    });
    if (counts.length) rows[condition] = { ...rows[condition], ...Object.fromEntries(counts) };
  }
  return Object.keys(rows).length ? { [CONDITIONS_TABLE]: rows } : {};
}
