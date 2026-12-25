// @ts-check
/**
 * A page as the drawer reads it: its printed lines and its diagrams, both the
 * Judge's own import.
 */
import { BOOK_ART_DOC, treasureArt } from "../lib/book-art.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { pageOf } from "./blocks.mjs";

/** @typedef {import("./figures.mjs").Cell} Cell */

/** The rules document that holds the lines, a table to a page. */
export const LINES_DOC = "judgeScreen";

/** Load the pictures the books' import cut, before a read of one. */
export const loadArt = () => ensure(BOOK_ART_DOC);

/**
 * Load the lines of these pages, before a read of one.
 * @param {number[]} pages
 */
export const loadLines = (pages) => ensure(LINES_DOC, pages.map((page) => `p${page}`));

/**
 * @param {string} kind
 * @returns {string} an imported picture's path, "" where the import has none
 */
export const artOf = (kind) => treasureArt({ side: "texture", kind })?.src ?? "";

/**
 * @param {unknown} table
 * @returns {Record<string, unknown>[]}
 */
function rowsOf(table) {
  const rows = isRecord(table) ? table["rows"] : null;
  return Array.isArray(rows) ? rows.filter(isRecord) : [];
}

/**
 * The title and the lines of a block whose page is loaded; blank where the page is not imported.
 * @param {import("./blocks.mjs").Block} block
 * @returns {import("./page-view.mjs").BlockLines}
 */
export function readBlock(block) {
  const held = new Map(rowsOf(optTable(LINES_DOC, `p${pageOf(block)}`)).map((row) => [row["key"], row["cells"]]));
  /**
   * @param {string} line
   * @returns {Cell[]}
   */
  const cellsOf = (line) => {
    const cells = held.get(`${block.id}.${line}`);
    return Array.isArray(cells) ? /** @type {Cell[]} */ (cells) : [];
  };
  return { title: cellsOf("title")[0]?.text ?? "", lines: held.size === 0 ? [] : Array.from({ length: block.ys.length - 1 }, (_, row) => cellsOf(String(row))) };
}

/**
 * The printed lines of a block, loaded first.
 * @param {import("./blocks.mjs").Block} block
 * @returns {Promise<import("./press.mjs").Lines>}
 */
export async function linesOf(block) {
  await loadLines([pageOf(block)]);
  return readBlock(block).lines;
}
