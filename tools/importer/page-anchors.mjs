/**
 * Page-anchor readers for dev tooling: the columns of a page, and the heading, run-in, spoils and stat-pair
 * readers `compile-cookbook.mjs` and `harvest-page.mjs` use to find where an
 * entry sits on a page. They read a `pageItems` page and return text or anchors;
 * nothing at runtime calls them, so they live here and not in the shipped
 * importer.
 */
import { colOf, SPOIL_RE } from "../../scripts/importer/extract.mjs";

const HEADING_MIN_H = 12; // display headings are >=14pt; body is 9-10pt
const BIN = 10; // the width a run's start is rounded to in the histogram
const HALF = 0.5; // the slack a line start is given at an edge, and the share of a sorted list its median stands at
const COL_BIN_SHARE = 0.08; // a column-left bin holds this share of the page's body runs
const COL_MIN_GAP = 40; // lefts nearer than this are one column: the inner one is an indent
const LINE_TOL = 2; // pt between BASELINES that still print as one line: sub-point jitter, under the 9-10pt leading
const LINE_GAP = 12; // a hole this wide parts two blocks: over a stretched word space, under the corpus's 16pt gutter
const EDGE_TOL = 6; // how ragged one column's left edge is across the lines starting there
const COL_MIN_LINES = 5; // fewer lines than this is a caption or a stub, not a column
const COL_MIN_SHARE = 0.15; // a rescued column starts this share of the page's lines
const COL_MAX_CROSS = 0.1; // lines that may reach across a gutter and leave it one
const COL_MIN_SOLO = 0.15; // lines of a rescued column alone on their baseline; a table's cell never is
const COL_MIN_MEASURE = 0.5; // a rescued column's median line against the page's widest measure

/** @typedef {{str: string, x: number, y: number, w: number, h: number}} Item one run of a page's text */
/** @typedef {Item & {alias?: string}} Run an item with its font's name in the document */
/** @typedef {{items: Run[], height: number}} Page a page as `pageItems` reads it */
/** @typedef {{x0: number, x1: number}} Segment one block of type along a line */
/** @typedef {{y: number, segs: Segment[]}} Line */
/** @typedef {{lo: number, at: number[]}} EdgeGroup the line starts that share one ragged edge */

/**
 * The page's printed lines, each as the blocks of type that touch along it.
 * pdf.js emits a run per style change, so one printed line arrives as several
 * items sharing a baseline; joining runs that touch and cutting at a hole
 * wider than a stretched word space recovers where a line starts and how far
 * it reaches. Runs are ordered by x before they are joined, so a left-hand run
 * is never swallowed by a segment that began to its right.
 * @param {Item[]} body
 * @returns {Line[]}
 */
function textLines(body) {
  /** @type {{y: number, items: Item[]}[]} */
  const rows = [];
  for (const it of body.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && it.y - row.y <= LINE_TOL) row.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  }
  return rows.map(({ y, items }) => {
    /** @type {Segment[]} */
    const segs = [];
    for (const it of items.sort((a, b) => a.x - b.x)) {
      const seg = segs.at(-1);
      if (seg && it.x - seg.x1 <= LINE_GAP) seg.x1 = Math.max(seg.x1, it.x + it.w);
      else segs.push({ x0: it.x, x1: it.x + it.w });
    }
    return { y, segs };
  });
}

/**
 * Whether two edges are near enough to be one column.
 * @param {number} a
 * @param {number} b
 */
const near = (a, b) => Math.abs(a - b) < COL_MIN_GAP;

/**
 * An edge rounded to its histogram bin.
 * @param {number} x
 */
const binOf = (x) => Math.round(x / BIN) * BIN;

/** @type {(a: number, b: number) => number} */
const ascending = (a, b) => a - b;

/**
 * The column edges the histogram of run starts names, an indent folded into its column.
 * @param {Item[]} body
 * @returns {number[]}
 */
