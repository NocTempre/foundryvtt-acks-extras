/**
 * The Player's Companion's table extractions for the `acks.classBuilder`
 * document: the racial ladders the JJ's own builder chapter does not print.
 * Anchors and geometry only; every figure is read from the Judge's own copy at
 * import (docs/importer/PIPELINE.md), and `importing/builder-values.mjs`
 * assembles the stored cells into the builder's races. A file here never
 * imports another book's folder or `table-extractions.mjs`.
 */

// Category value ladders print 4 down to 0, and row claims scan downward.
const VALUE_ROWS_4_TO_0 = ["4", "3", "2", "1", "0"].map((n) => ({ key: n, labelRe: `^${n}$` }));

/** The PC's contribution for `acks.classBuilder`, `{docId: {pages, tables}}`. */
export const classBuilderExtractions = {
  "acks.classBuilder": {
    pages: "PC 86-89",
    tables: {
      // PC 86-87: the gnome race's ladder, and the two experience increases
      // past the 8th level, one for the fighter progression and one for the
      // cleric or thief one.
      gnomeRaw: {
        shape: "gridRows",
        optional: true,
        printedPage: 86,
        locate: "GNOME VALUE",
        column: { xMin: 305, xMax: 590 },
        labelMaxX: 345,
        rowTol: 4,
        minCells: 2,
        cellColumns: [
          { key: "label", x: 350, w: 165, row: true, pattern: "raw" },
          { key: "cost", x: 515, w: 45, row: true, pattern: "int" },
        ],
        rows: VALUE_ROWS_4_TO_0,
      },
      gnomeRules: {
        shape: "proseValues",
        optional: true,
        printedPage: 87,
        locate: "Gnomes using the",
        // The right column opens another race, so the column is cut at the gutter.
        column: { xMin: 20, xMax: 300 },
        values: [
          { key: "post8Fighter", find: "each level after 8", take: "int", span: 40 },
          { key: "post8CrusaderThief", find: "each level after 8", take: "int", span: 40, occurrence: 2 },
        ],
      },
      // PC 88: the third people of the racial sections, keyed by its order
      // among the builder's races. Located by the sentence under its ladder.
      people3Raw: {
        shape: "gridRows",
        optional: true,
        printedPage: 88,
        locate: "the degree by which members",
        column: { xMin: 305, xMax: 590 },
        labelMaxX: 360,
        rowTol: 4,
        minCells: 2,
        cellColumns: [
          { key: "label", x: 385, w: 120, row: true, pattern: "raw" },
          { key: "cost", x: 510, w: 45, row: true, pattern: "int" },
        ],
        rows: VALUE_ROWS_4_TO_0,
      },
      // PC 89: how the third people's experience goes on past the 8th level,
      // the verb its one sentence states it with, as the page spells it.
      people3Rules: {
        shape: "proseValues",
        optional: true,
        printedPage: 89,
        locate: "always continues to",
        column: { xMin: 305, xMax: 590 },
        values: [{ key: "post8Mode", findRe: "always continues to (\\w+)", group: 1, take: "printed" }],
      },
    },
  },
};
