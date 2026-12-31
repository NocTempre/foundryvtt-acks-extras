/**
 * The grid press: the source adapter that finds one printed grid in the seat's
 * open book by its own structure and returns staging records in memory,
 * `{source, entry, field, value, in}`, one set for each label-band row of the
 * page it found (and of the pages it goes on across, below). The transforms
 * under `transforms/*-grid-records.mjs` read the records and nothing else does;
 * `transforms/weapon-grid-records.mjs` `weaponRows` and
 * `transforms/armor-grid-records.mjs` `armorRows` name the folded rows, and
 * `weapon-tables.mjs` and `armor-tables.mjs` bind them into items.
 *
 * The page is found blind. A grid's recipe names the columns of its table and,
 * for each of the ones that identify it, a word-free predicate its cells must
 * satisfy (`die`, `digit`, `int-or-dash`, `fraction`, `letters`, `price`). Every page
 * within `WINDOW` of the recipe's page is scored by how many of its rows fit;
 * the best fit wins, a runner-up fitting at least half as well makes the find
 * `ambiguous`, and a window with no fit falls back to the one page of the whole
 * book that fits, else `not-found`. The recipe's `page` is the shipped page
 * reference (where the search centres, and the citation a price row keeps) and `WINDOW` is today's search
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
 * by its fit alone, and one that is joined is no runner-up; the grid's fit is
 * its pages' together. Page furniture is told by recurrence: a lone label whose
 * text (each run of digits one mark) stands at the same baseline, within the
 * recipe's `rowTol`, on the page two before or two after is dropped from the
 * head and the foot of every page the press takes rows from, before the pages
 * are joined. A lone label at a seam that survives, a sub-header or a line that
 * does not recur, is marked `seam`. Each record's `in` names the page its row
 * was read from, which a weapons or armour row cites; a price row cites its
 * recipe's page.
 *
 * A price grid (a recipe with `sides`) prints several sides across each line, so
 * its rows are printed lines read by `sideLines`: each named side is a cell
 * with its name, the price that bled into it, its cost cell and its encumbrance
 * cell, and a page fits by the lines whose every side satisfies the recipe's
 * predicates. Two price grids that face each other overlap in their bands, so a
 * side also fits only where its name starts at the edge of its band.
 *
 * A priced list (a recipe with `bands`) prints a row's cells on one line or on
 * two either side of it, so its rows are read by `bandRows`: one a price, each
 * band's cell the runs nearest that price's line, a printed line apart by a
 * newline.
 *
 * `readGrid` is the pure read over an injected page reader; `pressGrid` runs it
 * on the seat's open book and keeps the answer, a miss included, per book handle
 * (a book connected again is a new handle).
 */
import { MODULE_ID } from "./constants.mjs";
import { pageItems } from "./extract.mjs";
import { rowsByY, joinRuns, tidyRowName } from "./table-extract.mjs";
import { ctx } from "./importing/state.mjs";
import { NAME_GAP, PRICE_LEAD, TRAILING_AMOUNT, THOUSANDS_SPLIT, dropCapitals } from "./gear-prices.mjs";

/** How many pages either side of the recipe's page are searched first. */
const WINDOW = 14;

/** The fewest fitting rows that make a page a candidate, where a recipe states no `fewest`; a page's row count is never the threshold. */
const MIN_FIT = 6;

/** Lone footnote marks the text layer y-merges into a row. */
const MARKS = /^[*†‡]+$/;

/** The cell predicates a recipe's `fit` names, by kind (`price` is the price grids'). */
const PREDICATES = Object.freeze({
  "die": /^\d*d\d+/i,
  "digit": /\d/,
  "int-or-dash": /^([+-]?\d+|[-–—])$/,
  "fraction": /^(\d+(\s*\/\s*\d+)?|[-–—])$/,
  "letters": /[A-Z]{2}/i,
  "span": /\b(?:instant|(?:round|turn|hour|day)s?)\b/iu, // a cell that prints a length of time
  "price-range": /^\d[^–—-]*[–—-]\s*\d/u, // a cell that prints two prices and the dash between them
  "price": PRICE_LEAD, // a cell that opens with an amount in coin units (the pattern is `gear-prices.mjs`'s)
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
    cells[key] = runs2.sort((a, b) => a.x - b.x).map((r) => r.str).join("").replaceAll(/\s+/g, " ").trim();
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
 * @returns {{label: string, tidy: string, type: string, icons: string, cells: Record<string,string>, y: number}[]}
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
    const label = joinRuns(r.items.filter((it) => it.x < recipe.labelMaxX)).replaceAll(/\s+/g, " ").trim();
    if (!label) continue;
    out.push({
      label,
      tidy: tidyRowName(label),
      type: joinRuns(r.items.filter((it) => it.x >= recipe.typeBand.x0 && it.x < recipe.typeBand.x1)),
      icons: r.items.filter((it) => it.x >= recipe.typeBand.x1 && it.x < iconsEnd).sort((a, b) => a.x - b.x).map((it) => it.str).join(""),
      cells: bindRowCells(r.items.filter((it) => it.x >= recipe.typeBand.x1), recipe.columns),
      y: r.y, // not a record: it only places the row for the furniture test
    });
  }
  return out;
}