function histogramColumns(body) {
  /** @type {Map<number, number>} */
  const bins = new Map();
  for (const it of body) bins.set(binOf(it.x), (bins.get(binOf(it.x)) ?? 0) + 1);
  /** @type {number[]} */
  const cols = [];
  for (const [x] of [...bins].filter(([, n]) => n > body.length * COL_BIN_SHARE).sort(([a], [b]) => a - b)) {
    const last = cols.at(-1);
    if (last === undefined || x - last >= COL_MIN_GAP) cols.push(x);
  }
  return cols;
}

/**
 * Line starts, grouped so one ragged edge is counted once.
 * @param {Segment[]} segs
 * @returns {EdgeGroup[]}
 */
function edgeGroups(segs) {
  /** @type {EdgeGroup[]} */
  const groups = [];
  for (const x of segs.map((s) => s.x0).sort(ascending)) {
    const group = groups.at(-1);
    if (group && x - group.lo <= EDGE_TOL) group.at.push(x);
    else groups.push({ lo: x, at: [x] });
  }
  return groups;
}

/**
 * Whether a segment starts at a group's edge.
 * @param {Segment} seg
 * @param {EdgeGroup} group
 */
const startsAt = (seg, { lo, at }) => seg.x0 >= lo - HALF && seg.x0 <= (at.at(-1) ?? lo) + HALF;

/**
 * The median width of the segments that start at a group's edge.
 * @param {Segment[]} segs
 * @param {EdgeGroup} group
 */
function measureOf(segs, group) {
  const widths = segs.filter((s) => startsAt(s, group)).map((s) => s.x1 - s.x0).sort(ascending);
  return widths[Math.floor(widths.length * HALF)] ?? 0;
}

/**
 * Where most of a group's lines start, the leftmost on a tie; a hanging indent
 * or a tab-centred numeral would carry it inboard.
 * @param {EdgeGroup} group
 */
function edgeOf({ lo, at }) {
  /** @type {Map<number, number>} */
  const starts = new Map();
  for (const x of at) starts.set(x, (starts.get(x) ?? 0) + 1);
  return [...starts].reduce((best, next) => (next[1] > best[1] ? next : best), [lo, 0])[0];
}

/**
 * Column left edges from a histogram of body-item x origins, with columns the
 * histogram starves recovered from the page's lines.
 *
 * The histogram counts line starts against every run, so its bar rises with
 * the page's typographic fragmentation: a column of stat blocks or small caps
 * starves the quieter column beside it. The rescue re-asks the question of the
 * page's lines and admits an edge only where the page's extents agree: nothing
 * reaches across either gutter that bounds it, its lines stand alone on their
 * baselines often enough (a table's cells never do), and its measure matches
 * the widest the page already sets. A page whose histogram found no column is
 * left alone, and the rescue only adds: a column the histogram named is never
 * moved or dropped.
 * @param {Item[]} items
 * @returns {number[]}
 */
export function detectColumns(items) {
  const body = items.filter((it) => it.h < HEADING_MIN_H);
  const cols = histogramColumns(body);
  if (cols.length === 0) return [0];

  const lines = textLines(body);
  const segs = lines.flatMap((l) => l.segs);
  const groups = edgeGroups(segs);
  const crossing = lines.length * COL_MAX_CROSS;
  /** @type {(x: number) => boolean} */
  const clear = (x) => segs.filter((s) => s.x0 < x - EDGE_TOL && s.x1 > x + EDGE_TOL).length <= crossing;
  // What this page calls a column: the widest measure set at an edge already
  // detected. A rescued column is held to it.
  const measure = Math.max(0, ...groups.filter((group) => cols.some((c) => near(c, group.lo))).map((group) => measureOf(segs, group)));

  const floor = Math.max(COL_MIN_LINES, lines.length * COL_MIN_SHARE);
  const held = [...cols];
  for (const group of groups) {
    const edge = edgeOf(group);
    const own = lines.filter((l) => l.segs.some((s) => startsAt(s, group)));
    const stands = group.at.length >= floor
      && held.every((c) => !near(c, binOf(edge)))
      && own.filter((l) => l.segs.length === 1).length >= own.length * COL_MIN_SOLO
      && measureOf(segs, group) >= measure * COL_MIN_MEASURE
      && clear(edge);
    if (stands) held.push(binOf(edge));
  }
  // The gutter on a candidate's right is tested once every candidate is known,
  // so the boundary between two rescued columns is examined.
  const all = [...held].sort(ascending);
  return all.filter((x) => {
    const next = all.find((c) => c > x);
    return cols.includes(x) || next === undefined || clear(next);
  });
}

