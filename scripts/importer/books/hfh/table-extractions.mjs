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

// Class levels print 1 to 14 down a grid's level column.
const LEVEL_ROWS_1_TO_14 = Array.from({ length: 14 }, (_, i) => ({ key: String(i + 1), labelRe: `^${i + 1}$` }));

// Six slot columns of a printed grid: `x` is the first column's run start and
// `step` the spacing. A blank or dashed cell reads null.
const slotColumns = (x, step) => ["s1", "s2", "s3", "s4", "s5", "s6"].map((key, i) => ({ key, x: x + i * step, row: true, pattern: "intDash" }));

/**
 * One rung's rounding phrase: from the paragraph's run-in `lead` to the first
 * "up" or "down" after the first word that opens on "round", as the page
 * spells it.
 */
const roundingOf = (lead) => `${lead}.*?(round\\w*\\b.*?\\b(?:up|down))\\b`;

/** The HFH's contribution for `acks.classBuilder`, `{docId: {pages, tables}}`. */
export const classBuilderExtractions = {
  "acks.classBuilder": {
    pages: "HFH 40, 47, 54, 199, 201, 203",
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
      // HFH 199: the words each Eldritch paragraph states its rounding in, and
      // the level a paragraph says its rounding begins after. A paragraph is
      // found by its run-in; the rung ordinal in a key is the value it serves.
      eldritchRounding: {
        shape: "proseValues",
        optional: true,
        printedPage: 199,
        locate: "ELDRITCH VALUE",
        column: { xMin: 40, xMax: 300 },
        values: [
          { key: "round1", findRe: roundingOf("eldritch 1:"), group: 1, take: "printed" },
          { key: "round2", findRe: roundingOf("eldritch 2:"), group: 1, take: "printed" },
          { key: "after2", findRe: "eldritch 2:.*?\\bafter (\\d+)\\w* level", group: 1, take: "int" },
          { key: "round3", findRe: roundingOf("eldritch 3:"), group: 1, take: "printed" },
        ],
      },
      // HFH 201: the Ceremonial Value's cost per value, the share of the level a
      // value runs at (a glyph left of the words, absent where none is meant) and
      // the words beside it, which name the class a value's progression is.
      ceremonialRaw: {
        shape: "gridRows",
        optional: true,
        printedPage: 201,
        locate: "CEREMONIAL VALUE",
        column: { xMin: 40, xMax: 300 },
        labelMaxX: 90,
        rowTol: 4,
        minCells: 2,
        cellColumns: [
          { key: "share", x: 124, w: 12, row: true, pattern: "raw" },
          { key: "grant", x: 138, w: 105, row: true, pattern: "raw" },
          { key: "cost", x: 245, w: 45, row: true, pattern: "int" },
        ],
        rows: VALUE_ROWS_4_TO_0,
      },
      // HFH 201: the words the value-1 paragraph states its rounding in.
      ceremonialRounding: {
        shape: "proseValues",
        optional: true,
        printedPage: 201,
        locate: "CEREMONIAL VALUE",
        column: { xMin: 40, xMax: 300 },
        values: [{ key: "round1", findRe: roundingOf("ceremonial 1:"), group: 1, take: "printed" }],
      },
      // HFH 40 and 54: the ceremony progression two of the Ceremonial Value's
      // rungs run on, one grid to a rung: class levels 1-14 by six slot columns.
      // A grid is keyed by the rung it serves, never by a class's name.
      ceremonialSlots4: {
        shape: "gridRows",
        optional: true,
        printedPage: 40,
        locate: "Ceremony Progression",
        column: { xMin: 205, xMax: 590 },
        labelMaxX: 235,
        rowTol: 4,
        minCells: 3,
        columnTol: 9,
        cellColumns: slotColumns(452, 20.5),
        rows: LEVEL_ROWS_1_TO_14,
      },
      ceremonialSlots2: {
        shape: "gridRows",
        optional: true,
        printedPage: 54,
        locate: "Spell Progression",
        column: { xMin: 200, xMax: 590 },
        labelMaxX: 235,
        rowTol: 4,
        minCells: 3,
        columnTol: 12,
        cellColumns: slotColumns(404, 29.1),
        rows: LEVEL_ROWS_1_TO_14,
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
        cellColumns: slotColumns(423, 24),
        rows: LEVEL_ROWS_1_TO_14,
      },
    },
  },
};
