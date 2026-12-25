// @ts-check
/**
 * A Judge's edit of rules tables, as a decoded rules compendium puts it in the registry: the tables stand in the
 * WORLD layer in place of the import's and are marked edited.
 */
import { getLayer, PRIORITY, registerTable, unregisterTable } from "../scripts/lib/tables.mjs";

/** @typedef {import("../scripts/lib/tables.mjs").TableDoc} TableDoc */

/** @type {Map<string, {before: TableDoc | null, edited: TableDoc}>} By document id: the layer before the edit, and the one the edit made. */
const edits = new Map();

/**
 * Registers the edit; a second one replaces the first.
 * @param {{id: string, tables: Record<string, unknown>}} doc the document's id and its edited tables
 */
export function judgeEdit({ id, tables }) {
  const now = getLayer(id, PRIORITY.WORLD);
  const last = edits.get(id);
  const before = last && Object.is(last.edited, now) ? last.before : now;
  const marks = Object.fromEntries(Object.keys(tables).map((tableId) => [tableId, { columns: true, parts: [], added: false }]));
  const edited = { ...before, id, tables: { ...before?.tables, ...tables }, edited: { ...before?.edited, ...marks } };
  edits.set(id, { before, edited });
  registerTable(edited, { priority: PRIORITY.WORLD });
}

/**
 * Puts the layer back as it was before the edit.
 * @param {string} id
 */
export function undoJudgeEdit(id) {
  const before = edits.get(id)?.before;
  edits.delete(id);
  if (before) registerTable(before, { priority: PRIORITY.WORLD });
  else unregisterTable(id, { priority: PRIORITY.WORLD });
}
