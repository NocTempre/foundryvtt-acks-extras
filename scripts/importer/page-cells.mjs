// @ts-check
/**
 * A whole page read by position: every cell of the blocks a page map states
 * (`judge-screen/blocks.mjs`), as the words whose middle stands in it. A page
 * map states edges only, so nothing here matches a word of the book. Pure.
 */
import { readCell } from "../judge-screen/figures.mjs";

/** @typedef {{str: string, x: number, y: number, w: number, h: number, up?: boolean}} Run one run of a page's text, `y` its baseline; `up` one printed up the page */
/** @typedef {{text: string, x: number, y: number, from: number, to: number}} Word a word by its middle, and where it starts and ends */
/** @typedef {{id: string, box: number[], xs: number[], ys: number[], spans?: number[][], joins?: number[][], opens?: number[][], broken?: boolean, mode?: string}} CellBlock */

/** How far above its baseline a word's middle stands, as a share of its type size. */
const MIDDLE = 0.35;
/** Two words closer than this on both axes, in points, are one word printed twice. */
const TWICE = 2;
/** Middles within this many points share a line. */
const LINE = 4;
/** The room between two words, in points. */
const SPACE = 4;
/** What a cell keeps clear at its two sides together, in points. */
const MARGIN = 6;

/**
 * The words of the page's runs, each placed by its share of its run's width; a word printed twice for weight is one.
 * @param {Run[]} items
 * @returns {Word[]}
 */
function wordsOf(items) {
  /** @type {Word[]} */
  const words = [];
  for (const { str, x, y, w, h, up } of items) {
    if (up) {
      // One word whatever it holds: its middle is halfway up, and it is as wide as its type is tall.
      if (str.trim()) words.push({ text: str.trim(), x: x - h * MIDDLE, y: y - w / 2, from: x - h, to: x });
      continue;
    }
    const wide = str.length > 0 ? w / str.length : 0;
    for (const hit of str.matchAll(/\S+/gu)) {
      const from = x + hit.index * wide;
      const to = from + hit[0].length * wide;
      const word = { text: hit[0], x: (from + to) / 2, y: y - h * MIDDLE, from, to };
      const twin = words.find((held) => held.text === word.text && Math.abs(held.x - word.x) < TWICE && Math.abs(held.y - word.y) < TWICE);
      if (!twin) words.push(word);
    }
  }
  return words;
}

/**
 * Words line by line, each line in reading order.
 * @param {Word[]} words
 * @returns {Word[][]}
 */
function linesOf(words) {
  /** @type {Word[][]} */
  const lines = [];
  for (const word of words.toSorted((a, b) => a.y - b.y)) {
    const line = lines.at(-1);
    if (line?.[0] && word.y - line[0].y < LINE) line.push(word);
    else lines.push([word]);
  }
  return lines.map((line) => line.toSorted((a, b) => a.x - b.x));
}

/**
 * Words as one text. A line stays a line where the page broke it by hand: the next word would have stood on it. The page map says where that is not so.
 * @param {Word[]} words
 * @param {number} wide the room between the cell's edges; endless where every printed line stays one
 * @param {(line: number) => boolean | null} [opens] does the map say that this printed line starts anew, or goes on? null where it says neither
 * @returns {string}
 */
function inOrder(words, wide, opens = () => null) {
  const lines = linesOf(words);
  return lines.map((line, i) => {
    // A mark set in another face than the word before it is a run of its own.
    const text = line.map((word) => word.text).join(" ").replaceAll(/ (?=[,;:)]|\.(?:\s|$))/gu, "");
    const [next] = lines[i + 1] ?? [];
    if (!next) return text;
    const used = (line.at(-1)?.to ?? 0) - (line[0]?.from ?? 0);
    return `${text}${opens(i + 1) ?? used + SPACE + next.to - next.from <= wide - MARGIN ? "\n" : " "}`;
  }).join("");
}

/**
 * One row for each line of each block, `{key: "<block>.<line>", cells}`, in the map's order, its printed title first
 * under `<block>.title`. A merged cell is read whole into its first place, and a line merged across every column is one cell.
 * @param {Run[]} items
 * @param {{spots: readonly CellBlock[]}} extraction
 * @returns {{key: string, cells: import("../judge-screen/figures.mjs").Cell[]}[]}
 */
export function extractPageCells(items, { spots }) {
  const words = wordsOf(items);
  /**
   * @param {number} left
   * @param {number} top
   * @param {number} right
   * @param {number} bottom
   * @returns {Word[]}
   */
  const inside = (left, top, right, bottom) => words.filter(({ x, y }) => x >= left && x < right && y >= top && y < bottom);
  return spots.flatMap(({ id, box, xs, ys, spans = [], joins = [], opens = [], broken = false, mode }) => {
    const how = { modifiers: mode === "mod", prices: mode === "price" };
    const [left = 0, right = 0] = [xs[0], xs.at(-1)];
    const title = inOrder(inside(Number(box[0]), Number(box[1]), Number(box[0]) + Number(box[2]), Number(ys[0])), Infinity);
    /** @type {(row: number, col: number) => (line: number) => boolean | null} */
    const stated = (row, col) => (line) => {
      const isHere = (/** @type {number[]} */ at) => at[0] === row && at[1] === col && at[2] === line;
      if (joins.some(isHere)) return false;
      return opens.some(isHere) ? true : null;
    };
    const rows = ys.slice(1).map((bottom, row) => {
      const key = `${id}.${row}`;
      const top = Number(ys[row]);
      const merged = spans.filter(([from = 0, , tall = 1]) => row >= from && row < from + tall);
      const line = inside(left, top, right, bottom);
      if (merged.some(([, , , wide = 1]) => wide >= xs.length - 1)) return { key, cells: [readCell(inOrder(line, right - left, stated(row, 0)), how)] };
      return { key, cells: xs.slice(1).map((edge, col) => {
        const [from = row, first = col, tall = 1, wide = 1] = merged.find(([, start = 0, , across = 1]) => col >= start && col < start + across) ?? [];
        if (from !== row || first !== col) return readCell("");
        const until = xs[col + wide] ?? edge;
        return readCell(inOrder(inside(Number(xs[col]), top, until, Number(ys[row + tall])), broken ? Infinity : until - Number(xs[col]), stated(row, col)), how);
      }) };
    });
    return title ? [{ key: `${id}.title`, cells: [readCell(title)] }, ...rows] : rows;
  });
}
