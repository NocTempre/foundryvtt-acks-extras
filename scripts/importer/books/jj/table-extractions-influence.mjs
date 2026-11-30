/**
 * The Judges Journal's table extraction map for the words each influence result is
 * printed with (JJ 85-87), read by the influence roller's chat card
 * (`scripts/influence/printed.mjs`). Geometry and anchors only: the words are
 * read from the Judge's own copy at import. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */

/**
 * One tone page's reaction table read for its result column: the cell each
 * roll band's row prints under the initial-reactions head, which wraps onto a
 * second line and opens on a small capital. `labelMaxX` splits the roll column
 * from the result column, and `w` stops short of the attempt column.
 */
const resultColumn = ({ printedPage, locate, column, labelMaxX, x }) => ({
  shape: "gridRows",
  printedPage,
  locate,
  column,
  labelMaxX,
  smallCaps: 3,
  wrapRows: { centered: true, tol: 12 },
  cellColumns: [{ key: "text", x, w: 92, row: true, pattern: "raw" }],
  rows: [
    { key: "result1", labelRe: "^2" },
    { key: "result2", labelRe: "^3" },
    { key: "result3", labelRe: "^6" },
    { key: "result4", labelRe: "^9" },
    { key: "result5", labelRe: "^12" },
  ],
});

/**
 * The Judges Journal's contribution for `influence`, `{docId: {tables}}`. Each
 * reaction table stores `{result1..result5: {text}}`, the result column's cell
 * of the Nth band from the hostile end, the rungs `INFLUENCE_RESULTS` names.
 * `intimidationNotes` stores `{intimidated, overawed}`, the page's sentence for
 * each of the two results only that page prints.
 */
export const influenceExtractions = {
  influence: {
    tables: {
      diplomacyResultText: resultColumn({
        printedPage: 85,
        locate: "Reaction to Diplomacy",
        column: { xMin: 330, xMax: 590, yMin: 80, yMax: 225 },
        labelMaxX: 370,
        x: 375,
      }),
      intimidationResultText: resultColumn({
        printedPage: 86,
        locate: "Reaction to Intimidation",
        column: { xMin: 300, xMax: 590, yMin: 368, yMax: 515 },
        labelMaxX: 345,
        x: 349,
      }),
      seductionResultText: resultColumn({
        printedPage: 87,
        locate: "Reaction to Seduction",
        column: { xMin: 330, xMax: 590, yMin: 308, yMax: 455 },
        labelMaxX: 370,
        x: 375,
      }),
      intimidationNotes: {
        shape: "proseValues",
        printedPage: 86,
        locate: "Intimidating Tone",
        column: { xMin: 20, xMax: 300 },
        values: [
          { key: "intimidated", find: "intimidated creatures", take: "passage", sentences: 1 },
          { key: "overawed", find: "overawed creatures", take: "passage", sentences: 1 },
        ],
      },
    },
  },
};
