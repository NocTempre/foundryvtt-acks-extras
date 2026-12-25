// @ts-check
/**
 * The Judges Journal's table extraction map for the `npcs` document: a party of
 * adventurers and what each carries (JJ pp. 249, 259-260) and the entourage of a
 * ruler (JJ pp. 249-251). Geometry and anchors only: every die, band, count and
 * sum is read from the Judge's own copy at import (docs/importer/PIPELINE.md),
 * and `transforms/npcs.mjs` lays them out. A file here never imports another
 * book's folder or `table-extractions.mjs`.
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

/** What the section's sentences share. */
const PROSE = { shape: "proseValues", locateBare: true };

/** A sentence's figure, by the shape it is printed in. */
const int = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "int" });

/** A ruler's sample entourage: the seven tables share their columns and differ in where they stand. */
const sample = (/** @type {string} */ locate, /** @type {{yMin: number, yMax: number, count: number}} */ { yMin, yMax, count }) => ({
  ...GRID,
  printedPage: 251,
  locate,
  column: { xMin: 80, xMax: 570, yMin, yMax },
  labelMaxX: 150,
  rows: lines({ count }),
  cellColumns: [cell("salary", { x: 180, w: 80 }), cell("divine", { x: 290, w: 40 }), cell("others", { x: 445, w: 40 })],
});

/** One half of the table of what each level carries, which the page sets in two columns. */
const carried = (/** @type {{xMin: number, xMax: number, labelMaxX: number, x: number}} */ { xMin, xMax, labelMaxX, x }) => ({
  ...GRID,
  printedPage: 260,
  locate: "NPC Treasure",
  column: { xMin, xMax, yMin: 317, yMax: 402 },
  labelMaxX,
  rows: lines({ count: 7 }),
  cellColumns: [cell("type", { x, w: xMax - x })],
});

/** The Judges Journal's contribution for `npcs`, `{docId: {pages, tables}}`. */
export const npcExtractions = {
  npcs: {
    pages: "JJ 249-251, 259-260",
    tables: {
      alignmentGrid: {
        ...GRID,
        printedPage: 259,
        locate: "NPC Alignment",
        column: { xMin: 480, xMax: 570, yMin: 408, yMax: 444 },
        labelMaxX: 508,
        rows: lines({ count: 3 }),
        cellColumns: [cell("name", { x: 509, w: 55 })],
      },
      levelGrid: {
        ...GRID,
        printedPage: 259,
        locate: "NPC Level",
        column: { xMin: 455, xMax: 575, yMin: 478, yMax: 536 },
        labelMaxX: 484,
        rows: lines({ count: 5 }),
        cellColumns: [cell("level", { x: 485, w: 88 })],
      },
      carriedLow: carried({ xMin: 60, xMax: 149, labelMaxX: 98, x: 104 }),
      carriedHigh: carried({ xMin: 180, xMax: 268, labelMaxX: 215, x: 223 }),
      magicGrid: {
        ...GRID,
        printedPage: 249,
        locate: "NPC Wealth",
        column: { xMin: 76, xMax: 570, yMin: 118, yMax: 289 },
        labelMaxX: 108,
        rows: lines({ count: 15 }),
        cellColumns: [cell("common", { x: 276, w: 48 }), cell("uncommon", { x: 334, w: 50 }), cell("rare", { x: 396, w: 48 }), cell("veryRare", { x: 458, w: 46 }), cell("legendary", { x: 516, w: 46 })],
      },
      entourageGrid: {
        ...GRID,
        printedPage: 250,
        locate: "Ruler Entourage Costs",
        column: { xMin: 45, xMax: 545, yMin: 116, yMax: 252 },
        labelMaxX: 90,
        rows: lines({ count: 12 }),
        cellColumns: [cell("title", { x: 92, w: 60 }), cell("income", { x: 160, w: 55 }), cell("salary", { x: 225, w: 50 }), cell("supply", { x: 295, w: 45 }), cell("tithe", { x: 358, w: 48 }), cell("others", { x: 422, w: 48 }), cell("divine", { x: 488, w: 46 })],
      },
      emperorGrid: {
        ...sample("Emperor’s Sample Entourage", { yMin: 658, yMax: 716, count: 5 }),
        printedPage: 250,
        column: { xMin: 55, xMax: 545, yMin: 658, yMax: 716 },
        labelMaxX: 120,
        cellColumns: [cell("salary", { x: 150, w: 80 }), cell("divine", { x: 262, w: 40 }), cell("others", { x: 418, w: 40 })],
      },
      kingGrid: sample("King’s Entourage", { yMin: 118, yMax: 164, count: 4 }),
      princeGrid: sample("Prince’s Entourage", { yMin: 227, yMax: 273, count: 4 }),
      dukeGrid: sample("Duke’s Entourage", { yMin: 335, yMax: 370, count: 3 }),
      countGrid: sample("Count’s Entourage", { yMin: 433, yMax: 490, count: 5 }),
      viscountGrid: sample("Viscount’s Entourage", { yMin: 553, yMax: 610, count: 5 }),
      baronGrid: sample("Baron’s Entourage", { yMin: 673, yMax: 708, count: 3 }),
      partyProse: { ...PROSE, printedPage: 259, locate: "NPC PARTIES", values: [
        { key: "countDice", findRe: "number encountered by rolling (\\d+d\\d+\\s*\\+\\s*\\d+)", group: 1, take: "printed" },
        int("settlementFrom", "their base level is (\\d+), less the settlement"),
      ] },
      carryProse: { ...PROSE, printedPage: 260, locate: "NPC Treasure", values: [
        int("swapFor", "present with\\s+(\\d+) npcs of the same class"),
        { key: "swapLower", findRe: "same class but (\\w+) levels lower", group: 1, take: "wordInt" },
        int("mountChance", "(\\d+)% chance of having mounts"),
        int("magicBy", "divide the number of items by (\\d+)"),
      ] },
    },
  },
};
