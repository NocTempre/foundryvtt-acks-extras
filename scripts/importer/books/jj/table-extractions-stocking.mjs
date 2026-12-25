// @ts-check
/**
 * The Judges Journal's table extraction map for the `stocking` document: what a
 * dungeon's rooms hold (JJ p. 236), the creatures fit for a unique room (JJ p.
 * 242), and treasure nothing guards (JJ p. 243). Geometry and anchors only: every
 * band, chance, name and letter is read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md), and `transforms/stocking.mjs` lays them out. A
 * file here never imports another book's folder or `table-extractions.mjs`.
 */

/**
 * A generic run of label claims: each spec takes the next row whose label zone holds text.
 * @param {{count: number}} run
 */
const lines = ({ count }) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "\\d", labelPattern: "labelText", optional: true }));

/** What every grid shares: small capitals and split runs joined, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1 };

/** A cell read as it is printed. */
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ { x, w }) => ({ key, x, w, pattern: "raw", row: true });

/** The Judges Journal's contribution for `stocking`, `{docId: {pages, tables}}`. */
export const stockingExtractions = {
  stocking: {
    pages: "JJ 236, 242-243",
    tables: {
      contentsGrid: {
        ...GRID,
        printedPage: 236,
        locate: "Dungeon Stocking",
        column: { xMin: 45, xMax: 285, yMin: 286, yMax: 332 },
        labelMaxX: 95,
        rows: lines({ count: 4 }),
        cellColumns: [cell("name", { x: 100, w: 70 }), cell("treasure", { x: 176, w: 100 })],
      },
      uniqueGrid: {
        ...GRID,
        printedPage: 242,
        locate: "Unique Monsters",
        column: { xMin: 60, xMax: 575, yMin: 102, yMax: 170 },
        labelMaxX: 100,
        rows: lines({ count: 6 }),
        cellColumns: [cell("names", { x: 112, w: 455 })],
      },
      looseGrid: {
        ...GRID,
        printedPage: 243,
        locate: "Unprotected Treasure",
        column: { xMin: 72, xMax: 310, yMin: 118, yMax: 186 },
        labelMaxX: 125,
        rows: lines({ count: 6 }),
        cellColumns: [{ x: 138 }, { x: 169 }, { x: 199 }, { x: 229 }, { x: 260 }, { x: 290 }].map(({ x }, i) => cell(`t${i + 1}`, { x, w: 16 })),
      },
      stockingProse: {
        shape: "proseValues",
        locateBare: true,
        printedPage: 243,
        locate: "ideal ratio",
        values: [{ key: "gpPerXp", findRe: "ideal ratio is (\\d+)\\s*gp", group: 1, take: "int" }],
      },
    },
  },
};
