// @ts-check
/**
 * `paragraphs`: the running text of a stretch of pages, a paragraph an entry in
 * print order. Only runs of the body's own size are read, with the raised
 * endings of ordinals beside them, so a table or a picture among the
 * paragraphs is passed over. A paragraph that runs onto the next page is two
 * entries here; whoever reads them knows how one of theirs opens. Text set in
 * columns is read by the boxes it stands in, one after the other.
 */

/** @typedef {Pick<import("./extract.mjs").Item, "str" | "x" | "y" | "w" | "h">} Run */
/** @typedef {{y: number, runs: Run[]}} Line */

/** The most of the body's height a raised letter stands at. */
const SMALL = 0.75;

/** How far above its line a raised ending may stand, in points. */
const RAISED = 6;
/** The least gap between two runs that is a space, in points. */
const GAP = 1;
/** How much further apart than its lines two paragraphs stand, as a share of the body's size. */
const BREAK = 1.8;

/**
 * The body lines of one page, top to bottom.
 * @param {Run[]} items
 * @param {{bodyH: number, from: number}} at
 * @returns {Line[]}
 */
function linesOf(items, { bodyH, from }) {
  const runs = items.filter(({ str, y }) => str.trim() !== "" && y >= from);
  /** @type {Line[]} */
  const lines = [];
  for (const run of runs.filter(({ h }) => Math.round(h - bodyH) === 0).toSorted((a, b) => a.y - b.y)) {
    const line = lines.at(-1);
    if (line && run.y - line.y < 2) line.runs.push(run);
    else lines.push({ y: run.y, runs: [run] });
  }
  for (const run of runs.filter(({ h }) => h < bodyH * SMALL)) lines.find(({ y }) => y >= run.y && y - run.y < RAISED)?.runs.push(run);
  return lines;
}

/**
 * A line's text, a space where the page leaves one between two runs.
 * @param {Line} line
 */
function wordsOf({ runs }) {
  let text = "";
  let end = Infinity;
  for (const { str, x, w } of runs.toSorted((one, other) => one.x - other.x)) {
    text += (x - end > GAP ? " " : "") + str;
    end = x + w;
  }
  return text;
}

/** @type {(text: string) => string} */
const closed = (text) => text.replaceAll(/\s+/gu, " ").replaceAll(/ (?=[:;,.!)])/gu, "").trim();

/** @typedef {{page: number, xMin: number, xMax: number, yMin: number, yMax: number}} Box a column's text, on the so-manieth page after the first */

/**
 * Every paragraph of the pages, `p1` first.
 * @param {Run[][]} span the located page and those after it
 * @param {{bodyH: number, from?: number, boxes?: readonly Box[]}} at `from` is where the text starts on the first page; `boxes` are its columns, in reading order
 * @returns {Record<string, string>}
 */
export function readParagraphs(span, { bodyH, from = 0, boxes }) {
  const stretches = boxes ? boxes.map(({ page, xMin, xMax, yMin, yMax }) => ({ items: (span[page] ?? []).filter(({ x, y }) => x >= xMin && x < xMax && y <= yMax), top: yMin })) : span.map((items, page) => ({ items, top: page === 0 ? from : 0 }));
  const paragraphs = stretches.flatMap(({ items, top }) => {
    /** @type {string[][]} */
    const found = [];
    let last = -Infinity;
    for (const line of linesOf(items, { bodyH, from: top })) {
      if (line.y - last > bodyH * BREAK) found.push([]);
      found.at(-1)?.push(wordsOf(line));
      last = line.y;
    }
    return found.map((lines) => closed(lines.join(" ")));
  });
  return Object.fromEntries(paragraphs.map((text, i) => [`p${i + 1}`, text]));
}
