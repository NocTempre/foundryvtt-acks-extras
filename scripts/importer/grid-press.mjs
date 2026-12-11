/**
 * The grid press: the source adapter that finds one printed grid in the seat's
 * open book by its own structure and returns staging records in memory,
 * `{source, entry, field, value, in}`, one set for each label-band row of the
 * page it found. The transforms under `transforms/*-grid-records.mjs` read the
 * records and nothing else does; the record-side parsers (`weapon-tables.mjs`
 * `weaponRowsOf`) turn the folded rows into items.
 *
 * The page is found blind. A grid's recipe names the columns of its table and,
 * for each of the ones that identify it, a word-free predicate its cells must
 * satisfy (`die`, `digit`, `int-or-dash`, `fraction`, `letters`). Every page
 * within `WINDOW` of the recipe's page is scored by how many of its rows fit;
 * the best fit wins, a runner-up fitting at least half as well makes the find
 * `ambiguous`, and a window with no fit falls back to the one page of the whole
 * book that fits, else `not-found`. The recipe's `page` is the shipped page
 * reference (the citation, which the cites keep) and `WINDOW` is today's search
 * reach around it, a figure of this search and no book value: neither says what
 * any cell holds, and a printing whose columns moved comes back `not-found`
 * instead of a wrong page. A row's words are matched by no one here: the label,
 * the type band's text, the icon text and each cell go out as printed.
 *
 * `readGrid` is the pure read over an injected page reader; `pressGrid` runs it
 * on the seat's open book and keeps the answer, a miss included, per book handle
 * (a book connected again is a new handle).
 */
import { MODULE_ID } from "./constants.mjs";
import { pageItems } from "./extract.mjs";
import { rowsByY, joinRuns, tidyRowName } from "./table-extract.mjs";
import { bindRowCells } from "./weapon-tables.mjs";
import { ctx } from "./importing/state.mjs";

/** How many pages either side of the recipe's page are searched first. */
const WINDOW = 14;

/** The fewest fitting rows that make a page a candidate; a page's row count is never the threshold. */
const MIN_FIT = 6;

/** Lone footnote marks the text layer y-merges into a row. */
const MARKS = /^[*†‡]+$/;

/** The cell predicates a recipe's `fit` names, by kind. */
const PREDICATES = Object.freeze({
  die: /^\d*d\d+/i,
  digit: /\d/,
  "int-or-dash": /^([+-]?\d+|[-–—])$/,
  fraction: /^(\d+(\s*\/\s*\d+)?|[-–—])$/,
  letters: /[A-Za-z]{2}/,
});

/**
 * Every label-band row of a page's items, in page order: the row's label, the
 * label tidied as a name, the text of its type band, the text between the type
 * band and the recipe's `iconsBefore` column (where the damage icons print) and
 * its cells bound to the recipe's columns. A run left of the recipe's `band`,
 * blank, or a lone footnote mark is dropped first. Pure.
 *
 * @param {{str: string, x: number, y: number}[]} items one page's items
 * @param {object} recipe a grid recipe (`labelMaxX`, `typeBand`, `columns`, `rowTol`, `band`, `iconsBefore`)
 * @returns {{label: string, tidy: string, type: string, icons: string, cells: Record<string,string>}[]}
 */
export function gridRows(items, recipe) {
  const band = recipe.band ?? {};
  const kept = items.filter((it) => {
    const s = String(it.str ?? "").trim();
    return s && !MARKS.test(s) && it.x >= (band.x0 ?? -Infinity) && it.x < (band.x1 ?? Infinity);
  });
  const stop = recipe.columns.find((col) => col.key === recipe.iconsBefore);
  const iconsEnd = stop ? stop.x - (stop.tol ?? 0) : -Infinity;
  const out = [];
  for (const r of rowsByY(kept, recipe.rowTol ?? 3)) {
    const label = joinRuns(r.items.filter((it) => it.x < recipe.labelMaxX)).replace(/\s+/g, " ").trim();
    if (!label) continue;
    out.push({
      label,
      tidy: tidyRowName(label),
      type: joinRuns(r.items.filter((it) => it.x >= recipe.typeBand.x0 && it.x < recipe.typeBand.x1)),
      icons: r.items.filter((it) => it.x >= recipe.typeBand.x1 && it.x < iconsEnd).sort((a, b) => a.x - b.x).map((it) => it.str).join(""),
      cells: bindRowCells(r.items.filter((it) => it.x >= recipe.typeBand.x1), recipe.columns),
    });
  }
  return out;
}

/** How many of a page's rows satisfy every predicate of the recipe's `fit`. Pure. */
export function gridFit(rows, recipe) {
  const need = Object.entries(recipe.fit ?? {});
  if (!need.length) return 0;
  return rows.filter((row) => need.every(([key, kind]) => PREDICATES[kind]?.test(row.cells[key] ?? ""))).length;
}

