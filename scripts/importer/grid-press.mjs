/**
 * The grid press: the source adapter that finds one printed grid in the seat's
 * open book by its own structure and returns staging records in memory,
 * `{source, entry, field, value, in}`, one set for each label-band row of the
 * page it found (and of the pages it goes on across, below). The transforms
 * under `transforms/*-grid-records.mjs` read the records and nothing else does;
 * the record-side parsers (`weapon-tables.mjs` `weaponRowsOf`, `armor-tables.mjs`
 * `armorRowsOf`) turn the folded rows into items.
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
 * A grid a printing splits across two pages is read whole, by shape alone. The
 * best page takes the rows that lead the page after it where its own last label
 * row belongs to the grid, and the rows that trail the page before it where its
 * own first label row does; a row belongs where it fits, carries at least
 * `MIN_CELLS` bound cells, or is a lone label (a sub-header) directly before one
 * that does, and a joined stretch holds a fitting row. A page is never joined
 * by its fit alone, and one that is joined is no runner-up. Each record's `in`
 * names the page its row was read from; the cites stay the recipe's page.
 *
 * `readGrid` is the pure read over an injected page reader; `pressGrid` runs it
 * on the seat's open book and keeps the answer, a miss included, per book handle
 * (a book connected again is a new handle).
 */
import { MODULE_ID } from "./constants.mjs";
import { pageItems } from "./extract.mjs";
import { rowsByY, joinRuns, tidyRowName } from "./table-extract.mjs";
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
 * Bind a y-row's runs to a recipe's declared columns by nearest-x; a windowed
 * column (`w`) takes every run in [x, x+w] for a multi-run cell.
 * @returns {Record<string,string>} raw cell text per column key
 */
function bindRowCells(runs, columns) {
  const point = {};
  const windows = {};
  for (const run of runs) {
    let best = null;
    for (const col of columns) {
      if (col.w != null) {
        if (run.x >= col.x - 2 && run.x < col.x + col.w) best = { col, d: 0, win: true };
        continue;
      }
      const d = Math.abs(run.x - col.x);
      if (d <= (col.tol ?? 12) && (!best || d < best.d)) best = { col, d, win: false };
    }
    if (!best) continue;
    if (best.win) (windows[best.col.key] ??= []).push(run);
    else if (!point[best.col.key] || best.d < point[best.col.key].d) point[best.col.key] = { d: best.d, run };
  }
  const cells = {};
  for (const [key, { run }] of Object.entries(point)) cells[key] = String(run.str).trim();
  for (const [key, runs2] of Object.entries(windows)) {
    cells[key] = runs2.sort((a, b) => a.x - b.x).map((r) => r.str).join("").replace(/\s+/g, " ").trim();
  }
  return cells;
}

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

/**
 * True where a row satisfies every predicate of the recipe's `fit`. A key is a
 * column of the recipe, except `type` and `label`, which name the row's own
 * type band and label band. Pure.
 */
export function rowFits(row, recipe) {
  const need = Object.entries(recipe.fit ?? {});
  const text = (key) => (key === "type" || key === "label" ? row[key] : row.cells[key]) ?? "";
  return need.length > 0 && need.every(([key, kind]) => PREDICATES[kind]?.test(text(key)));
}

/** How many of a page's rows satisfy every predicate of the recipe's `fit`. Pure. */
export function gridFit(rows, recipe) {
  return rows.filter((row) => rowFits(row, recipe)).length;
}

/** The fewest bound cells that make a label row part of a grid when its fit predicates fail (a data row with a blank cell). */
const MIN_CELLS = 2;

/** Whether a row is the grid's own: it fits, or it carries at least `MIN_CELLS` bound cells. */
const own = (row, recipe) => rowFits(row, recipe) || Object.keys(row.cells).length >= MIN_CELLS;

/** Whether a row is a lone label (no bound cell): a sub-header when an own row follows it. */
const lone = (row) => Object.keys(row.cells).length === 0;

/**
 * The rows of a page a grid that began on the previous page goes on with: its
 * leading rows, each own or a lone label directly before an own row, up to the
 * first row that is neither. Empty unless the stretch holds a fitting row.
 */
function leadingRows(rows, recipe) {
  let n = 0;
  while (n < rows.length && (own(rows[n], recipe) || (lone(rows[n]) && n + 1 < rows.length && own(rows[n + 1], recipe)))) n++;
  return rows.slice(0, n).some((r) => rowFits(r, recipe)) ? rows.slice(0, n) : [];
}

/** Whether a page's grid runs to its last label row: nothing follows the last own row but at most one lone label (a sub-header cut off from its rows). */
function runsToEnd(rows, recipe) {
  let i = rows.length - 1;
  if (i >= 0 && lone(rows[i])) i--;
  return i >= 0 && own(rows[i], recipe);
}

/** Whether a page's first label row is the grid's: an own row, or a lone label directly before one. */
function startsInGrid(rows, recipe) {
  return rows.length > 0 && (own(rows[0], recipe) || (lone(rows[0]) && rows.length > 1 && own(rows[1], recipe)));
}

