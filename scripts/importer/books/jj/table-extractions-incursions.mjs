// @ts-check
/**
 * The Judges Journal's table extraction map for the `incursions` document: the
 * monsters that enter a domain (JJ pp. 101-111). Geometry and anchors only:
 * every chance, die, size, band and rating is read from the Judge's own copy at
 * import (docs/importer/PIPELINE.md), and `transforms/incursions.mjs` lays them
 * out as the tables the Encounters tab reads. A file here never imports another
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

/** The rows a table by territory size prints. */
const SIZES = labelRun({ prefix: "size", count: 8 });

/** The columns of a ratings page, as a left page prints them; a right page moves them by the binding margin. */
const RATINGS = Object.freeze({ facing: 27, labelMaxX: 148, column: { xMin: 45, xMax: 500, yMin: 70, yMax: 750 }, cells: [
  { key: "br", x: 148, w: 24 }, { key: "platoons", x: 186, w: 28 }, { key: "platoonBr", x: 234, w: 28 },
  { key: "lairPlatoons", x: 282, w: 28 }, { key: "lairPlatoonBr", x: 332, w: 28 }, { key: "notes", x: 370, w: 120 },
] });

/**
 * One page of the ratings: its tables follow each other down the page in the same columns, so one grid reads them all, headings included.
 * @param {{printedPage: number, yMax?: number}} page `yMax` is where the ratings end, for a page that goes on to something else
 */
function ratings({ printedPage, yMax = RATINGS.column.yMax }) {
  const by = printedPage % 2 ? RATINGS.facing : 0;
  const { xMin, xMax, yMin } = RATINGS.column;
  return {
    ...GRID,
    printedPage,
    locate: "Platoon",
    column: { xMin: xMin + by, xMax: xMax + by, yMin, yMax },
    labelMaxX: RATINGS.labelMaxX + by,
    rows: labelRun({ prefix: "creature", count: 64 }),
    cellColumns: RATINGS.cells.map(({ key, x, w }) => cell(key, { x: x + by, w })),
  };
}

/** What the section's sentences share: a heading the locator need not name exactly. */
const PROSE = { shape: "proseValues", locateBare: true };

/** The words a sentence counts times in, one of them as small capitals split it. */
const TIMES = Object.freeze({ "once": 1, "twice": 2, "doubled": 2, "d oubled": 2, "thrice": 3, "tripled": 3 });

/** The Judges Journal's contribution for `incursions`, `{docId: {pages, tables}}`. */
export const incursionExtractions = {
  incursions: {
    pages: "JJ 101-111",
    tables: {
      dailyGrid: {
        ...GRID,
        printedPage: 101,
        locate: "Daily Domain Encounter Probability",
        column: { xMin: 100, xMax: 592, yMin: 498, yMax: 588 },
        labelMaxX: 172,
        rows: SIZES,
        cellColumns: [cell("civilized", { x: 190, w: 60 }), cell("borderlands", { x: 290, w: 60 }), cell("outlands", { x: 390, w: 60 }), cell("unsettled", { x: 490, w: 60 })],
      },
      periodGrid: {
        ...GRID,
        printedPage: 101,
        locate: "Periodic Domain Encounter Frequency",
        column: { xMin: 100, xMax: 592, yMin: 638, yMax: 728 },
        labelMaxX: 172,
        rows: SIZES,
        cellColumns: [cell("civilized", { x: 190, w: 60 }), cell("borderlands", { x: 290, w: 60 }), cell("outlands", { x: 390, w: 60 }), cell("unsettled", { x: 490, w: 60 })],
      },
      bordersGrid: {
        ...GRID,
        printedPage: 102,
        locate: "Domain territory",
        column: { xMin: 60, xMax: 560, yMin: 108, yMax: 198 },
        labelMaxX: 145,
        rows: SIZES,
        cellColumns: [cell("isolated", { x: 165, w: 60 }), cell("spearhead", { x: 265, w: 60 }), cell("flank", { x: 365, w: 60 }), cell("line", { x: 462, w: 60 })],
      },
      reactionGrid: {
        ...GRID,
        printedPage: 103,
        locate: "Domain Encounter Reaction",
        column: { xMin: 330, xMax: 592, yMin: 410, yMax: 466 },
        labelMaxX: 370,
        rows: labelRun({ prefix: "band", count: 5 }),
        cellColumns: [cell("result", { x: 380, w: 150 })],
      },
      adjustmentGrid: {
        ...GRID,
        printedPage: 104,
        locate: "Circumstance Reaction Roll Adjustments",
        column: { xMin: 45, xMax: 372, yMin: 118, yMax: 164 },
        labelMaxX: 260,
        rows: labelRun({ prefix: "adjustment", count: 4 }),
        cellColumns: [cell("value", { x: 280, w: 50 })],
      },
      worseProse: { ...PROSE, printedPage: 102, locate: "Effect of Strongholds and Garrisons", values: [{ key: "classesWorse", findRe: "as if it were (\\w+) classifications? worse", group: 1, take: "wordInt" }] },
      stayProse: { ...PROSE, printedPage: 103, locate: "Resolving Domain Encounters", values: [
        { key: "lingerTimes", findRe: "monsters are (\\w+) as likely to linger", group: 1, words: TIMES },
        { key: "assaultTimes", findRe: "br is more than (\\w+) that of", group: 1, words: TIMES },
      ] },
      followsProse: { ...PROSE, printedPage: 104, locate: "Circumstance Reaction Roll Adjustments", values: [
        { key: "adverseTimes", findRe: "\\*\\s*(d ?oubled|tripled) if monsters", group: 1, words: TIMES },
        { key: "leaveWeeks", findRe: "exit peacefully after (\\d+d\\d+) weeks", group: 1, take: "dice" },
        { key: "unmetPenalty", findRe: "suffers a -(\\d+) penalty to its next", group: 1, take: "int" },
        { key: "largeTroops", findRe: "count as (\\d+) troops? for pillaging", group: 1, take: "int" },
        { key: "hugeTroops", findRe: "huge monsters count as (\\d+)", group: 1, take: "int" },
        { key: "giganticTroops", findRe: "gigantic monsters count as (\\d+)", group: 1, take: "int" },
        { key: "colossalTroops", findRe: "colossal monsters count as (\\d+)", group: 1, take: "int" },
      ] },
      ratings1: ratings({ printedPage: 106 }),
      ratings2: ratings({ printedPage: 107 }),
      ratings3: ratings({ printedPage: 108 }),
      ratings4: ratings({ printedPage: 109 }),
      ratings5: ratings({ printedPage: 110 }),
      ratings6: ratings({ printedPage: 111, yMax: 358 }),
    },
  },
  domain: {
    tables: {
      // What the elves of a fastness and the dwarves of a vault make of a ruler of another people (JJ 121).
      foreignRuler: {
        ...PROSE,
        printedPage: 121,
        locate: "Unconventional Strongholds",
        values: [
          { key: "fastness", find: "morale score is reduced by", occurrence: 1, take: "int", span: 8 },
          { key: "vault", find: "morale score is reduced by", occurrence: 2, take: "int", span: 8 },
        ],
      },
    },
  },
};