/** @type {(items: Item[]) => string} */
const joinProse = (items) =>
  items
    .toSorted((a, b) => a.y - b.y || a.x - b.x)
    .map((it) => it.str)
    .join("")
    .replaceAll(/\s+/g, " ")
    .trim();

/**
 * Reconstruct display-heading lines from large items (headings span items).
 * @param {Item[]} items
 * @param {number[]} cols
 * @returns {{text: string, y: number, col: number}[]}
 */
function displayHeadings(items, cols) {
  const big = items.filter((it) => it.h >= HEADING_MIN_H).map((it) => ({ ...it, col: colOf(it.x, cols) }));
  const lines = {};
  for (const it of big) (lines[`${it.col}:${Math.round(it.y / 3)}`] ||= []).push(it);
  return Object.values(lines)
    .map((arr) => arr.sort((a, b) => a.x - b.x))
    .map((arr) => ({ text: arr.map((a) => a.str).join("").replaceAll(/\s+/g, " ").trim(), y: arr[0].y, col: arr[0].col }))
    .filter((h) => h.text.length > 2);
}

/**
 * Every extraction anchor detected on a page: display headings plus run-in
 * candidates (line-initial `Name:` body items). Returned in column/reading
 * order with the mode each anchor needs.
 * @param {Page} page
 */
export function listHeadings({ items }) {
  const cols = detectColumns(items);
  const displays = displayHeadings(items, cols).map((h) => ({ text: h.text, mode: "display", col: h.col, y: h.y }));
  const runins = items
    .filter(
      (it) =>
        it.h < HEADING_MIN_H
        && /^[A-Z][^:]{1,38}:\s*$/.test(it.str.trim())
        && cols.some((c) => Math.abs(it.x - c) < 15),
    )
    .map((it) => ({ text: it.str.trim(), mode: "runin", col: colOf(it.x, cols), y: it.y }));
  return [...displays, ...runins].sort((a, b) => a.col - b.col || a.y - b.y);
}

/**
 * Display-heading mode: anchor on a large heading, collect same-column body
 * text until the next large heading in that column (or page end).
 * @param {Page} page
 * @param {string} heading
 */
export function extractDisplay({ items, height }, heading) {
  const cols = detectColumns(items);
  const heads = displayHeadings(items, cols);
  const anchor = heads.find((h) => h.text.toLowerCase().startsWith(heading.toLowerCase()));
  if (!anchor) return null;
  // A parent heading directly over a variant may own almost no prose, so keep
  // extending past sub-headings until enough text accumulates.
  const later = heads
    .filter((h) => h.col === anchor.col && h.y > anchor.y + 2)
    .sort((a, b) => a.y - b.y);
  const bounds = [...later.map((h) => h.y), height];
  let prose = "";
  let from = anchor.y;
  for (const yMax of bounds) {
    const body = items.filter(
      (it) => it.h < HEADING_MIN_H && colOf(it.x, cols) === anchor.col && it.y > from && it.y < yMax,
    );
    prose = `${prose} ${joinProse(body)}`.trim();
    if (prose.length >= 60) break;
    from = yMax;
  }
  return prose.length > 20 ? prose : null;
}

