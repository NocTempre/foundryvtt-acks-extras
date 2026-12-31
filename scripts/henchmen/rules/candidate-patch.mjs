// @ts-check
/** What a hand may change on a market candidate, and the market's rows with it changed. */

/** The fields of a candidate a hand may set. */
const CANDIDATE_FIELDS = new Set(["name", "age", "level", "classKey", "occupation", "quantity", "wageGp", "wageUnit", "people"]);

/**
 * @typedef {{id: string, toObject?: () => {id: string}}} Row
 */

/**
 * The market's candidates as plain rows, the row `id` names with the changes
 * a hand made to it. A field a hand may not set is left out, a number of heads
 * is one at the least, and a changed wage is marked as typed. `tableWage` is the
 * tables' own wage for the people a hand chose, which is not.
 * @param {Row[] | undefined} rows
 * @param {string} id
 * @param {Record<string, unknown> | undefined} changes
 * @returns {object[]}
 */
export function patchedRows(rows, id, changes) {
  const kept = Object.fromEntries(Object.entries(changes ?? {}).filter(([key]) => CANDIDATE_FIELDS.has(key)));
  if ("quantity" in kept) kept["quantity"] = Math.max(1, Math.trunc(Number(kept["quantity"])) || 1);
  if ("wageGp" in kept || "wageUnit" in kept) kept["wageTyped"] = true;
  else if (changes && "tableWage" in changes) kept["wageGp"] = changes["tableWage"];
  return (rows ?? []).map((row) => {
    const plain = row.toObject?.() ?? row;
    return plain.id === id ? { ...plain, ...kept } : plain;
  });
}
