// @ts-check
/**
 * A page of the inserts as Foundry draws it: real tables, each with its lines,
 * its merged cells and its place on the printed page, from the lines the import
 * read. The template (`templates/judge-screen/pages.hbs`) only writes it out.
 */
import { blocksOn, byCell, isPicture, PAGE_SIZE, spotKey, TITLE_ROW } from "./blocks.mjs";

/** @typedef {import("./blocks.mjs").Block} Block */
/** @typedef {{key: string, text: string, rows: number, cols: number, look: string, isHead: boolean, isHeld: boolean, isChanged: boolean}} CellView */
/** @typedef {{key: string, cells: CellView[], isBand: boolean, isAgain: boolean, isFirst: boolean, isHeld: boolean}} RowView */
/** @typedef {{id: string, title: string, note: string, titleKey: string, label: string, place: string, head: RowView[], body: RowView[], widths: number[], art: string | null, isPicture: boolean, look: string, pops: boolean, titleTip: string, headTip: string, lineTip: string, isChanged: boolean}} BlockView */
/** @typedef {{title: string, lines: import("./press.mjs").Lines}} BlockLines */

/** Where a page's tables start and stop, in points: its printed banner is the panel's own strip here. */
const TOP = 48;
const FOOT = 604;

/** A merged label in a column narrower than this, in points, and longer than a letter or two runs up the page. */
const NARROW = 40;

/** How a column stands, by its letter in the map. */
const LOOKS = Object.freeze(/** @type {Record<string, string>} */ ({ c: "is-center", r: "is-num" }));

/**
 * @param {number} part
 * @param {number} whole
 * @returns {string} a share of the page, for a style
 */
const share = (part, whole) => `${((100 * part) / whole).toFixed(2)}%`;

/**
 * Where a block stands on the printed page: its left, top, width and height as shares, and its width in points.
 * @param {Block} block
 * @returns {string}
 */
function placeOf({ box: [left = 0, top = 0, width = 0], ys }) {
  const height = Number(ys.at(-1)) - top;
  const tall = FOOT - TOP;
  return [share(left, PAGE_SIZE.width), share(top - TOP, tall), share(width, PAGE_SIZE.width), share(height, tall), width].join(" ");
}

/**
 * The cells of a line that are drawn: one covered by a merged cell is not, and a note is one cell across.
 * @param {Block} block
 * @param {import("./press.mjs").Lines} lines
 * @param {number} row
 * @param {{held: ReadonlySet<string>, changed: ReadonlySet<string>}} marks
 * @returns {RowView}
 */
function rowOf(block, lines, row, { held, changed }) {
  const { spans = [], align = "", head, again = [] } = block;
  const wide = block.xs.length - 1;
  const cells = lines[row] ?? [];
  const isNote = cells.length === 1 && wide > 1;
  /**
   * @param {number} col
   * @returns {CellView[]}
   */
  const cellAt = (col) => {
    const span = spans.find(([from = 0, first = 0, tall = 1, across = 1]) => row >= from && row < from + tall && col >= first && col < first + across);
    if (span && (span[0] !== row || span[1] !== col)) return [];
    const [, , rows = 1, cols = 1] = span ?? [];
    const key = spotKey({ block, row, col });
    const across = isNote ? wide : cols;
    const text = cells[col]?.text ?? "";
    const isUp = rows > 1 && row >= head && text.length > 2 && Number(block.xs[col + cols]) - Number(block.xs[col]) < NARROW;
    return [{
      key, rows, cols: across, isHead: row < head,
      text,
      look: [across === wide && wide > 1 ? "is-note" : LOOKS[align[col] ?? ""] ?? "", rows > 1 && row >= head ? "is-group" : "", isUp ? "is-up" : ""].filter(Boolean).join(" "),
      isHeld: held.has(key),
      isChanged: changed.has(key.replaceAll(".", "-")),
    }];
  };
  const drawn = (isNote ? [0] : Array.from({ length: wide }, (_, col) => col)).flatMap(cellAt);
  return { key: spotKey({ block, row, col: 0 }), cells: drawn, isBand: drawn.length === 1 && wide > 1, isAgain: again.includes(row), isFirst: row > head && spans.some(([from, , tall = 1]) => from === row && tall > 1), isHeld: !byCell(block) && held.has(spotKey({ block, row, col: 0 })) };
}

/**
 * One table as it is drawn.
 * @param {Block} block
 * @param {{read: (block: Block) => BlockLines, artOf: (block: Block) => string, label: (block: Block) => string, tip: (block: Block, isHeading: boolean, isTitle?: boolean) => string, held: ReadonlySet<string>, changed: ReadonlySet<string>}} from what it is drawn from
 * @returns {BlockView}
 */
export function blockView(block, { read, artOf, label, tip, held, changed }) {
  const { title: printed, lines } = read(block);
  const [title = "", ...rest] = block.tiles ? printed.split("\n") : [printed.replaceAll("\n", " ")];
  const rows = block.art ? [] : lines.map((_, row) => rowOf(block, lines, row, { held, changed }));
  const wide = Number(block.xs.at(-1)) - Number(block.xs[0]);
  return {
    id: block.id,
    title,
    note: rest.join(" "),
    titleKey: spotKey({ block, row: TITLE_ROW, col: 0 }),
    label: label(block),
    place: placeOf(block),
    head: rows.slice(0, block.head),
    body: rows.slice(block.head),
    widths: block.xs.slice(1).map((edge, i) => Math.round((1000 * (edge - Number(block.xs[i]))) / wide) / 10),
    art: block.art ? artOf(block) : null,
    isPicture: isPicture(block),
    look: [byCell(block) ? "is-by-cell" : "is-by-line", block.tiles ? "is-tiles" : "", block.head === 0 && block.xs.length === 2 ? "is-prose" : ""].filter(Boolean).join(" "),
    // A lone printed line has nothing to magnify.
    pops: block.art === true || block.ys.length > 2,
    titleTip: tip(block, true, true),
    headTip: tip(block, true),
    lineTip: tip(block, false),
    isChanged: changed.has(block.id),
  };
}

/**
 * The tables of a page, in reading order.
 * @param {number} page
 * @param {Parameters<typeof blockView>[1]} from
 * @returns {BlockView[]}
 */
export const pageView = (page, from) => blocksOn(page).map((block) => blockView(block, from));

/**
 * Give the drawn blocks and columns the places their data states, for the stylesheet to read.
 * @param {ParentNode} root
 */
export function standBlocks(root) {
  const names = ["left", "top", "width", "height", "points"];
  for (const block of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-place]"))) {
    const place = block.dataset["place"]?.split(" ") ?? [];
    for (const [i, name] of names.entries()) block.style.setProperty(`--${name}`, place[i] ?? "");
  }
  for (const col of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("col[data-share]"))) col.style.setProperty("--share", `${col.dataset["share"]}%`);
}