/**
 * The rows of a page a grid that goes on onto the next page began with: its
 * trailing rows, mirror of `leadingRows`. Empty unless the grid runs to the
 * page's end and the stretch holds a fitting row.
 */
function trailingRows(rows, recipe) {
  if (!runsToEnd(rows, recipe)) return [];
  let k = rows.length;
  while (k > 0 && (own(rows[k - 1], recipe) || (lone(rows[k - 1]) && (k === rows.length || own(rows[k], recipe))))) k--;
  const stretch = rows.slice(k);
  return stretch.some((r) => rowFits(r, recipe)) ? stretch : [];
}

/**
 * Find a recipe's grid in a book and read its rows. `read(doc, n)` returns one
 * page's `{items}` and is injected so a caller can watch or shift the reads.
 * The window around the recipe's page is scored whole; a window with no fit
 * falls back to the rest of the book. A grid the printing splits across two
 * pages is read whole: the best page takes the leading rows of the page after
 * it where its own grid runs to its last label row, and the trailing rows of the
 * page before it where its own first label row is the grid's, and a page taken
 * so is no runner-up. Each row carries `page`, the page it was read from.
 *
 * @param {object} doc an open PDF
 * @param {object} recipe a grid recipe
 * @param {(doc: object, n: number) => Promise<{items: object[]}>} [read]
 * @returns {Promise<{page: number|null, rows: object[], reason: string|null, fit: number, next: number}>}
 *   `reason` is null where a page was found, else `not-found` or `ambiguous`;
 *   `rows` is empty then. `page` is the best page, `fit` its fitting rows and `next` the runner-up's.
 */
export async function readGrid(doc, recipe, read = pageItems) {
  const last = doc.numPages;
  const guess = recipe.page ?? 1;
  const seen = new Map();
  const score = async (p) => {
    const { items } = await read(doc, p);
    const rows = gridRows(items ?? [], recipe);
    const fit = gridFit(rows, recipe);
    seen.set(p, { fit, rows: fit > 0 ? rows : null });
  };
  const rowsOn = async (p) => {
    if (p < 1 || p > last) return [];
    if (!seen.has(p)) await score(p);
    return seen.get(p).rows ?? [];
  };
  const ranked = () =>
    [...seen].filter(([, s]) => s.fit >= MIN_FIT).sort((a, b) => b[1].fit - a[1].fit || Math.abs(a[0] - guess) - Math.abs(b[0] - guess) || a[0] - b[0]);
  // The best page with the pages its grid goes on onto, in page order; the rest are the candidates left.
  const settle = async (hits) => {
    const [page, best] = hits[0];
    const before = startsInGrid(best.rows, recipe) ? trailingRows(await rowsOn(page - 1), recipe) : [];
    const after = runsToEnd(best.rows, recipe) ? leadingRows(await rowsOn(page + 1), recipe) : [];
    const taken = new Set([page, ...(before.length ? [page - 1] : []), ...(after.length ? [page + 1] : [])]);
    const rows = [
      ...before.map((r) => ({ ...r, page: page - 1 })),
      ...best.rows.map((r) => ({ ...r, page })),
      ...after.map((r) => ({ ...r, page: page + 1 })),
    ];
    return { page, best, rows, rest: hits.filter(([p]) => !taken.has(p)) };
  };
  for (let p = Math.max(1, guess - WINDOW); p <= Math.min(last, guess + WINDOW); p++) await score(p);
  let hits = ranked();
  if (hits.length) {
    const { page, best, rows, rest } = await settle(hits);
    const next = rest[0]?.[1].fit ?? 0;
    if (next * 2 >= best.fit) return { page: null, rows: [], reason: "ambiguous", fit: best.fit, next };
    return { page, rows, reason: null, fit: best.fit, next };
  }
  for (let p = 1; p <= last; p++) if (!seen.has(p)) await score(p);
  hits = ranked();
  if (hits.length) {
    const { page, best, rows, rest } = await settle(hits);
    if (!rest.length) return { page, rows, reason: null, fit: best.fit, next: 0 };
  }
  return { page: null, rows: [], reason: "not-found", fit: hits[0]?.[1].fit ?? 0, next: hits[1]?.[1].fit ?? 0 };
}

/** The reads `pressGrid` keeps, by open book handle and then grid id. */
const kept = new WeakMap();

/**
 * Press one grid off the seat's own book. `records` carries each row's fields,
 * `label`, `tidy`, `type`, `icons` and `cells.<column>`, under the entry
 * `grid.<grid>.<n>`, and the book and the page the row was read from in each
 * record's `in`. `reason` is null where the grid was found, else `book-closed`
 * (the recipe's book is not open here), `not-found` or `ambiguous`; `records`
 * is empty then. `page` is the best page. The answer, a miss included, is kept
 * for the book handle, and each caller gets its own copy. A throw from a page
 * read is the caller's, and is not kept.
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
  const records = rows.flatMap((row, i) => {
    const entry = `grid.${recipe.grid}.${i + 1}`;
    const put = (field, value) => ({ source: recipe.book, entry, field, value, in: { book: recipe.book, page: row.page } });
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