/**
 * True where a row satisfies every predicate of the recipe's `fit`. A key is a
 * column of the recipe, except `type` and `label`, which name the row's own
 * type band and label band. A price line fits where every side the recipe
 * prints is on it and fits (`sideFits`). Pure.
 */
export function rowFits(row, recipe) {
  const need = Object.entries(recipe.fit ?? {});
  if (row.sides) return row.sides.length === recipe.sides.length && row.sides.every((side) => sideFits(side, recipe));
  const text = (key) => (key === "type" || key === "label" ? row[key] : row.cells[key]) ?? "";
  return need.length > 0 && need.every(([key, kind]) => PREDICATES[kind]?.test(text(key)));
}

/**
 * Whether a printed side of a price line satisfies every predicate of the
 * recipe's `fit`, which name the side's own cells (`name`, `cost`, `enc`), and
 * its name starts within `CELL_TOL` of its band's edge: two price grids that
 * face each other overlap in their bands, and where the name starts is what
 * tells their columns apart.
 */
function sideFits(side, recipe) {
  const need = Object.entries(recipe.fit ?? {});
  return need.length > 0 && side.lead <= CELL_TOL && need.every(([key, kind]) => PREDICATES[kind]?.test(side[key] ?? ""));
}

/** How many of a page's rows satisfy every predicate of the recipe's `fit`. Pure. */
export function gridFit(rows, recipe) {
  return rows.filter((row) => rowFits(row, recipe)).length;
}

/** How far a run may sit from a price cell's x-anchor, and how far past its band's edge a side's name may start, in page units. */
const CELL_TOL = 16;

/**
 * The whole cell at an x-anchor: every run within tol, plus any run in `extra`,
 * in x order, joined. The nearest run alone truncates a price split across runs.
 */
function cellAt(runs, x, tol = CELL_TOL, extra = []) {
  return runs
    .filter((r) => Math.abs(r.x - x) <= tol || extra.includes(r))
    .sort((a, b) => a.x - b.x)
    .map((r) => r.str.trim())
    .join("")
    .trim();
}

/**
 * Every printed line of a price page's items that carries a named side, in page
 * order. A price page prints two or more sides (Item, Cost and Enc) across each
 * line, so a line is `{sides, cells}`: each named side is `{side, name, bled,
 * cost, enc}` in the recipe's `sides` order, and `cells` holds the side's
 * non-empty cost and encumbrance text under `<side>.cost` and `<side>.enc`.
 * Only footnote marks and blank runs are dropped first: a small-capped first
 * letter prints as a run of its own, so no tab filter is run here.
 *
 * A side's name is its runs inside the recipe's name band, less any run that
 * opens with a price (a range or a long figure begins left of the band's edge
 * and belongs to the cost cell, whole), with the drop capitals restored and
 * the runs joined by the recipe's name gap. A price that shares a run with the
 * name's tail (`bled`) is taken off the name before it is tidied, since the
 * tidier treats a comma as separating name parts, and a thousands comma the
 * tidier and the run gap split is rejoined after. The bled figure and the cost
 * and encumbrance cells go out as printed. Pure.
 *
 * @param {{str: string, x: number, y: number, w?: number}[]} items one page's items
 * @param {object} recipe a price recipe (`sides`, `rowTol`, `nameGap`)
 * @returns {{sides: {side: number, name: string, bled: string, cost: string, enc: string}[], cells: Record<string,string>, y: number}[]}
 */
