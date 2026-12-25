// @ts-check
/**
 * The Vagaries of Peace article's contribution to the importer: what the seam
 * (`books/index.mjs`) collects, for the `vagaries` document. Geometry only:
 * every roll, name and sentence is read from the Judge's own copy at import,
 * and `transforms/peace-vagaries.mjs` lays them out. A file here never imports
 * another book's folder or `table-extractions.mjs`.
 */

/** The page that says whom an entry may touch. */
const TERMS_PAGE = 1;

/** The page the table is on; the entries' own paragraphs begin under it. */
const TABLE_PAGE = 2;

/** What stands between a roll and its words, in points. */
const GUTTER = 6;

/** The table's entries, down its left half and then its right. */
const HALF = 33;

/**
 * One half of the d100 table.
 * @param {{xMin: number, xMax: number, words: number, first: number}} at `first` is the place of its first entry
 */
const half = ({ xMin, xMax, words, first }) => ({
  shape: "gridRows",
  optional: true,
  locateBare: true,
  joinGap: 1,
  printedPage: TABLE_PAGE,
  locate: "Vagary of Peace",
  column: { xMin, xMax, yMin: 72, yMax: 448 },
  labelMaxX: words - GUTTER,
  rows: Array.from({ length: HALF }, (_, i) => ({ key: `entry${first + i}`, labelRe: "^\\d", labelPattern: "labelText", optional: true })),
  cellColumns: [{ key: "words", x: words, w: xMax - words, pattern: "raw", row: true }],
});

/** What the `vagaries` document takes from the article. */
export const tableExtractions = {
  vagaries: {
    pages: "VOP 1-9",
    tables: {
      peaceLeftGrid: half({ xMin: 36, xMax: 284, words: 81, first: 1 }),
      peaceRightGrid: half({ xMin: 285, xMax: 562, words: 325, first: HALF + 1 }),
      peaceTerms: { shape: "paragraphs", optional: true, locateBare: true, printedPage: TERMS_PAGE, locate: "Defined Terms", bodyH: 10 },
      peaceSaid: { shape: "paragraphs", optional: true, locateBare: true, printedPage: TABLE_PAGE, pageSpan: 8, locate: "Vagary of Peace", bodyH: 10, from: 450 },
    },
  },
};
