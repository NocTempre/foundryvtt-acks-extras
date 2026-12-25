// @ts-check
/**
 * The Revised Rulebook's table extraction map for the `campaigns` document: how
 * armies find each other and what pillaging a domain takes and yields (RR pp.
 * 453-459). Geometry and anchors only: every size, modifier, band and die is
 * read from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/campaigns.mjs` lays them out. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */

/**
 * A generic run of label claims: each spec takes the next row whose label zone holds text, so the page's own rows fix how many are read.
 * @param {{prefix: string, count: number}} run
 */
const labelRun = ({ prefix, count }) => Array.from({ length: count }, (_, i) => ({ key: `${prefix}${i + 1}`, labelRe: "\\S", labelPattern: "labelText", optional: true }));

/** What every grid of the section shares: small capitals and split runs joined, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1 };

/** A cell read as it is printed. */
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ at) => ({ key, ...at, pattern: "raw", row: true });

/** The Revised Rulebook's contribution for `campaigns`, `{docId: {pages, tables}}`. */
export const campaignExtractions = {
  campaigns: {
    pages: "RR 453-459",
    tables: {
      modifierGrid: {
        ...GRID,
        printedPage: 453,
        locate: "Reconnaissance Modifiers",
        column: { xMin: 72, xMax: 592, yMin: 308, yMax: 732 },
        labelMaxX: 515,
        rows: labelRun({ prefix: "modifier", count: 40 }),
        cellColumns: [cell("value", { x: 518, w: 45 })],
      },
      reconGrid: {
        ...GRID,
        printedPage: 453,
        locate: "Reconnaissance Roll",
        column: { xMin: 330, xMax: 592, yMin: 108, yMax: 164 },
        labelMaxX: 410,
        rows: labelRun({ prefix: "band", count: 5 }),
        cellColumns: [cell("result", { x: 440, w: 110 })],
      },
      pillageGrid: {
        ...GRID,
        printedPage: 458,
        locate: "Domain Pillaging Requirements",
        column: { xMin: 302, xMax: 560, yMin: 398, yMax: 454 },
        labelMaxX: 395,
        rows: labelRun({ prefix: "size", count: 5 }),
        cellColumns: [cell("troops", { x: 400, w: 65 }), cell("days", { x: 480, w: 50 })],
      },
      plunderProse: {
        shape: "proseValues",
        printedPage: 458,
        locate: "Results of Pillaging",
        locateBare: true,
        column: { xMin: 299, xMax: 592 },
        yMin: 530,
        yMax: 612,
        values: [
          { key: "goldDice", findRe: "(\\d+d\\d+)gp per peasant family", group: 1, take: "dice" },
          { key: "goldUrbanDice", findRe: "(\\d+d\\d+)gp per urban family", group: 1, take: "dice" },
          { key: "suppliesDice", findRe: "(\\d+d\\d+)\\s*×\\s*(\\d+)gp per peasant family", group: 1, take: "dice" },
          { key: "suppliesGp", findRe: "(\\d+d\\d+)\\s*×\\s*(\\d+)gp per peasant family", group: 2, take: "int" },
          { key: "prisonerDice", findRe: "aken\\s+(\\d+d\\d+) per (\\d+) families", group: 1, take: "dice" },
          { key: "prisonerPer", findRe: "aken\\s+(\\d+d\\d+) per (\\d+) families", group: 2, take: "int" },
          { key: "lostDice", findRe: "ost\\s+(\\d+d\\d+) per (\\d+) families", group: 1, take: "dice" },
          { key: "lostPer", findRe: "ost\\s+(\\d+d\\d+) per (\\d+) families", group: 2, take: "int" },
          { key: "strongholdPer", findRe: "(\\d+)gp per (\\d+)gp plundered", group: 1, take: "int" },
        ],
      },
      ransomProse: { shape: "proseValues", printedPage: 458, locate: "Pillaging Domains", locateBare: true, column: { xMin: 299, xMax: 592 }, yMin: 470, yMax: 510, values: [{ key: "ransomGp", findRe: "ransomed or sold for (\\d+)gp each", group: 1, take: "int" }] },
      moraleProse: { shape: "proseValues", printedPage: 459, locate: "pillaged domain", locateBare: true, values: [{ key: "moralePenalty", findRe: "immediate domain morale roll with a -(\\d+)", group: 1, take: "int" }] },
    },
  },
};
