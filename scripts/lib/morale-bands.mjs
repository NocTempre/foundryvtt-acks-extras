// @ts-check
/**
 * The printed bands of a morale roll.
 */
import { optTable } from "./tables.mjs";
import { numOrNull } from "./util.mjs";

/** Ruledata document holding the morale pages' printed tables. */
export const MORALE_DOC = "morale";

/**
 * One table of a printed document as a flat object of keys, or null.
 * @param {*} tableId
 */
export function tableOf(tableId, docId = MORALE_DOC) {
  const table = optTable(docId, tableId);
  return table && typeof table === "object" && !Array.isArray(table) ? table : null;
}

/**
 * A page's result column as the roller's bands, worst first: `{min, max, key}`
 * with an open end left undefined. The page supplies the edges and `keys`
 * names the rungs in order, so a column holding any other number of rungs is
 * not this page's and reads as absent.
 * @param {string} tableId
 * @param {string[]} keys the mode's result keys, worst first
 * @param {string} [docId] the ruledata document holding the table
 * @returns {Array<{min?: number, max?: number, key: string}>|null}
 */
export function printedBands(tableId, keys, docId = MORALE_DOC) {
  const bands = /** @type {*} */ (tableOf(tableId, docId))?.bands;
  if (!Array.isArray(bands) || !Array.isArray(keys) || bands.length !== keys.length) return null;
  const out = bands.map((band, i) => {
    const min = numOrNull(band?.min);
    const max = numOrNull(band?.max);
    return { ...(min === null ? {} : { min }), ...(max === null ? {} : { max }), key: keys[i] };
  });
  return out.every((band) => band.min !== undefined || band.max !== undefined) ? /** @type {*} */ (out) : null;
}
