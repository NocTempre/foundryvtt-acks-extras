/**
 * The Heroic Fantasy Handbook's table extractions for the `acks.classBuilder`
 * document: the magic values the JJ's own builder chapter does not print.
 * Anchors and geometry only; every figure is read from the Judge's own copy at
 * import (docs/importer/PIPELINE.md), and `importing/builder-values.mjs`
 * assembles the stored cells into the builder's magic types. A file here never
 * imports another book's folder or `table-extractions.mjs`.
 */

// Category value ladders print 4 down to 0, and row claims scan downward.
const VALUE_ROWS_4_TO_0 = ["4", "3", "2", "1", "0"].map((n) => ({ key: n, labelRe: `^${n}$` }));

/** The HFH's contribution for `acks.classBuilder`, `{docId: {pages, tables}}`. */
export const classBuilderExtractions = {
  "acks.classBuilder": {
    pages: "HFH 47, 199, 201, 203",
    tables: {
      // HFH 199: the Eldritch Value. `share` is the fraction of the class's
      // level the value runs the progression at, printed in glyphs left of the
      // words and absent where the whole progression or none is meant; `grant`
      // is the words beside it and `cost` the XP.
      eldritchRaw: {
        shape: "gridRows",
        optional: true,
        printedPage: 199,
        locate: "ELDRITCH VALUE",
        column: { xMin: 40, xMax: 300 },
        labelMaxX: 90,
        rowTol: 4,
        minCells: 2,
        cellColumns: [
          { key: "share", x: 104, w: 12, row: true, pattern: "raw" },
          { key: "grant", x: 116, w: 130, row: true, pattern: "raw" },
          { key: "cost", x: 245, w: 45, row: true, pattern: "int" },
        ],
        rows: VALUE_ROWS_4_TO_0,
      },
      // HFH 201: the Ceremonial Value's cost per value. Its progression column
      // names a class of the book at each value, so only the cost is read.
      ceremonialRaw: {
        shape: "gridRows",
        optional: true,
        printedPage: 201,
        locate: "CEREMONIAL VALUE",
        column: { xMin: 40, xMax: 300 },
        labelMaxX: 90,
        rowTol: 4,
        minCells: 2,
        cellColumns: [{ key: "cost", x: 245, w: 45, row: true, pattern: "int" }],
        rows: VALUE_ROWS_4_TO_0,
      },
      // HFH 203: the experience a halfling class sheds on each level after the
      // 8th, a figure the page's sentence states once. The sentence's verb is the
      // anchor, so the figure is read as a decrease.
      halflingRules: {
        shape: "proseValues",
        optional: true,
        printedPage: 203,
        locate: "Halflings decrease the amount",
        column: { xMin: 20, xMax: 300 },
        values: [{ key: "post8Decrease", find: "after 8th by", take: "int", span: 40 }],
      },
      // HFH 47: the spell progression the Eldritch Value's page says every
      // eldritch caster uses: the wizard class's grid, class levels 1-14 by
      // six slot columns. The level is the only run left of the cells once the
      // title and experience columns are cut off.
      eldritchSlots: {
        shape: "gridRows",
        optional: true,
        printedPage: 47,
        locate: "Wizard Spell Progression",
        column: { xMin: 205, xMax: 590 },
        labelMaxX: 235,
        rowTol: 4,
        minCells: 3,
        cellColumns: ["s1", "s2", "s3", "s4", "s5", "s6"].map((key, i) => ({ key, x: 423 + i * 24, row: true, pattern: "intDash" })),
        rows: Array.from({ length: 14 }, (_, i) => ({ key: String(i + 1), labelRe: `^${i + 1}$` })),
      },
    },
  },
};