export function sideLines(items, recipe) {
  const kept = items.filter((it) => {
    const s = String(it.str ?? "").trim();
    return s && !MARKS.test(s);
  });
  const out = [];
  for (const r of rowsByY(kept, recipe.rowTol ?? 3)) {
    const sides = [];
    recipe.sides.forEach((geometry, side) => {
      const bandRuns = r.items.filter((it) => it.x >= geometry.nameX0 && it.x < geometry.nameX1);
      const priceRuns = bandRuns.filter((it) => PRICE_LEAD.test(it.str.trim()));
      const nameRuns = bandRuns.filter((it) => !priceRuns.includes(it));
      const raw = joinRuns(dropCapitals(nameRuns), recipe.nameGap ?? NAME_GAP).replaceAll(/\s+/g, " ").trim();
      if (!raw || raw.length < 2) return;
      const bled = TRAILING_AMOUNT.exec(raw);
      const name = tidyRowName(bled ? raw.slice(0, bled.index).replace(/[\s,]+$/, "") : raw).replace(THOUSANDS_SPLIT, "$1,");
      if (!name || name.length < 2) return;
      sides.push({
        side,
        lead: Math.min(...nameRuns.map((it) => it.x)) - geometry.nameX0, // not a record: it only scores the page
        name,
        bled: bled ? bled[1] : "",
        cost: cellAt(r.items, geometry.costX, CELL_TOL, priceRuns),
        enc: geometry.encX != null ? cellAt(r.items, geometry.encX) : "",
      });
    });
    if (!sides.length) continue;
    const cells = {};
    for (const s of sides) {
      if (s.cost) cells[`${s.side}.cost`] = s.cost;
      if (s.enc) cells[`${s.side}.enc`] = s.enc;
    }
    out.push({ sides, cells, y: r.y }); // `y` is not a record either
  }
  return out;
}

/** @typedef {{str: string, x: number, y: number, w?: number}} Run One run of a page's text. */
/** @typedef {{from: number, to: number}} Band */
/** @typedef {{cost: Band} & Record<string, Band>} Bands Each cell's band, by its key. */

/** How far a run may stand from its row's price line, in page units. */
const ROW_REACH = 7;

/**
 * Every row of a priced list on a page, in page order: one a run in the `cost`
 * band that opens with a price. A band's cell is the runs of the band nearer to
 * that price than to any other, its printed lines joined by a newline; `label`
 * is the `name` band's, tidied. Pure.
 *
 * @param {Run[]} items one page's items
 * @param {{bands: Bands, rowTol?: number, nameGap?: number}} recipe
 * @returns {{label: string, tidy: string, type: string, icons: string, cells: Record<string,string>, y: number}[]}
 */
export function bandRows(items, recipe) {
  const { rowTol = 3, nameGap = NAME_GAP } = recipe;
  const within = (/** @type {Band} */ { from, to }) => items.filter((it) => it.str.trim() && it.x >= from && it.x < to);
  const prices = within(recipe.bands.cost).filter((it) => PRICE_LEAD.test(it.str.trim())).sort((one, other) => one.y - other.y);
  return prices.map((price) => {
    const mine = (/** @type {Run} */ it) => {
      const away = Math.abs(it.y - price.y);
      return away <= ROW_REACH && prices.every((other) => other === price || Math.abs(it.y - other.y) > away);
    };
    /** @type {Record<string, string>} */
    const cells = {};
    for (const [key, band] of Object.entries(recipe.bands)) {
      const lines = /** @type {{y: number, items: Run[]}[]} */ (rowsByY(within(band).filter(mine), rowTol)).sort((one, other) => one.y - other.y);
      const text = lines.map((line) => String(joinRuns(dropCapitals(line.items), nameGap))).join("\n");
      if (text) cells[key] = text;
    }
    const label = (cells["name"] ?? "").replaceAll("\n", " ");
    return { label, tidy: /** @type {string} */ (tidyRowName(label)), type: "", icons: "", cells, y: price.y };
  });
}

/**
 * The rows of a page by the recipe's shape: price lines where it names `sides` (its fitting ones alone where it states `fittingOnly`), a priced list's where it names `bands`, else label-band rows.
 * @param {Run[]} items
 * @param {{sides?: unknown, fittingOnly?: boolean, bands?: Bands}} recipe
 */
function rowsOnPage(items, recipe) {
  if (recipe.sides) {
    const lines = sideLines(items, recipe);
    return recipe.fittingOnly ? lines.filter((line) => rowFits(line, recipe)) : lines;
  }
  return recipe.bands ? bandRows(items, { ...recipe, bands: recipe.bands }) : gridRows(items, recipe);
}

