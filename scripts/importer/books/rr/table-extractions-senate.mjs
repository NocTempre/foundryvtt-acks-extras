// @ts-check
/**
 * The Revised Rulebook's table extraction map for the `senate` document: the
 * senates of a realm (RR pp. 355-359). Geometry and anchors only: every size,
 * die, sum and band is read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md), and `transforms/senate.mjs` lays them out as the
 * tables the Senate tab reads. A file here never imports another book's folder
 * or `table-extractions.mjs`.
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

/** The two text columns of an odd page and of an even one. */
const COLUMNS = Object.freeze({ odd: [{ xMin: 68, xMax: 316 }, { xMin: 322, xMax: 592 }], even: [{ xMin: 40, xMax: 298 }, { xMin: 299, xMax: 592 }] });

/**
 * One stretch of a page's column, read for `values`.
 * @param {{printedPage: number, side: 0 | 1, yMin: number, yMax: number}} at the page, which of its two columns, and where the stretch opens and ends down it
 * @param {object[]} values
 */
const stretch = ({ printedPage, side, yMin, yMax }, values) => ({ shape: "proseValues", printedPage, locate: "senat", locateBare: true, column: COLUMNS[printedPage % 2 ? "odd" : "even"][side], yMin, yMax, values });

/** One figure a pattern captures. */
const figure = (/** @type {string} */ key, /** @type {string} */ findRe, group = 1) => ({ key, findRe, group, take: "int" });
/** One dice formula a pattern captures. */
const dice = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "dice" });

/** What a bribe is worth from one who has the skill of it, and from one who has not: three sums each, in the page's order. */
const SKILLED = "bonus from a day.s income, \\+(\\d+) from a week.s, and \\+(\\d+)";
const UNSKILLED = "\\+(\\d+) bonus from a week.s income, \\+(\\d+) from a month.s, and \\+(\\d+)";

/** The Revised Rulebook's contribution for `senate`, `{docId: {pages, tables}}`. */
export const senateExtractions = {
  senate: {
    pages: "RR 355-359",
    tables: {
      sizeGrid: {
        ...GRID,
        printedPage: 356,
        locate: "Constructing A Senate",
        column: { xMin: 304, xMax: 592, yMin: 264, yMax: 322 },
        labelMaxX: 400,
        rows: labelRun({ prefix: "realm", count: 5 }),
        cellColumns: [cell("least", { x: 410, w: 55 }), cell("most", { x: 480, w: 60 })],
      },
      seatGrid: {
        ...GRID,
        printedPage: 356,
        locate: "Constructing A Senate",
        column: { xMin: 304, xMax: 592, yMin: 394, yMax: 450 },
        labelMaxX: 362,
        rows: labelRun({ prefix: "seats", count: 5 }),
        cellColumns: [cell("level", { x: 364, w: 64 }), cell("leaders", { x: 430, w: 40 }), cell("votes", { x: 474, w: 66 })],
      },
      officeGrid: {
        ...GRID,
        printedPage: 357,
        locate: "Policy Objectives",
        column: { xMin: 80, xMax: 592, yMin: 116, yMax: 220 },
        labelMaxX: 120,
        rows: labelRun({ prefix: "level", count: 9 }),
        cellColumns: [cell("title", { x: 125, w: 55 }), cell("worth", { x: 185, w: 60 }), cell("land", { x: 255, w: 70 }), cell("families", { x: 335, w: 65 }), cell("bribe", { x: 418, w: 170 })],
      },
      objectiveGrid: {
        ...GRID,
        printedPage: 357,
        locate: "Policy Objectives",
        column: { xMin: 335, xMax: 592, yMin: 268, yMax: 494 },
        labelMaxX: 362,
        rows: labelRun({ prefix: "objective", count: 20 }),
        cellColumns: [cell("name", { x: 366, w: 215 })],
      },
      votingGrid: {
        ...GRID,
        printedPage: 358,
        locate: "Consulting the Senate",
        column: { xMin: 45, xMax: 298, yMin: 196, yMax: 252 },
        labelMaxX: 90,
        rows: labelRun({ prefix: "band", count: 5 }),
        cellColumns: [cell("result", { x: 95, w: 200 })],
      },
      modifierGrid: {
        ...GRID,
        printedPage: 358,
        locate: "Consulting the Senate",
        column: { xMin: 100, xMax: 592, yMin: 508, yMax: 736 },
        labelMaxX: 440,
        rows: labelRun({ prefix: "modifier", count: 24 }),
        cellColumns: [cell("value", { x: 441, w: 110 })],
      },
      benefitProse: stretch({ printedPage: 355, side: 1, yMin: 80, yMax: 740 }, [
        figure("baseMorale", "permanent \\+(\\d+) bonus to its\\s+base morale"),
        figure("vassalLoyalty", "base loyalty scores of (\\d+) instead"),
      ]),
      buildProse: stretch({ printedPage: 356, side: 0, yMin: 400, yMax: 740 }, [dice("objectiveDice", "leading senator (\\d+d\\d+)\\s+policy")]),
      foundProse: stretch({ printedPage: 357, side: 1, yMin: 500, yMax: 740 }, [dice("loyalDice", "first (\\d+d\\d+) months after the senate")]),
      voteProse: stretch({ printedPage: 358, side: 0, yMin: 60, yMax: 180 }, [dice("voteDice", "roll (\\d+d\\d+) on")]),
      bribeProse: stretch({ printedPage: 358, side: 1, yMin: 220, yMax: 360 }, [
        figure("skilledDay", "gain a\\s+\\+(\\d+) bonus from a day.s"),
        figure("skilledWeek", SKILLED),
        figure("skilledMonth", SKILLED, 2),
        ...["unskilledWeek", "unskilledMonth", "unskilledYear"].map((key, i) => figure(key, UNSKILLED, i + 1)),
        figure("revealedOn", "result of (\\d+), a\\s+bribed"),
      ]),
      endProse: stretch({ printedPage: 359, side: 0, yMin: 60, yMax: 740 }, [
        figure("endMorale", "domain morale roll at a -(\\d+)"),
        figure("endSenators", "henchmen are senators, they must immediately\\s+make loyalty rolls at a -(\\d+)"),
        { key: "unseatAim", findRe: "gains the policy objective\\s+[“\"]([^”\"]+?)\\.?\\s*[”\"]", group: 1, take: "text" },
        figure("endVassals", "not henchmen, they must\\s+immediately make loyalty rolls at a -(\\d+)"),
      ]),
      againProse: stretch({ printedPage: 359, side: 1, yMin: 60, yMax: 140 }, [dice("againDice", "senate after (\\d+d\\d+) months")]),
    },
  },
};
