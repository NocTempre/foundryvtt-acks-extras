/**
 * By This Axe's table extractions for the `gnosis` document: the tables the gnostic
 * procedure rolls against. Raw reads of the grids and anchors only; every figure
 * is read from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `scripts/magic/ceremony-tables.mjs` reads the stored cells. A file here never
 * imports another book's folder or `table-extractions.mjs`.
 */

// The recto pages put their right column further in than the verso pages, so a
// prose read splits at its own x.
const RECTO = 320;
const VERSO = 300;

// The performance grid's ten cell windows (BTA 121): each runs to the next one's
// start, and a cell's sign and digits arrive as separate runs the window joins.
const GNOSIS_GRID_COLUMNS = [143, 188, 232, 277, 321, 366, 410, 455, 499, 543].map((x, i, xs) => ({
  key: `c${i + 1}`,
  x,
  w: (xs[i + 1] ?? 593) - x,
  pattern: "raw",
  row: true,
}));

/**
 * The Cyclopedia's contribution for `gnosis`, `{docId: {pages, tables}}`.
 */
export const gnosisExtractions = {
  // The tables BTA's gnostic procedure rolls against (BTA 120-123, 128): the
  // invocation performance grid, the pace table, the ceremony level to mishap
  // degree table, the mishap table and the gnostic implement costs. Raw reads
  // of the grids only; the derivation printed beside the performance grid is
  // not read. Rows are ordinals (`r1`...),
  // cells are `c1`... in print order, and every cell is kept as printed.
  // Optional: a supplement.
  gnosis: {
    pages: "BTA 120-124, 126, 128",
    tables: {
      // Invocation level (rows) by invoker level (columns): the header row
      // keeps the column scale so a reader can check which column is which.
      performanceGrid: {
        shape: "gridRows",
        book: "bta",
        optional: true,
        printedPage: 121,
        locate: "Invocation Performance",
        locateBare: true,
        column: { xMin: 40, xMax: 592, yMin: 78, yMax: 190 },
        labelMaxX: 130,
        rowTol: 4,
        joinGap: 0.5,
        cellColumns: GNOSIS_GRID_COLUMNS,
        rows: [
          { key: "columns", labelRe: "^invo\\s*cation\\s*level$" },
          ...[1, 2, 3, 4, 5].map((n) => ({ key: `r${n}`, labelRe: "^\\d+\\s*(?:st|nd|rd|th)$" })),
        ],
      },
      // The three paces: the pace itself, the time it takes, the throw
      // modifier, the automatic-failure band and the degree-of-mishap rule. The
      // rows carry no label of their own (the pace is a cell), so each claims
      // the next row whose label zone is empty.
      paceTable: {
        shape: "gridRows",
        book: "bta",
        optional: true,
        printedPage: 121,
        locate: "Invocation Pace",
        locateBare: true,
        column: { xMin: 40, xMax: 592, yMin: 690, yMax: 745 },
        labelMaxX: 100,
        rowTol: 4,
        joinGap: 0.5,
        cellColumns: [
          { key: "pace", x: 104, w: 58, pattern: "raw", row: true },
          { key: "time", x: 165, w: 110, pattern: "raw", row: true },
          { key: "throwModifier", x: 285, w: 60, pattern: "raw", row: true },
          { key: "automaticFailure", x: 380, w: 40, pattern: "raw", row: true },
          { key: "mishapDegree", x: 438, w: 150, pattern: "raw", row: true },
        ],
        rows: [1, 2, 3].map((n) => ({ key: `r${n}`, unlabelled: true })),
      },
      // Which degree of mishap each ceremony level (a band) calls for.
      ceremonyDegree: {
        shape: "gridRows",
        book: "bta",
        optional: true,
        printedPage: 121,
        locate: "Ceremony Level",
        locateBare: true,
        column: { xMin: 100, xMax: 310, yMin: 340, yMax: 390 },
        labelMaxX: 172,
        rowTol: 4,
        joinGap: 0.5,
        cellColumns: [{ key: "degree", x: 174, w: 120, pattern: "raw", row: true }],
        rows: [1, 2, 3].map((n) => ({ key: `r${n}`, labelRe: "^\\d", labelPattern: "rollBand" })),
      },
      // The d10 mishap table: a row per face, three degree columns of prose
      // wrapped over several lines. The face is read through `labelInt`.
      mishapTable: {
        shape: "gridRows",
        book: "bta",
        optional: true,
        printedPage: 128,
        locate: "Invocation Mishaps",
        locateBare: true,
        column: { xMin: 40, xMax: 592, yMin: 112, yMax: 712 },
        labelMaxX: 85,
        rowTol: 3,
        joinGap: 0.5,
        wrapRows: { centered: true, tol: 30 },
        cellColumns: [
          { key: "c1", x: 88, w: 156, pattern: "raw", row: true },
          { key: "c2", x: 247, w: 155, pattern: "raw", row: true },
          { key: "c3", x: 404, w: 180, pattern: "raw", row: true },
        ],
        rows: Array.from({ length: 10 }, (_, i) => ({ key: `r${i + 1}`, labelRe: "^\\d+$", labelPattern: "labelInt" })),
      },
      // The cost of a set of implements at each level, beside the paragraph
      // that names them.
      implementCosts: {
        shape: "gridRows",
        book: "bta",
        optional: true,
        printedPage: 120,
        locate: "cost per level of gnostic implements",
        locateBare: true,
        column: { xMin: 460, xMax: 592, yMin: 252, yMax: 335 },
        labelMaxX: 500,
        rowTol: 4,
        joinGap: 0.5,
        cellColumns: [{ key: "cost", x: 505, w: 70, pattern: "raw", row: true }],
        rows: Array.from({ length: 6 }, (_, i) => ({ key: `r${i + 1}`, labelRe: "^\\d+$", labelPattern: "labelInt" })),
      },
      // The figures the rules state in sentences, one table per printed page so
      // a figure cites the folio that prints it. Each is anchored on the words
      // leading into it; the figure itself is read from the Judge's copy.
      // What a botch costs the implements (BTA 121).
      botchProse: {
        shape: "proseValues",
        book: "bta",
        optional: true,
        printedPage: 121,
        locate: "reducing their effective",
        colSplit: RECTO,
        values: [{ key: "damageOnBotch", find: "reducing their effective level by", take: "int", span: 12 }],
      },
      // The corruption multiplier for an invocation that creates something from
      // nothing (BTA 122).
      corruptionProse: {
        shape: "proseValues",
        book: "bta",
        optional: true,
        printedPage: 122,
        locate: "invoker ever perform",
        colSplit: VERSO,
        values: [{ key: "creates", find: "suffers corruption equal to", take: "times", span: 30 }],
      },
      // The stigma a failed throw adds, the corruption multiplier for one dealing
      // with souls (its sentence opens at the foot of BTA 122, so the anchor is
      // its closing half) and the purification's rest and rite times, each kept
      // as the page's own words (BTA 123).
      purificationProse: {
        shape: "proseValues",
        book: "bta",
        optional: true,
        printedPage: 123,
        locate: "cleansing rites",
        colSplit: RECTO,
        values: [
          { key: "stigmaOnFailure", find: "an invoker gains", take: "wordInt", span: 12 },
          { key: "souls", find: "even more dangerous", take: "times", span: 40 },
          { key: "rest", findRe: "resting\\s*for\\s*(\\d+\\s*[a-z]+)", group: 1, take: "window" },
          { key: "rite", findRe: "spending\\s*(\\d+\\s*[a-z]+(?:\\s*\\([^)]*\\))?)", group: 1, take: "window" },
        ],
      },
      // What an extemporaneous invocation takes off the throw (BTA 122).
      extemporaneousProse: {
        shape: "proseValues",
        book: "bta",
        optional: true,
        printedPage: 122,
        locate: "must make an invocation throw",
        colSplit: VERSO,
        values: [{ key: "extemporaneous", find: "Apply an additional", take: "signedInt", span: 12 }],
      },
      // The value of the object a trinket is made of, by invocation level: one
      // used up and one that can be filled again (BTA 123).
      trinketCosts: {
        shape: "gridRows",
        book: "bta",
        optional: true,
        printedPage: 123,
        locate: "Making Trinkets",
        locateBare: true,
        column: { xMin: 340, xMax: 592, yMin: 610, yMax: 692 },
        labelMaxX: 400,
        rowTol: 4,
        joinGap: 0.5,
        cellColumns: [
          { key: "disposable", x: 405, w: 90, pattern: "raw", row: true },
          { key: "rechargeable", x: 500, w: 90, pattern: "raw", row: true },
        ],
        rows: Array.from({ length: 6 }, (_, i) => ({ key: `r${i + 1}`, labelRe: "^\\d+$", labelPattern: "labelInt" })),
      },
      // What storing an invocation takes off the throw, and what components other
      // than its own take off for each of its levels (BTA 124).
      trinketProse: {
        shape: "proseValues",
        book: "bta",
        optional: true,
        printedPage: 124,
        locate: "store the invocation in the trinket",
        colSplit: VERSO,
        values: [
          { key: "storing", find: "methodically, as desired. A special", take: "signedInt", span: 12 },
          { key: "substitute", find: "will impose a penalty of", take: "signedInt", span: 12 },
        ],
      },
      // A talisman's base cost and making time, by its bonus, for each type of
      // invocation it aids (BTA 126).
      talismanCosts: {
        shape: "gridRows",
        book: "bta",
        optional: true,
        printedPage: 126,
        locate: "Making Talismans",
        locateBare: true,
        column: { xMin: 60, xMax: 300, yMin: 190, yMax: 245 },
        labelMaxX: 100,
        rowTol: 4,
        joinGap: 0.5,
        cellColumns: [
          { key: "cost", x: 104, w: 94, pattern: "raw", row: true },
          { key: "time", x: 200, w: 95, pattern: "raw", row: true },
        ],
        rows: Array.from({ length: 4 }, (_, i) => ({ key: `r${i + 1}`, labelRe: "^\\+\\d+$", labelPattern: "labelText" })),
      },
    },
  },
};
