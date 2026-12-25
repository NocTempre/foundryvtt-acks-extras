// @ts-check
/**
 * The parts of a list's `poolState` entry. FOUNDRY-FREE.
 */

/** The highest spell level a slot row names. */
const TOP_LEVEL = 6;

/**
 * A slot row as `{n, max}` for each spell level it names.
 * @param {unknown} row  a list's slot row, or nothing
 * @returns {{n: number, max: number}[]}
 */
export function gridOfRow(row) {
  const slots = /** @type {Record<string, number | null | undefined> | null | undefined} */ (row);
  return Array.from({ length: TOP_LEVEL }, (_, i) => i + 1).flatMap((n) => {
    const max = slots?.[`s${n}`] ?? 0;
    return max > 0 ? [{ n, max }] : [];
  });
}

/**
 * The points a list's class states for each spell level.
 * @param {unknown} list  the class's casting row, whose `costs` are keyed `s<level>`
 * @returns {Record<string, number>}
 */
export function costsByLevel(list) {
  const rows = Object.entries(/** @type {{costs?: Record<string, unknown>}} */ (list).costs ?? {});
  return Object.fromEntries(rows.flatMap(([key, cost]) => (typeof cost === "number" ? [[key.slice(1), cost]] : [])));
}

/**
 * @param {unknown} list  the class's casting row
 * @returns {boolean} whether the list casts from formulas held.
 */
export const isFormulaList = (list) => /** @type {{kind?: string}} */ (list).kind === "formulas";

/**
 * @param {unknown} list  the class's casting row
 * @returns {{key: string, label: string, kind: string}} what its entry is named by.
 */
export function namedList(list) {
  const { key, label, kind } = /** @type {{key: string, label: string, kind: string}} */ (list);
  return { key, label: label || key, kind };
}
