// @ts-check
/**
 * One printed table as a finished table: a grid whose rows are claimed in the
 * page's own order, each label and cell read as it is printed, so its stored
 * form is derived from its columns (`tools/importer/derived-tables.mjs`, run after a grid changes). An extraction file
 * states where the table sits and names no word or figure of it.
 */

/** @typedef {{x: number, w: number, pattern?: string}} Cell where a column's runs start, how far they may start past it, and the pattern its cells are read by (`raw`) */

/**
 * @typedef {object} PlainGrid
 * @property {number} page the printed page
 * @property {string} locate words of the page's heading
 * @property {{xMin: number, xMax: number, yMin: number, yMax: number}} column where the table's body stands on the page
 * @property {number} label where the label column ends
 * @property {number} [labelMin] where the label column starts, when a column stands left of it
 * @property {string[]} [down] the columns whose cell is printed once over several rows (`down`)
 * @property {"cw" | "ccw"} [turn] the way a page printed sideways is turned
 * @property {number} rows how many rows the page prints
 * @property {Record<string, Cell>} cells
 * @property {Record<number, number>} [lines] by row number, the lines a wrapped label takes
 * @property {Record<string, unknown>} [wrap] how a cell's further lines join their row (`wrapRows`)
 * @property {number} [rowTol]
 * @property {number} [raised] how far an ordinal's ending is set above its line
 * @property {string} [labelAs] the pattern the label is read by (`labelText`)
 * @property {"rows" | "columns"} [rolled] a table rolled on its label's die band: one list, or one list per column
 * @property {boolean} [dice] a rolled list open at both ends, thrown with the one roll the page's prose names
 * @property {boolean | string[]} [figures] each column, or each one named, also keeps its plain figures as numbers, under `<key>Figure`
 * @property {string[]} [pieces] by row, what the row does in a spell built from it (`magic/spell-pieces.mjs`), with what it names after a colon; its label's numbers are kept beside it, as `numbers`
 * @property {string[]} [times] each column named also keeps whether a cell multiplies, under `<key>Times`
 */

/** Where a page's prose names what a table is thrown with. */
const ROLL_NAMED = { key: "dice", findRe: String.raw`\brolls?\s*(?=\d+d\d+)`, take: "dice" };

/**
 * What a row's piece sets on it.
 * @param {string} [piece]
 */
function pieceSet(piece = "") {
  const [name = "", kind = ""] = piece.split(":", 2);
  return { piece: name, kind };
}

/**
 * The extraction of one printed table.
 * @param {PlainGrid} grid
 */
export function plainGrid({ page, locate, column, label, labelMin, down = [], turn, rows, cells, lines = {}, wrap, rowTol, raised, labelAs, rolled, dice, figures, times = [], pieces }) {
  return {
    shape: "gridRows",
    locateBare: true,
    smallCaps: 2,
    loneCapitals: true,
    labelGap: 1,
    joinGap: 1,
    printedPage: page,
    locate,
    column,
    labelMaxX: label,
    ...(labelMin === undefined ? {} : { labelMinX: labelMin }),
    ...(turn ? { turn } : {}),
    ...(wrap ? { wrapRows: wrap } : {}),
    ...(rowTol ? { rowTol } : {}),
    ...(raised ? { raised } : {}),
    ...(rolled ? { emit: { bands: rolled, ...(dice ? { dice: ROLL_NAMED } : {}) } } : {}),
    rows: Array.from({ length: rows }, (_, i) => ({ key: `row${i + 1}`, labelRe: "\\S", labelPattern: labelAs ?? (rolled && !dice ? "rollBand" : "labelText"), ...(pieces ? { numbersKey: "numbers", set: pieceSet(pieces[i]) } : {}), ...(lines[i + 1] ? { labelLines: lines[i + 1] } : {}) })),
    cellColumns: Object.entries(cells).map(([key, { x, w, pattern = "raw" }]) => ({ key, x, w, pattern, row: true, ...(figures === true || (Array.isArray(figures) && figures.includes(key)) ? { figure: `${key}Figure` } : {}), ...(times.includes(key) ? { times: `${key}Times` } : {}), ...(down.includes(key) ? { down: true } : {}) })),
  };
}