/**
 * Run-in mode: the entry heading is body-size bold. Find it by text, learn the
 * bold font's alias from the match (pdf.js aliases are per-document), then
 * collect until the next line-initial item with that alias (the next entry).
 * @param {Page} page
 * @param {string} heading
 */
export function extractRunin({ items, height }, heading) {
  const cols = detectColumns(items);
  const anchor = items.find((it) => it.str.trim().startsWith(heading));
  if (!anchor) return null;
  const col = colOf(anchor.x, cols);
  const stop = items
    .filter(
      (it) =>
        it !== anchor
        && it.alias === anchor.alias
        && colOf(it.x, cols) === col
        && it.y > anchor.y + 2
        && Math.abs(it.x - cols[col]) < 15,
    )
    .sort((a, b) => a.y - b.y)[0];
  const yMax = stop ? stop.y : height;
  const body = items.filter((it) => {
    if (it === anchor || colOf(it.x, cols) !== col) return false;
    const sameLineAfter = Math.abs(it.y - anchor.y) <= 2 && it.x > anchor.x;
    return sameLineAfter || (it.y > anchor.y + 2 && it.y < yMax);
  });
  const prose = joinProse(body);
  return prose.length > 20 ? prose : null;
}

/**
 * Spoils subsection: a bold run-in header followed by component bullets of
 * the form `name (weight, cost, effects)` (MM p. 169). Calibrates its font
 * alias like `extractRunin`. Returns [{name, weight6, cost, effects}].
 * @param {Page} page
 */
export function extractSpoils({ items, height }) {
  const cols = detectColumns(items);
  const anchor = items.find((it) => it.h < HEADING_MIN_H && it.str.trim() === "Spoils");
  if (!anchor) return [];
  const col = colOf(anchor.x, cols);
  const stop = items
    .filter(
      (it) =>
        it !== anchor
        && it.y > anchor.y + 2
        && colOf(it.x, cols) === col
        && (it.h >= HEADING_MIN_H || (it.alias === anchor.alias && Math.abs(it.x - cols[col]) < 15)),
    )
    .sort((a, b) => a.y - b.y)[0];
  const yMax = stop ? stop.y : height;
  const text = joinProse(items.filter((it) => colOf(it.x, cols) === col && it.y > anchor.y && it.y < yMax));
  const spoils = [];
  for (const m of text.matchAll(SPOIL_RE)) {
    const stone = m[2] ? parseInt(m[2], 10) : 0; // whole-stone part is optional
    spoils.push({
      name: m[1].trim(),
      weight6: stone * 6 + (m[3] ? parseInt(m[3], 10) : 0),
      cost: parseInt(m[4].replaceAll(",", ""), 10),
      effects: (m[5] ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    });
  }
  return spoils;
}

const LABEL_RE = /^[A-Z][A-Za-z ()'/]{0,28}:$/;
const VALUE_CAP = 140; // stat values are short; prose after the table must not bleed in

/**
 * Bold-label/value pairs from a page's items (stream order): MM stat tables
 * are bold-label/regular-value pairs, and the values keep their PUA glyphs
 * (damage-type icons live in values).
 */
export function extractStatPairs({ items }) {
  const pairs = [];
  let cur = null;
  for (const it of items) {
    if (it.h >= HEADING_MIN_H) continue; // display headings are never stat rows
    const raw = it.str; // PUA glyphs preserved: damage-type icons live in values
    const text = raw.trim();
    if (!text) continue;
    if (LABEL_RE.test(text)) {
      if (cur) pairs.push(cur);
      cur = { label: text.slice(0, -1), value: "" };
    } else if (cur && cur.value.length < VALUE_CAP) {
      cur.value += raw;
    }
  }
  if (cur) pairs.push(cur);
  return pairs.map((p) => ({ label: p.label, value: p.value.replaceAll(/\s+/g, " ").trim() }));
}
