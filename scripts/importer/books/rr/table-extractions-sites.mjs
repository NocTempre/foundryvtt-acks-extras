// @ts-check
/**
 * The Revised Rulebook's table extraction map for the `sites` document: what a
 * construction project is made of, who may work on it and what magic adds
 * (RR pp. 174-177). The workers' own rates are the `construction` document's.
 * Geometry and anchors only: every figure and name is read from the Judge's own
 * copy at import (docs/importer/PIPELINE.md), and `transforms/sites.mjs` lays
 * them out. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

/** What both grids share: small capitals and split runs joined, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1 };
const lines = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "\\S", labelPattern: "labelText", optional: true }));
/** The lines of the materials grid, its two headings among them. */
const MATERIAL_LINES = 13;
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ { x, w }) => ({ key, x, w, pattern: "raw", row: true });

/** What the section's sentences share. */
const PROSE = { shape: "proseValues", locateBare: true };
const int = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "int" });
const printed = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "printed" });

/** The Revised Rulebook's contribution for `sites`, `{docId: {pages, tables}}`. */
export const siteExtractions = {
  sites: {
    pages: "RR 174-177",
    tables: {
      crewProse: { ...PROSE, printedPage: 174, locate: "Rate, and Supervision", values: [
        int("crewJourneymen", "manage up to (\\d+) journeymen"),
        int("crewApprentices", "manage up to \\d+ journeymen and (\\d+) apprentices"),
        int("loadPer", "normal load \\/ (\\d+)"),
        int("typicalHeads", "every ([\\d,]+) laborers will construct"),
        int("typicalGp", "laborers will construct ([\\d,]+)gp"),
        int("siegeGp", "a siege engineer may supervise one construction project of up to ([\\d,]+)gp"),
        int("engineerGp", "an engineer may supervise one construction project of up to ([\\d,]+)gp"),
      ] },
      siteProse: { ...PROSE, printedPage: 175, locate: "Construction Sites", values: [
        int("mostHeads", "maximum of ([\\d,]+) workers"),
        int("fullHeads", "first ([\\d,]+) workers"),
        printed("crowdedPct", "work at only (\\d+(?:\\.\\d+)?)%"),
        int("boughtPct", "up to (\\d+)% of the total cost"),
        { key: "scavengedShare", findRe: "labor cost is reduced by ([a-z]+-?\\s*half) the value", group: 1, take: "fractionWord" },
        int("curved", "increase the complexity by (\\d+)"),
        int("floorPer", "square footage divided by ([\\d,]+)"),
        int("perimeterPer", "or their interior perimeter divided by ([\\d,]+)"),
        int("wallPer", "equal to their interior perimeter divided by ([\\d,]+)"),
      ] },
      materialGrid: {
        ...GRID,
        printedPage: 176,
        locate: "Custom Materials",
        column: { xMin: 45, xMax: 342, yMin: 118, yMax: 264 },
        labelMaxX: 148,
        rows: lines(MATERIAL_LINES),
        cellColumns: [cell("cost", { x: 149, w: 45 }), cell("density", { x: 196, w: 50 }), cell("damagedAs", { x: 253, w: 27 }), cell("strength", { x: 281, w: 61 })],
      },
      complexityGrid: {
        ...GRID,
        printedPage: 176,
        locate: "Structure Complexity",
        column: { xMin: 343, xMax: 550, yMin: 104, yMax: 213 },
        labelMaxX: 524,
        rows: lines(10),
        cellColumns: [cell("times", { x: 526, w: 22 })],
      },
      crudeProse: { ...PROSE, printedPage: 176, locate: "Custom Materials", values: [
        int("upkeepSp", "requires (\\d+)sp of daily maintenance"),
        int("upkeepCf", "daily maintenance per ([\\d,]+)"),
        int("wearCf", "per day per ([\\d,]+) cubic feet in rainy"),
        printed("mudDice", "duration of the spell \\((\\d+d\\d+) days\\)"),
        int("moveTurns", "expires after (\\d+) turns"),
      ] },
      spellProse: { ...PROSE, printedPage: 177, locate: "Vehicle and War Machine", values: [
        int("moveGp", "gain ([\\d,]+)gp per turn"),
        int("mudPct", "workers at construction site by (\\d+)%"),
        int("mouldPct", "construction site by \\d+% .*?construction site by (\\d+)%"),
        int("wallGp", "gain ([\\d,]+)gp of construction per"),
        int("faceGp", "re-surfacing of ([\\d,]+)gp"),
      ] },
      machineProse: { ...PROSE, printedPage: 177, locate: "Vehicle and War Machine", column: { xMin: 330, xMax: 560 }, values: [
        int("hugeTowerHeads", "huge siege towers are capped at ([\\d,]+)"),
        int("largeTowerHeads", "large siege towers are capped at ([\\d,]+)"),
        int("engineHeads", "siege equipment are capped at ([\\d,]+)"),
        int("vesselHeads", "greater of ([\\d,]+) or the vessel"),
      ] },
    },
  },
};
