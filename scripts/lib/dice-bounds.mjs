// @ts-check
/* global Roll */
/**
 * The extremes and the mean of a dice formula, by Foundry's own `Roll`
 * evaluated minimized and maximized, so every die and function the system
 * rolls is read as it rolls, and a formula scaled by `Roll#alter`. `Roll` is
 * read when a function runs, so Node tooling imports this file.
 */

/**
 * The lowest and highest total a formula can roll, or null where the formula is
 * empty, one `Roll` cannot parse or evaluate, or either extreme is no finite
 * number.
 * @param {string | null | undefined} formula
 * @returns {{min: number, max: number}|null}
 */
export function formulaBounds(formula) {
  if (typeof formula !== "string" || !formula.trim()) return null;
  try {
    const min = new Roll(formula).evaluateSync({ minimize: true }).total;
    const max = new Roll(formula).evaluateSync({ maximize: true }).total;
    return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null;
  } catch {
    return null;
  }
}

/**
 * A formula thrown `times` over as one throw, by Foundry's `Roll#alter`: every die
 * count and every plain number is multiplied ("4d6+2" thrown 3 times is "12d6 + 6").
 * Null where `times` is not a whole number of at least one, where the formula is
 * one `formulaBounds` cannot read, or where the product's extremes are not `times`
 * the formula's own (a term multiplied in place, as in "4d6*2", is no sum of throws).
 * @param {string | null | undefined} formula
 * @param {number} times
 * @returns {string|null}
 */
export function scaleFormula(formula, times) {
  const own = Number.isInteger(times) && times >= 1 ? formulaBounds(formula) : null;
  if (!own || typeof formula !== "string") return null;
  try {
    const scaled = new Roll(formula).alter(times, 0, { multiplyNumeric: true }).formula;
    const bounds = formulaBounds(scaled);
    return bounds?.min === own.min * times && bounds.max === own.max * times ? scaled : null;
  } catch {
    return null;
  }
}

/**
 * The average of a formula's lowest and highest totals, or null wherever
 * `formulaBounds` is.
 * @param {string | null | undefined} formula
 * @returns {number|null}
 */
export function formulaAverage(formula) {
  const bounds = formulaBounds(formula);
  return bounds ? (bounds.min + bounds.max) / 2 : null;
}
