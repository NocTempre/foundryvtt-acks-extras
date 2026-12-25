// @ts-check
/** What a hand may change on a market candidate, and the market's rows with it changed. */

/** The fields of a candidate a hand may set. */
const CANDIDATE_FIELDS = new Set(["name", "age", "level", "classKey", "occupation", "quantity", "wageGp", "wageUnit"]);

/**
 * @typedef {{id: string, toObject?: () => {id: string}}} Row
 * @typedef {{system: {candidates?: Row[]}, update: (changes: object) => Promise<unknown>}} Market
 */

/**
 * The market's candidates as plain rows, the row `id` names with the changes
 * a hand made to it. A field a hand may not set is left out, a number of heads
 * is one at the least, and a changed wage is marked as typed.
 * @param {Row[] | undefined} rows
 * @param {string} id
 * @param {Record<string, unknown> | undefined} changes
 * @returns {object[]}
 */
function patchedRows(rows, id, changes) {
  const kept = Object.fromEntries(Object.entries(changes ?? {}).filter(([key]) => CANDIDATE_FIELDS.has(key)));
  if ("quantity" in kept) kept["quantity"] = Math.max(1, Math.trunc(Number(kept["quantity"])) || 1);
  if ("wageGp" in kept || "wageUnit" in kept) kept["wageTyped"] = true;
  return (rows ?? []).map((row) => {
    const plain = row.toObject?.() ?? row;
    return plain.id === id ? { ...plain, ...kept } : plain;
  });
}

/**
 * Write a hand's changes to one candidate; the caller holds the market's write chain.
 * @param {Market} location
 * @param {{id: string, changes?: Record<string, unknown>}} edit
 * @returns {Promise<unknown>}
 */
export const patchCandidate = (location, { id, changes }) => location.update({ "system.market.candidates": patchedRows(location.system.candidates, id, changes) });
