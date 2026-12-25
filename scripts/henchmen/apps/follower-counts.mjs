// @ts-check
/* global Roll */
/**
 * The follower roll's counts as fields: one typed there stands, one left empty is
 * rolled on its grant's own formula.
 */
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";

const FOLLOWERS_PREFIX = "ACKS-HENCHMEN.followers";
const loc = makeLoc(FOLLOWERS_PREFIX);

/**
 * @typedef {{kind: string, formula: string}} Grant
 * @typedef {{class: string, grants: Grant[]}} ClassRow
 */

/**
 * Every class's grants as count fields, each class in a box the class select shows (`showCounts`).
 * @param {unknown} rows the grid's rows, `ClassRow`s
 * @returns {string}
 */
export function countFields(rows) {
  return /** @type {ClassRow[]} */ (rows).map((row) => {
    const fields = row.grants.map((grant, at) => `<div><label>${esc(loc(`count.${grant.kind}`))} <input type="number" min="0" step="1" name="count.${esc(row.class)}.${at}" placeholder="${esc(grant.formula)}"></label></div>`);
    const hint = fields.length > 0 ? `<p class="hint">${esc(loc("countHint"))}</p>` : "";
    return `<div data-grants-of="${esc(row.class)}" hidden>${fields.join("")}${hint}</div>`;
  }).join("");
}

/**
 * Show the count fields of one class alone.
 * @param {HTMLElement} root
 * @param {unknown} classKey
 */
export function showCounts(root, classKey) {
  for (const box of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-grants-of]"))) box.hidden = box.dataset["grantsOf"] !== classKey;
}

/**
 * The counts typed in the dialog, by their field's name, each a whole number of 0 or more; a field left empty has none.
 * @param {unknown} pressed the confirm button
 * @returns {Map<string, number>}
 */
export function typedCounts(pressed) {
  const { form } = /** @type {HTMLButtonElement} */ (pressed);
  const fields = Array.from(form?.elements ?? []).filter((field) => field.matches('input[name^="count."]'));
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const field of fields) {
    const { name, value } = /** @type {HTMLInputElement} */ (field);
    const typed = numOrNull(value);
    if (typed !== null) counts.set(name, Math.max(0, Math.trunc(typed)));
  }
  return counts;
}

/**
 * How many a grant brings, and the tooltip that says where the count came from.
 * @param {unknown} grantRow the class's `ClassRow`
 * @param {unknown} place the grant's on it
 * @param {unknown} typedOnes what `typedCounts` read
 * @param {string} cite the grid's page, as the tooltip ends
 * @returns {Promise<{count: number, tip: string}>}
 */
export async function grantCount(grantRow, place, typedOnes, cite) {
  const at = Number(place);
  const counts = /** @type {Map<string, number>} */ (typedOnes);
  const row = /** @type {ClassRow} */ (grantRow);
  const formula = row.grants[at]?.formula ?? "";
  const typed = counts.get(`count.${row.class}.${at}`);
  if (typed !== undefined) return { count: typed, tip: loc("countTyped", { formula }) };
  const roll = await new Roll(formula).evaluate();
  return { count: roll.total, tip: loc("countTip", { formula, cite }) };
}
