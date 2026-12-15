/**
 * Stage 2 transform: the armour grid's rows, from the staging records the grid
 * press puts for it (`grid-press.mjs` `pressGrid`). It reads records only and
 * opens no book. A row is named by the words of its label in order, each found
 * by the `printKey` of the letters the page prints (`keyedWords`), so a word
 * the text layer welded to the next still reads; `ROWS` keys each armour row
 * by that sequence, and `BANDS` the category band's words. The tables hold the
 * words the armour binder decided on in the reference copy (RR p. 130), as
 * hashes, so a row the page spells otherwise reads blank, and is noted
 * (`noteBlank`). `importArmor` (`importing/equipment.mjs`) takes
 * `armorRows(rowsOf(press))` and `armor-tables.mjs` binds each.
 */
import { keyedWords, printedRowName } from "../printed-name.mjs";
import { noteBlank } from "../blank-reads.mjs";

/** The books whose armour grid this transform stands for, by book id. */
export const BOOKS = Object.freeze({ rr: true });

/** The prefix of a record field that names one cell, `cells.<column>`. */
const CELL = "cells.";

/**
 * Each armour row by the keys of its label's words in order: what the piece is, `helmet`, or `barding` with the system armour type its
 * material is nearest (barding has none of its own), whether its cost and
 * encumbrance scale with the mount (`sizeScales`), whether it is a rider on
 * other barding (`modifier`), and which of its words names its material.
 */
export const ROWS = {
  "qvnxd9 47gkh2 1e6jarm 1ww2klw": {},
  "1f3nbob 1ww2klw": {},
  "14pa49y 1ww2klw": {},
  "s86kmg 1ww2klw 1qvkxm7": {},
  "1wmriaz 1tmzpda": {},
  "108fh4h 1ww2klw": {},
  "qtyrbq 1tmzpda 1ww2klw": {},
  "c25bfi 1nmhhij 1ww2klw": {},
  "s86kmg 1ww2klw 4w1av4": {},
  "1kywafb 1jrrwg3 1ww2klw": {},
  "bjyogf 1ww2klw": {},
  "1jrrwg3 1ww2klw": {},
  "e9zs1c": {},
  "e9zs1c d9bm4i": {},
  "1396srk 4w1av4": { helmet: true },
  "1396srk 1qvkxm7": { helmet: true },
  "1wloffq 14pa49y": { barding: true, type: "light", sizeScales: true, material: 1 },
  "1wloffq 108fh4h": { barding: true, type: "medium", sizeScales: true, material: 1 },
  "1wloffq qtyrbq": { barding: true, type: "medium", sizeScales: true, material: 1 },
  "1wloffq bjyogf": { barding: true, type: "heavy", sizeScales: true, material: 1 },
  "1wloffq 1jrrwg3": { barding: true, type: "heavy", sizeScales: true, material: 1 },
  "1wloffq abb7j7": { barding: true, type: "light", sizeScales: false, modifier: true, material: 1 },
};

/** The category band's words in order → the system's armour type; the barding band's rows state their own. */
const BANDS = {
  "1ttel29 1qvkxm7 1ww2klw": "veryLight",
  "1qvkxm7 1ww2klw": "light",
  "ew9h86 1ww2klw": "medium",
  "4w1av4 1ww2klw": "heavy",
  "e9zs1c": "shield",
  "1wloffq": null,
};

const words = (table) => new Set(Object.keys(table).flatMap((seq) => seq.split(" ")));
const ROW_WORDS = words(ROWS);
const BAND_WORDS = words(BANDS);

/** The words of a text that name it in a table, figures passed over; null where one is not the table's. */
function named(text, vocab) {
  const read = keyedWords(text, vocab).filter((w) => !("figure" in w));
  return read.length && read.every((w) => w.key) ? read : null;
}

/** The key a table holds a list of read words under. */
const keyOf = (read) => read?.map((w) => w.key).join(" ") ?? "";

/**
 * The rows the press found, in page order, each `{entry, label, tidy, type,
 * icons, cells, page}` as `gridRows` reads them (`page` is the records' `in.page`,
 * the page the row was read from), and `seam: true` on a lone label the press
 * took at a seam between two pages; none where the press found no grid.
 * @param {{records: {entry: string, field: string, value: *, in?: {page: number|null}}[], reason: string|null}} press `pressGrid`'s result
 * @returns {{entry: string, label: string, tidy: string, type: string, icons: string, cells: Record<string,string>, page: number|null, seam?: true}[]}
 */
export function rowsOf(press) {
  if (press?.reason) return [];
  const rows = new Map();
  for (const { entry, field, value, in: from } of press?.records ?? []) {
    if (!rows.has(entry)) rows.set(entry, { entry, label: "", tidy: "", type: "", icons: "", cells: {}, page: from?.page ?? null });
    const row = rows.get(entry);
    if (field.startsWith(CELL)) row.cells[field.slice(CELL.length)] = value;
    else row[field] = value;
  }
  return [...rows.values()];
}

/** An armour row's AC cell: one figure, or a dash. The column headers and the notes under the table hold neither, so a row with one that names no row is noted. */
const AC_CELL = /^\s*(?:[+-]?\d+|[—–-])\s*$/;

/**
 * The armour rows of the folded rows, in page order: each row with a category
 * band and an AC or cost cell whose label's words name a row of `ROWS`, once
 * each, named as the page prints it (`printedRowName`), with the barding
 * material the word its row names. A row whose AC cell holds one figure or a
 * dash (`AC_CELL`) and whose words name no row is left out and noted.
 * @returns {{name: string, label: string, page: number|null, category: string, type: string|null, piece: object, cells: object}[]}
 */
export function armorRows(raw) {
  const out = [];
  const given = new Set();
  for (const r of raw ?? []) {
    const category = String(r.type ?? "").trim();
    const cells = r.cells ?? {};
    if (!category || (!cells.ac && !cells.cost)) continue;
    const read = named(r.tidy, ROW_WORDS);
    const key = keyOf(read);
    const piece = Object.hasOwn(ROWS, key) ? ROWS[key] : null;
    if (!piece) {
      if (AC_CELL.test(cells.ac ?? "")) noteBlank(r.entry, `p.${r.page}: its label names no armour row, so it is left out`);
      continue;
    }
    if (given.has(key)) continue;
    given.add(key);
    const { material, ...facts } = piece;
    out.push({
      name: printedRowName(r.tidy, read),
      label: r.label,
      page: r.page ?? null,
      category,
      type: facts.type ?? BANDS[keyOf(named(category, BAND_WORDS))] ?? null,
      piece: material === undefined ? facts : { ...facts, material: r.tidy.slice(read[material].from, read[material].to).toLowerCase() },
      cells,
    });
  }
  return out;
}