/** The fewest bound cells that make a label row part of a grid when its fit predicates fail (a data row with a blank cell). */
const MIN_CELLS = 2;

/**
 * Whether a row is the grid's own: it fits, or it carries at least `MIN_CELLS`
 * bound cells. A price line is the grid's only where one of its sides starts
 * its name inside the grid's band, and either one of its sides fits or no cost
 * cell on it opens with a price: a facing price grid's lines have priced sides
 * that do not fit, and a header line has none.
 */
const own = (row, recipe) => {
  if (!row.sides) return rowFits(row, recipe) || Object.keys(row.cells).length >= MIN_CELLS;
  if (row.sides.every((side) => !(side.lead <= CELL_TOL))) return false;
  return row.sides.some((side) => sideFits(side, recipe)) || (Object.keys(row.cells).length >= MIN_CELLS && row.sides.every((side) => !PRICE_LEAD.test(side.cost)));
};

/** Whether a row is a lone label (no bound cell): a sub-header when an own row follows it. */
const lone = (row) => Object.keys(row.cells).length === 0;

/** A row's printed text, its price sides' names or its label and type band, each run of digits one mark (a folio changes page to page). */
const lineText = (row) =>
  (row.sides ? row.sides.map((side) => side.name).join(" ") : `${row.label} ${row.type}`).replaceAll(/\d+/g, "#").replaceAll(/\s+/g, " ").trim();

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
 * so is no runner-up, and the fit of a joined grid is the sum of its pages'.
 * Page furniture is dropped first, from the head and the foot of the best page
 * and of each neighbour it joins: a lone line is furniture where a lone line
 * with the same text stands within the recipe's `rowTol` of its baseline on the
 * page two before or two after (read on demand, so at most two reads outside
 * the window). A lone label that survives beside a seam, which may be a
 * sub-header or a line that does not recur, is marked `seam: true`; two such
 * lines at one seam still stop the join, and a split straight after the column
 * headers joins nothing. Each row carries `page`, the page it was read from.
 *
 * @param {object} doc an open PDF
 * @param {object} recipe a grid recipe
 * @param {(doc: object, n: number) => Promise<{items: object[]}>} [read]
 * @returns {Promise<{page: number|null, rows: object[], reason: string|null, fit: number, next: number}>}
 *   `reason` is null where a page was found, else `not-found` or `ambiguous`;
 *   `rows` is empty then. `page` is the best page, `fit` the grid's fitting rows
 *   (its joined pages' included) and `next` the runner-up page's.
 */
export async function readGrid(doc, recipe, read = pageItems) {
  const last = doc.numPages;
  const guess = recipe.page ?? 1;
  const seen = new Map();
  const score = async (p) => {
    const { items } = await read(doc, p);
    const rows = rowsOnPage(items ?? [], recipe);
    const fit = gridFit(rows, recipe);
    seen.set(p, { fit, rows: fit > 0 ? rows : null, lone: rows.filter(lone).map((r) => ({ y: r.y, text: lineText(r) })) });
  };
  const rowsOn = async (p) => {
    if (p < 1 || p > last) return [];
    if (!seen.has(p)) await score(p);
    return seen.get(p).rows ?? [];
  };
  const ranked = () =>
    [...seen].filter(([, s]) => s.fit >= (recipe.fewest ?? MIN_FIT)).sort((a, b) => b[1].fit - a[1].fit || Math.abs(a[0] - guess) - Math.abs(b[0] - guess) || a[0] - b[0]);
  // A lone line is page furniture where a lone line with its text stands at its baseline two pages away.
  const furniture = async (p, row) => {
    if (!lone(row) || row.y == null) return false;
    const text = lineText(row);
    if (!text) return false;
    for (const q of [p - 2, p + 2]) {
      if (q < 1 || q > last) continue;
      if (!seen.has(q)) await score(q);
      if (seen.get(q).lone.some((l) => l.text === text && Math.abs(l.y - row.y) <= (recipe.rowTol ?? 3))) return true;
    }
    return false;
  };
  const trimHead = async (p, rows) => {
    let i = 0;
    while (i < rows.length && (await furniture(p, rows[i]))) i++;
    return rows.slice(i);
  };
  const trimFoot = async (p, rows) => {
    let k = rows.length;
    while (k > 0 && (await furniture(p, rows[k - 1]))) k--;
    return rows.slice(0, k);
  };
  // The best page with the pages its grid goes on onto, in page order; the rest are the candidates left.
  const settle = async (hits) => {
    const [page, best] = hits[0];
    const body = await trimFoot(page, await trimHead(page, best.rows));
    const before = startsInGrid(body, recipe) ? trailingRows(await trimFoot(page - 1, await rowsOn(page - 1)), recipe) : [];
    const after = runsToEnd(body, recipe) ? leadingRows(await trimHead(page + 1, await rowsOn(page + 1)), recipe) : [];
    const taken = new Set([page, ...(before.length ? [page - 1] : []), ...(after.length ? [page + 1] : [])]);
    // A lone label that survives the trim beside a seam is a sub-header or a line that does not recur, and the shape cannot say which.
    const seamed = (list, at) => list.map((r, i) => (i === at && lone(r) ? { ...r, seam: true } : r));
    let mid = body;
    if (before.length) mid = seamed(mid, 0);
    if (after.length) mid = seamed(mid, mid.length - 1);
    const rows = [
      ...(before.length ? seamed(before, before.length - 1) : []).map((r) => ({ ...r, page: page - 1 })),
      ...mid.map((r) => ({ ...r, page })),
      ...(after.length ? seamed(after, 0) : []).map((r) => ({ ...r, page: page + 1 })),
    ];
    return { page, best, rows, whole: gridFit(rows, recipe), rest: hits.filter(([p]) => !taken.has(p)) };
  };
  for (let p = Math.max(1, guess - WINDOW); p <= Math.min(last, guess + WINDOW); p++) await score(p);
  let hits = ranked();
  if (hits.length) {
    const { page, rows, whole, rest } = await settle(hits);
    const next = rest[0]?.[1].fit ?? 0;
    if (next * 2 >= whole) return { page: null, rows: [], reason: "ambiguous", fit: whole, next };
    return { page, rows, reason: null, fit: whole, next };
  }
  for (let p = 1; p <= last; p++) if (!seen.has(p)) await score(p);
  hits = ranked();
  if (hits.length) {
    const { page, rows, whole, rest } = await settle(hits);
    if (!rest.length) return { page, rows, reason: null, fit: whole, next: 0 };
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
  return { records: recordsOf(recipe, rows), reason, page, fit, next };
}

/**
 * A cell as its record holds it: what the recipe's reader makes of it, or as printed.
 * @param {{read?: Record<string, (text: string) => unknown>}} recipe
 * @param {string} key
 * @param {string} text
 */
function cellValue({ read }, key, text) {
  const reader = read?.[key];
  return reader ? reader(text) : text;
}

/**
 * The staging records of a grid's rows (`readGrid`'s), one set per row and, on
 * a price grid, per printed side: `entry` is `grid.<grid>.<n>` and each record
 * names the book and the page its row was read from in `in`. A label-band row
 * puts `label`, `tidy`, `type`, `icons`, `seam` (only where the row is a lone
 * label the press took at a seam between two pages) and `cells.<column>`; a printed side
 * puts `line` (the running number of the printed line it sits on), `side`,
 * `name`, `bled`, `cost`, `enc` and `seam` (only where its line is a lone label
 * the press took at a seam). A cell the recipe's `read` names goes out as the
 * value that reader makes of it. Pure.
 */
export function recordsOf(recipe, rows) {
  let n = 0;
  return rows.flatMap((row, i) => {
    const mk = (entry) => (field, value) => ({ source: recipe.book, entry, field, value, in: { book: recipe.book, page: row.page } });
    if (row.sides) {
      return row.sides.flatMap((side) => {
        const put = mk(`grid.${recipe.grid}.${++n}`);
        return [
          put("line", i + 1),
          put("side", side.side),
          put("name", side.name),
          put("bled", side.bled),
          put("cost", side.cost),
          put("enc", side.enc),
          ...(row.seam ? [put("seam", true)] : []),
        ];
      });
    }
    const put = mk(`grid.${recipe.grid}.${i + 1}`);
    return [
      put("label", row.label),
      put("tidy", row.tidy),
      put("type", row.type),
      put("icons", row.icons),
      ...(row.seam ? [put("seam", true)] : []),
      ...Object.entries(row.cells).map(([key, value]) => put(`cells.${key}`, cellValue(recipe, key, value))),
    ];
  });
}