/**
 * Find a recipe's grid in a book and read its rows. `read(doc, n)` returns one
 * page's `{items}` and is injected so a caller can watch or shift the reads.
 * The window around the recipe's page is scored whole; a window with no fit
 * falls back to the rest of the book.
 *
 * @param {object} doc an open PDF
 * @param {object} recipe a grid recipe
 * @param {(doc: object, n: number) => Promise<{items: object[]}>} [read]
 * @returns {Promise<{page: number|null, rows: object[], reason: string|null, fit: number, next: number}>}
 *   `reason` is null where a page was found, else `not-found` or `ambiguous`;
 *   `rows` is empty then. `fit` is the best page's fitting rows and `next` the runner-up's.
 */
export async function readGrid(doc, recipe, read = pageItems) {
  const last = doc.numPages;
  const guess = recipe.page ?? 1;
  const seen = new Map();
  const score = async (p) => {
    const { items } = await read(doc, p);
    const rows = gridRows(items ?? [], recipe);
    const fit = gridFit(rows, recipe);
    seen.set(p, { fit, rows: fit >= MIN_FIT ? rows : null });
  };
  const ranked = () =>
    [...seen].filter(([, s]) => s.fit >= MIN_FIT).sort((a, b) => b[1].fit - a[1].fit || Math.abs(a[0] - guess) - Math.abs(b[0] - guess) || a[0] - b[0]);
  for (let p = Math.max(1, guess - WINDOW); p <= Math.min(last, guess + WINDOW); p++) await score(p);
  let hits = ranked();
  if (hits.length) {
    const [[page, best], second] = hits;
    const next = second?.[1].fit ?? 0;
    if (next * 2 >= best.fit) return { page: null, rows: [], reason: "ambiguous", fit: best.fit, next };
    return { page, rows: best.rows, reason: null, fit: best.fit, next };
  }
  for (let p = 1; p <= last; p++) if (!seen.has(p)) await score(p);
  hits = ranked();
  if (hits.length === 1) return { page: hits[0][0], rows: hits[0][1].rows, reason: null, fit: hits[0][1].fit, next: 0 };
  return { page: null, rows: [], reason: "not-found", fit: hits[0]?.[1].fit ?? 0, next: hits[1]?.[1].fit ?? 0 };
}

/** The reads `pressGrid` keeps, by open book handle and then grid id. */
const kept = new WeakMap();

/**
 * Press one grid off the seat's own book. `records` carries each row's fields,
 * `label`, `tidy`, `type`, `icons` and `cells.<column>`, under the entry
 * `grid.<grid>.<n>`, and the book and found page in each record's `in`. `reason`
 * is null where the grid was found, else `book-closed` (the recipe's book is not
 * open here), `not-found` or `ambiguous`; `records` is empty then. The answer,
 * a miss included, is kept for the book handle, and each caller gets its own
 * copy. A throw from a page read is the caller's, and is not kept.
 *
 * @param {object} recipe a grid recipe (`book`, `grid`, `page` and the columns)
 * @returns {Promise<{records: {source: string, entry: string, field: string, value: *, in: {book: string, page: number|null}}[], reason: string|null, page: number|null, fit: number, next: number}>}
 */
export async function pressGrid(recipe) {
  const doc = ctx.sessionDocs.get(recipe.book)?.doc;
  if (!doc) return { records: [], reason: "book-closed", page: null, fit: 0, next: 0 };
  if (!kept.has(doc)) kept.set(doc, new Map());
  const byGrid = kept.get(doc);
  let found = byGrid.get(recipe.grid);
  if (!found) {
    found = readGrid(doc, recipe);
    byGrid.set(recipe.grid, found);
    found.catch(() => {
      if (byGrid.get(recipe.grid) === found) byGrid.delete(recipe.grid);
    });
  }
  const { page, rows, reason, fit, next } = structuredClone(await found);
  if (reason) console.warn(`${MODULE_ID} | grid ${recipe.grid} ${reason}: best fit ${fit}, next ${next}`);
  const where = { book: recipe.book, page };
  const records = rows.flatMap((row, i) => {
    const entry = `grid.${recipe.grid}.${i + 1}`;
    const put = (field, value) => ({ source: recipe.book, entry, field, value, in: where });
    return [
      put("label", row.label),
      put("tidy", row.tidy),
      put("type", row.type),
      put("icons", row.icons),
      ...Object.entries(row.cells).map(([key, value]) => put(`cells.${key}`, value)),
    ];
  });
  return { records, reason, page, fit, next };
}
