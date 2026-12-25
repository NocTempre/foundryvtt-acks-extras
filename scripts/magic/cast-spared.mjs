// @ts-check
/**
 * A spell's penalty and the save against it: which modifier rows the target's save at the cast stops, what the entry of a stopped one says, and the
 * press that applies it anyway.
 */
import { isModRow, isOwnSaveRow } from "./cast-mods.mjs";
import { saveFractionOf, saveGoverns } from "./cast-rows.mjs";

/** @typedef {{type?: string, target?: string, ownSave?: boolean, appliesTo?: string, saveEffect?: string}} Row */

/** @typedef {{category?: string, effect?: string}} Save */

/** @typedef {{success?: boolean | null} | null} Resist */

/** @typedef {{state?: string, fraction?: number | null, recordIds?: string[]} | null | undefined} Entry */

/** @typedef {{rowKey: string, despite?: unknown}} Request `despite` applies the row whatever the save did */

/**
 * Whether the target's own save at the cast is thrown against a modifier row. A ward's save is its attacker's, later; a row on a recipient or the
 * caster is taken willingly; and one that names nobody is saved against only where it states a save of its own.
 * @param {Row} row
 * @param {Save} save
 * @returns {boolean}
 */
export function modResisted(row, save) {
  if (!isModRow(row) || row.type === "ward" || isOwnSaveRow(row) || !saveGoverns(row, save)) return false;
  return row.appliesTo ? ["target", "area"].includes(row.appliesTo) : Boolean(row.saveEffect);
}

/**
 * Whether the save kept a modifier row off its target, or left it to the Judge, with nothing written.
 * @param {{row: {type?: string} | null | undefined, entry: Entry}} of
 * @returns {boolean}
 */
export function isSpared({ row, entry }) {
  if (!entry || !isModRow(row) || entry.recordIds?.length) return false;
  return entry.state === "judge" || (entry.state === "applied" && entry.fraction === 0);
}

/**
 * Whether a request applies a row the save kept off.
 * @param {{request: Request, row: {type?: string} | undefined, entry: Entry}} of
 * @returns {boolean}
 */
export const appliesAnyway = ({ request, row, entry }) => request.despite === true && isSpared({ row, entry });

/**
 * The requests of a press with every other modifier the save kept off the same target, so one record holds them all.
 * @param {{requests: Request[], rows: Array<{row: {type?: string}, key: string}>, entryOf: (rowKey: string) => Entry}} of
 * @returns {Request[]}
 */
export function withSpared({ requests, rows, entryOf }) {
  if (requests.every(({ despite }) => despite !== true)) return requests;
  const asked = new Set(requests.map(({ rowKey }) => rowKey));
  return [...requests, ...rows.filter(({ row, key }) => !asked.has(key) && isSpared({ row, entry: entryOf(key) })).map(({ key }) => ({ rowKey: key, despite: true }))];
}

/**
 * The entry a modifier row leaves on a target. `lands` is false where the save kept it off, or left it to the Judge since part of a modifier is no
 * figure of the book's; the entry then names no record.
 * @param {{row: Row, save: Save, resist: Resist, by: string | null, despite: boolean}} of
 * @returns {{lands: boolean, entry: {by: string | null, state: string, recordIds: string[], [key: string]: unknown}}}
 */
export function modEntry({ row, save, resist, by, despite }) {
  const made = resist && modResisted(row, save) ? saveFractionOf(row, save, resist) : null;
  const saved = made ? { saved: made.saved } : {};
  if (despite) return { lands: true, entry: { by, state: "applied", ...saved, despite: true, recordIds: [] } };
  if (!made || made.fraction === 1) return { lands: true, entry: { by, state: "applied", ...saved, recordIds: [] } };
  return { lands: false, entry: { by, ...saved, ...(made.fraction === 0 ? { state: "applied", fraction: 0 } : { state: "judge" }), recordIds: [] } };
}
