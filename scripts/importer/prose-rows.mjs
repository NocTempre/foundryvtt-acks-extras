// @ts-check
/**
 * Stated rows: paragraphs read by position. A row names the `boxes` its
 * paragraph is printed in, the `hash` of the text they hold, and where in that
 * text each value stands (`reads`). It ships places and kinds, never a figure
 * or a word: those come from the reader's page.
 *
 * A row's text is the runs of its boxes in order, each box top to bottom and
 * left to right, joined by single spaces. A text that does not hash to the
 * row's is another printing: the row is left out whole and noted
 * (`noteBlank`), since no place in it can be trusted.
 *
 * `reads` is a tree of the value it makes. A place is `{as, at, to}`,
 * half-open characters of the text read as a kind of
 * `lib/placed-values.mjs`. A list holds nodes, a record holds nodes by field, and `{pairs: [[place,
 * node], ...]}` is a record whose field names are themselves read off the page.
 * `set` is merged in as written.
 */
import { textHash } from "./text-spans.mjs";
import { valueOf, WORDS } from "../lib/placed-values.mjs";
import { noteBlank } from "./blank-reads.mjs";
import { printKey } from "./printed-name.mjs";

/** @typedef {Pick<import("./extract.mjs").Item, "str"|"x"|"y">} Run */
/** @typedef {{page?: number, xMin: number, xMax: number, yMin: number, yMax: number}} Box `page` counts from the located page */
/** @typedef {import("../lib/placed-values.mjs").Tree} Node */
/** @typedef {import("../lib/placed-values.mjs").Slug} Slug */
/** @typedef {{key?: string, boxes: Box[], hash: string, reads: Node, set?: object}} StatedRow */
/** @param {string} text */
const collapsed = (text) => text.replaceAll(/\s+/gu, " ").trim();

/**
 * The text a row's boxes hold.
 * @param {Run[][]} span the pages the extraction is handed, the located page first
 * @param {Box[]} boxes
 */
export const boxesText = (span, boxes) =>
  collapsed(boxes.flatMap(({ page = 0, xMin, xMax, yMin, yMax }) =>
    (span[page] ?? []).filter((run) => run.x >= xMin && run.x < xMax && run.y >= yMin && run.y < yMax).sort((a, b) => a.y - b.y || a.x - b.x),
  ).map((run) => run.str).join(" "));

/**
 * One stated row, each field of `reads` that does not read left out; null for
 * a page of another printing.
 * @param {Run[][]} span
 * @param {StatedRow} row
 * @param {Slug} slug
 * @param {string} where what a note names
 * @returns {Record<string, unknown>|null}
 */
export function readStatedRow(span, row, slug, where) {
  const text = boxesText(span, row.boxes);
  if (textHash(text) !== row.hash) {
    noteBlank(where, "a paragraph is not the printing its places were stated for; the row is left out.");
    return null;
  }
  const fields = Object.entries(row.reads).map(([field, node]) => /** @type {const} */ ([field, valueOf(/** @type {Node} */ (node), text, slug)]));
  for (const [field, value] of fields) if (value === undefined) noteBlank(where, `${field} did not read.`);
  return { ...Object.fromEntries(fields.filter(([, value]) => value !== undefined)), ...row.set };
}

/**
 * Every row of a `statedRows` extraction by its key, or by its label's slug
 * where it states none.
 * @param {Run[][]} span
 * @param {{rows: StatedRow[], set?: object, locate?: string}} extraction `set` is merged into every row
 * @param {Slug} slug
 */
export function readStatedRows(span, { rows, set, locate = "" }, slug) {
  /** @type {Record<string, Record<string, unknown>>} */
  const out = {};
  for (const [i, stated] of rows.entries()) {
    const row = readStatedRow(span, stated, slug, `${locate} ${i + 1}`);
    if (row) out[stated.key ?? slug(String(row["label"]))] = { ...row, ...set };
  }
  return out;
}

/**
 * The two takes `takeProse` leaves to this file: `text`, the window with its
 * spacing collapsed, and `ordinalWord`, the place its first ordinal names.
 * @param {string} window
 * @param {string} take
 * @returns {unknown}
 */
export function rowTake(window, take) {
  if (take === "text") return collapsed(window) || undefined;
  if (take !== "ordinalWord") return undefined;
  return collapsed(window).split(" ").map((word) => WORDS["ordinal"]?.get(printKey(word))).find(Boolean);
}
