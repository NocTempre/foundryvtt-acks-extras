/* global foundry */
/**
 * What a Judge's surface calls to change a table's shape: its column set and
 * its two switches. Every helper is one `table.update`. None refuses a change
 * the Judge asks for: rows that no longer fit are marked by the warning
 * `table-validate.mjs` posts after the write, and stay as they are.
 */
import { MODULE_ID } from "./constants.mjs";
import { columnProblems, columnsOf, rowOf, OPEN_END } from "../lib/table-codecs.mjs";

/**
 * Sets a table's column set. One update writes the new array (an array in
 * flags is replaced whole, so a shorter one is stored shorter) and, for every
 * key the old set had that the new one has not, a deletion of that key from
 * every result that holds it. A retyped column's values are left as they are.
 *
 * @param {RollTable} table
 * @param {{key: string, label: string, type: string, choices?: string[], blank?: boolean}[]} columns
 * @returns {Promise<RollTable>}
 * @throws a column set that cannot be stored: a missing, dotted or repeated key, an unknown type, a choice column with no choices
 */
export async function setColumns(table, columns) {
  const problems = columnProblems(columns);
  if (problems.length) throw new Error(`${MODULE_ID}: the column set is not valid (${[...new Set(problems)].join(", ")})`);
  const keep = new Set(columns.map((c) => c.key));
  const removed = columnsOf(table).map((c) => c.key).filter((k) => !keep.has(k));
  const results = [];
  for (const result of table.results) {
    const held = removed.filter((k) => k in rowOf(result));
    if (held.length) results.push({ _id: result.id, flags: { [MODULE_ID]: { row: Object.fromEntries(held.map((k) => [k, new foundry.data.operators.ForcedDeletion()])) } } });
  }
  return table.update({ flags: { [MODULE_ID]: { columns: structuredClone(columns) } }, ...(results.length ? { results } : {}) });
}

/**
 * Sets a table's switches. `rolled` off hides Draw and keeps a formula (an
 * empty one makes core normalize and rewrite the ranges on a draw); `validate`
 * on makes a write that does not fit its column refused.
 *
 * @param {RollTable} table
 * @param {{rolled?: boolean, validate?: boolean}} switches the ones to change
 * @returns {Promise<RollTable>}
 */
export async function setTableSwitches(table, { rolled, validate } = {}) {
  const flags = {};
  if (rolled !== undefined) flags.rolled = Boolean(rolled);
  if (validate !== undefined) flags.validate = Boolean(validate);
  const update = { flags: { [MODULE_ID]: flags } };
  if (rolled === false && !String(table.formula ?? "").trim()) {
    const top = Math.max(1, ...[...table.results].map((r) => r.range?.[1]).filter((n) => Number.isFinite(n) && n < OPEN_END));
    update.formula = `1d${top}`;
  }
  return table.update(update);
}
