// @ts-check
/**
 * The Judges Journal's table extraction map for the `towns` document: how a
 * settlement is constructed, how large it is, who of note lives there, and what
 * its bank, docks, guild, temple and library hold (JJ pp. 213-221). Geometry and
 * anchors only: every figure is read from the Judge's own copy at import
 * (docs/importer/PIPELINE.md), and `transforms/towns.mjs` lays them out. A file
 * here never imports another book's folder or `table-extractions.mjs`.
 */

/**
 * A generic run of label claims: each spec takes the next row whose label zone holds text.
 * @param {{count: number}} run
 */
const lines = ({ count }) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "\\S", labelPattern: "labelText", optional: true }));

/** What every grid shares: small capitals and split runs joined, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1 };

/** A cell read as it is printed. */
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ { x, w }) => ({ key, x, w, pattern: "raw", row: true });

/** What the section's sentences share. */
const PROSE = { shape: "proseValues", locateBare: true };
const int = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "int" });
const printed = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "printed" });

/** The page and the place of each class's roster: two pages, the second set further left. */
const ROSTERS = Object.freeze([
  { market: "I", page: 215, left: 72, top: 100 }, { market: "II", page: 215, left: 72, top: 315 }, { market: "III", page: 215, left: 72, top: 531 },
  { market: "IV", page: 216, left: 45, top: 100 }, { market: "V", page: 216, left: 45, top: 315 }, { market: "VI", page: 216, left: 45, top: 531 },
]);

/** Where a roster's columns stand, from its own left edge and top. */
const ROSTER = Object.freeze({ wide: 500, high: 160, level: 45, columns: { fighter: 138, crusader: 200, thief: 260, mage: 322, explorer: 383, venturer: 446 } });

/** The roster of a class: a row for each level, and how many of each class of character are of it. */
const roster = (/** @type {typeof ROSTERS[number]} */ { market, page, left, top }) => ({
  ...GRID,
  printedPage: page,
  locate: `Starting Settlement - Class ${market}`,
  column: { xMin: left, xMax: left + ROSTER.wide, yMin: top, yMax: top + ROSTER.high },
  labelMaxX: left + ROSTER.level,
  rows: lines({ count: 14 }),
  cellColumns: Object.entries(ROSTER.columns).map(([key, x]) => cell(key, { x: left + x, w: 48 })),
});

/** The Judges Journal's contribution for `towns`, `{docId: {pages, tables}}`. */
export const townExtractions = {
  towns: {
    pages: "JJ 213-221",
    tables: {
      sizeGrid: {
        ...GRID,
        printedPage: 213,
        locate: "Settlement Size",
        column: { xMin: 72, xMax: 590, yMin: 578, yMax: 738 },
        labelMaxX: 198,
        rows: lines({ count: 14 }),
        cellColumns: [cell("density", { x: 200, w: 24 }), cell("circular", { x: 345, w: 70 }), cell("linear", { x: 418, w: 76 }), cell("rectangular", { x: 497, w: 80 })],
      },
      ...Object.fromEntries(ROSTERS.map((one) => [`roster${one.market}Grid`, roster(one)])),
      upperProse: { ...PROSE, printedPage: 215, locate: "Starting Settlement - Class I", values: [int("familiesI", "class i \\((\\d[\\d,]*) families"), int("familiesII", "class ii \\((\\d[\\d,]*) families"), int("familiesIII", "class iii \\((\\d[\\d,]*) families")] },
      lowerProse: { ...PROSE, printedPage: 216, locate: "Starting Settlement - Class IV", values: [int("familiesIV", "class iv \\((\\d[\\d,]*) families"), int("familiesV", "class v \\((\\d[\\d,]*) families"), int("familiesVI", "class vi \\((\\d[\\d,]*) families")] },
      arenaProse: { ...PROSE, printedPage: 217, locate: "Amphitheater Characteristics", column: { xMin: 190, xMax: 590, yMin: 480, yMax: 740 }, values: [
        int("storySeats", "additional story per (\\d[\\d,]*) seats"),
        int("seatGp", "eats × (\\d+) ?gp"),
        int("smallEach", "(\\d+) seats per family"),
        int("middleBase", "(\\d[\\d,]*) seats plus \\d+ seats per family over"),
        int("middleEach", "seats plus (\\d+) seats per family over"),
        int("middleOver", "seats plus \\d+ seats per family over (\\d[\\d,]*)"),
        int("largeBase", "(\\d[\\d,]*) seats plus \\d+ per family over"),
        int("largeEach", "seats plus (\\d+) per family over"),
        int("largeOver", "seats plus \\d+ per family over (\\d[\\d,]*)"),
        int("hugeBase", "(\\d[\\d,]*) seats plus \\d+ per \\d+ families over"),
        int("hugeEach", "seats plus (\\d+) per \\d+ families over"),
        int("hugePer", "seats plus \\d+ per (\\d+) families over"),
        int("hugeOver", "seats plus \\d+ per \\d+ families over (\\d[\\d,]*)"),
      ] },
      dockGrid: { ...GRID, printedPage: 218, locate: "Dock Moorage Capacity", column: { xMin: 45, xMax: 295, yMin: 540, yMax: 612 }, labelMaxX: 112, rows: lines({ count: 6 }), cellColumns: [cell("stone", { x: 113, w: 60 })] },
      bankGrid: {
        ...GRID,
        printedPage: 219,
        locate: "Merchant Guildhouse",
        column: { xMin: 72, xMax: 570, yMin: 107, yMax: 170 },
        labelMaxX: 160,
        rows: lines({ count: 6 }),
        cellColumns: [cell("loan", { x: 185, w: 100 }), cell("venture", { x: 340, w: 80 }), cell("deposit", { x: 470, w: 80 })],
      },
      bankProse: { ...PROSE, printedPage: 219, locate: "Merchant Guildhouse", values: [int("per", "\\* ?per (\\d[\\d,]*) families")] },
      templeProse: { ...PROSE, printedPage: 220, locate: "Treasury", values: [{ key: "facility", findRe: "equal to (\\w+) the monthly wages", group: 1, take: "times" }, printed("treasuryWeeks", "equal to (\\d+d\\d+) week.s wages")] },
      guildGrid: {
        ...GRID,
        printedPage: 220,
        locate: "Starting City Criminal Guilds",
        column: { xMin: 45, xMax: 570, yMin: 673, yMax: 741 },
        labelMaxX: 115,
        rows: lines({ count: 6 }),
        cellColumns: [cell("members", { x: 135, w: 60 }), cell("boss", { x: 215, w: 55 }), cell("syndicate", { x: 285, w: 60 }), cell("guild", { x: 385, w: 70 }), cell("treasury", { x: 485, w: 70 })],
      },
      libraryProse: { ...PROSE, printedPage: 221, locate: "Library", values: [int("bookGp", "will be worth (\\d+)gp"), int("spellBase", "equal to (\\d+) [-–−] settlement market class")] },
    },
  },
};
