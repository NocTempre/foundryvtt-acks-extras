/**
 * Stage 2 transform: the weapons grid's raw rows, from the staging records the
 * grid press puts for it (`grid-press.mjs` `pressGrid`). It reads records only:
 * it opens no book and matches no word. `importWeapons`
 * (`importing/equipment.mjs`) takes its rows through `rowsOf` and
 * `weapon-tables.mjs` `weaponRowsOf` parses them.
 */

/** The books whose weapons grid this transform stands for, by book id. */
export const BOOKS = Object.freeze({ rr: true });

/** The prefix of a record field that names one cell, `cells.<column>`. */
const CELL = "cells.";

/**
 * The rows the press found, in page order, each `{label, tidy, type, icons,
 * cells}` as `gridRows` reads them, and `seam: true` on a lone label the press
 * took at a seam between two pages; none where the press found no grid.
 * @param {{records: {entry: string, field: string, value: *}[], reason: string|null}} press `pressGrid`'s result
 * @returns {{label: string, tidy: string, type: string, icons: string, cells: Record<string,string>, seam?: true}[]}
 */
export function rowsOf(press) {
  if (press?.reason) return [];
  const rows = new Map();
  for (const { entry, field, value } of press?.records ?? []) {
    if (!rows.has(entry)) rows.set(entry, { label: "", tidy: "", type: "", icons: "", cells: {} });
    const row = rows.get(entry);
    if (field.startsWith(CELL)) row.cells[field.slice(CELL.length)] = value;
    else row[field] = value;
  }
  return [...rows.values()];
}
