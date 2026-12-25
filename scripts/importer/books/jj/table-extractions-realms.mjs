// @ts-check
/**
 * The Judges Journal's table extraction map for the `realms` document: how big
 * a realm of each kind is, how it divides among its vassals, and how its people
 * lie on the land (JJ pp. 197-209). Geometry and anchors only: every figure is
 * read from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/realms.mjs` lays them out. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */

/**
 * A generic run of label claims: each spec takes the next row whose label zone holds text.
 * @param {{count: number}} run
 */
const lines = ({ count }) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "\\S", labelPattern: "labelText", optional: true }));

/** What every grid shares: small capitals and split runs joined, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1 };

/** A cell read as it is printed. */
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ at) => ({ key, ...at, pattern: "raw", row: true });

/** A cell that states a least and a most, each end read with the letter that multiplies it: a lone figure is the least. */
const range = (/** @type {string} */ name, /** @type {{x: number, w: number}} */ at) => ({ key: name, ...at, row: true, split: { at: String.raw`\s*[–-]\s*`, parts: [{ key: `low${name}`, pattern: "countBand" }, { key: `high${name}`, pattern: "countBand" }] } });

/** What the section's sentences share. */
const PROSE = { shape: "proseValues", locateBare: true };
const int = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "int" });

/** The Judges Journal's contribution for `realms`, `{docId: {pages, tables}}`. */
export const realmExtractions = {
  realms: {
    pages: "JJ 197-209",
    tables: {
      kindGrid: {
        ...GRID,
        printedPage: 197,
        locate: "Realms by Type",
        column: { xMin: 72, xMax: 590, yMin: 534, yMax: 614 },
        labelMaxX: 145,
        rows: lines({ count: 7 }),
        cellColumns: [cell("level", { x: 145, w: 60 }), range("Families", { x: 206, w: 78 }), range("Hexes", { x: 428, w: 78 })],
      },
      divisionGrid: {
        ...GRID,
        printedPage: 197,
        locate: "Political Divisions of Realms",
        column: { xMin: 72, xMax: 590, yMin: 663, yMax: 746 },
        labelMaxX: 145,
        rows: lines({ count: 7 }),
        cellColumns: [cell("empire", { x: 148, w: 50 }), cell("kingdom", { x: 200, w: 50 }), cell("principality", { x: 255, w: 62 }), cell("duchy", { x: 325, w: 58 }), cell("county", { x: 386, w: 56 }), cell("viscounty", { x: 444, w: 62 }), cell("barony", { x: 508, w: 64 })],
      },
      revenueGrid: {
        ...GRID,
        printedPage: 199,
        locate: "Revenue by Realm Type",
        column: { xMin: 70, xMax: 590, yMin: 121, yMax: 201 },
        labelMaxX: 145,
        rows: lines({ count: 7 }),
        cellColumns: [cell("own", { x: 148, w: 70 }), cell("stronghold", { x: 228, w: 70 }), range("Income", { x: 396, w: 86 }), range("Urban", { x: 486, w: 86 })],
      },
      settlementGrid: {
        ...GRID,
        printedPage: 200,
        locate: "Villages, Towns, and Cities Placement",
        column: { xMin: 50, xMax: 550, yMin: 131, yMax: 290 },
        labelMaxX: 142,
        rows: lines({ count: 14 }),
        cellColumns: [cell("largest", { x: 246, w: 116 }), { ...cell("market", { x: 482, w: 40 }), pattern: "romanClass" }],
      },
      densityGrid: {
        ...GRID,
        printedPage: 205,
        locate: "Peasant Population Density",
        column: { xMin: 72, xMax: 590, yMin: 121, yMax: 222 },
        labelMaxX: 204,
        rows: lines({ count: 9 }),
        cellColumns: [cell("hex", { x: 318, w: 40 })],
      },
      landProse: { ...PROSE, printedPage: 204, locate: "Demarcate the Territory of the Prince", values: [int("capitalLow", "(\\d+) to \\d+ families per hex"), int("capitalHigh", "\\d+ to (\\d+) families per hex"), int("frontier", "\\d+ ?[-–] ?(\\d+) peasant families per")] },
      frontierProse: { ...PROSE, printedPage: 209, locate: "Classify Domains", values: [int("civilized", "all domains within (\\d+) miles"), int("borderlands", "all domains that are within (\\d+) miles")] },
    },
  },
};
