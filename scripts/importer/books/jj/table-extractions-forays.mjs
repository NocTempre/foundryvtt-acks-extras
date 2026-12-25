// @ts-check
/**
 * The Judges Journal's table extraction map for the `forays` document: dungeons
 * and wilderness encounters settled by one roll (JJ pp. 275-286). Geometry and
 * anchors only: every band, die, modifier, share and step is read from the
 * Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/forays.mjs` lays them out as the tables the Forays tab reads. A
 * file here never imports another book's folder or `table-extractions.mjs`.
 */

/**
 * A generic run of label claims: each spec takes the next row whose label zone holds text.
 * @param {{count: number}} run
 */
const lines = ({ count }) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "\\S", labelPattern: "labelText", optional: true }));

/** What every grid of the section shares: small capitals and split runs joined, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1 };

/** A cell read as it is printed. */
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ { x, w }) => ({ key, x, w, pattern: "raw", row: true });

/** What the section's sentences share. */
const PROSE = { shape: "proseValues", locateBare: true };

/** A sentence's figure, by the shape it is printed in. */
const int = (/** @type {string} */ key, /** @type {string} */ findRe, group = 1) => ({ key, findRe, group, take: "int" });
const word = (/** @type {string} */ key, /** @type {string} */ findRe, group = 1) => ({ key, findRe, group, take: "wordInt" });
const die = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "printed" });
const num = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "num" });
/** A share printed as a word. */
const part = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "fractionWord" });

/** How a sentence says that none is. */
const NONE = Object.freeze({ no: 0 });

/** The Judges Journal's contribution for `forays`, `{docId: {pages, tables}}`. */
export const forayExtractions = {
  forays: {
    pages: "JJ 275-286",
    tables: {
      baseGrid: {
        ...GRID,
        printedPage: 275,
        locate: "Base Resolution Modifier",
        column: { xMin: 72, xMax: 570, yMin: 646, yMax: 744 },
        labelMaxX: 128,
        rows: lines({ count: 8 }),
        cellColumns: [cell("c1", { x: 130, w: 64 }), cell("c2", { x: 196, w: 60 }), cell("c3", { x: 258, w: 58 }), cell("c4", { x: 320, w: 60 }), cell("c5", { x: 392, w: 48 }), cell("c6", { x: 452, w: 48 }), cell("c7", { x: 508, w: 62 })],
      },
      sizeGrid: {
        ...GRID,
        printedPage: 275,
        locate: "Encounters by Dungeon Size",
        column: { xMin: 448, xMax: 570, yMin: 160, yMax: 210 },
        labelMaxX: 490,
        rows: lines({ count: 4 }),
        cellColumns: [cell("count", { x: 505, w: 45 })],
      },
      attemptGrid: {
        ...GRID,
        printedPage: 276,
        locate: "Resolution Modifier by",
        column: { xMin: 45, xMax: 275, yMin: 326, yMax: 398 },
        labelMaxX: 150,
        rows: lines({ count: 6 }),
        cellColumns: [cell("value", { x: 195, w: 70 })],
      },
      resolutionGrid: {
        ...GRID,
        printedPage: 276,
        locate: "Abstract Dungeon Resolution",
        column: { xMin: 325, xMax: 540, yMin: 176, yMax: 260 },
        labelMaxX: 400,
        rows: lines({ count: 7 }),
        cellColumns: [cell("result", { x: 440, w: 80 })],
      },
      restockGrid: {
        ...GRID,
        printedPage: 277,
        locate: "Dungeon Restocking",
        column: { xMin: 72, xMax: 312, yMin: 337, yMax: 385 },
        labelMaxX: 180,
        rows: lines({ count: 4 }),
        cellColumns: [cell("count", { x: 225, w: 60 })],
      },
      worthGrid: {
        ...GRID,
        printedPage: 277,
        locate: "Treasure and Experience by Dungeon Level",
        column: { xMin: 72, xMax: 312, yMin: 585, yMax: 655 },
        labelMaxX: 145,
        rows: lines({ count: 6 }),
        cellColumns: [cell("xp", { x: 170, w: 50 }), cell("gp", { x: 245, w: 50 })],
      },
      magicGrid: {
        ...GRID,
        printedPage: 277,
        locate: "Magical Items",
        column: { xMin: 330, xMax: 570, yMin: 226, yMax: 294 },
        labelMaxX: 400,
        rows: lines({ count: 6 }),
        cellColumns: [cell("gp", { x: 420, w: 55 }), cell("letter", { x: 510, w: 32 })],
      },
      randomLevelGrid: {
        ...GRID,
        printedPage: 279,
        locate: "Dungeon Level",
        column: { xMin: 72, xMax: 190, yMin: 408, yMax: 478 },
        labelMaxX: 115,
        rows: lines({ count: 6 }),
        cellColumns: [cell("roll", { x: 125, w: 50 })],
      },
      randomSizeGrid: {
        ...GRID,
        printedPage: 279,
        locate: "Random Dungeon Size",
        column: { xMin: 192, xMax: 315, yMin: 408, yMax: 455 },
        labelMaxX: 238,
        rows: lines({ count: 4 }),
        cellColumns: [cell("roll", { x: 248, w: 50 })],
      },
      travelGrid: {
        ...GRID,
        printedPage: 279,
        locate: "Random Travel Time",
        column: { xMin: 340, xMax: 570, yMin: 348, yMax: 396 },
        labelMaxX: 430,
        rows: lines({ count: 4 }),
        cellColumns: [cell("time", { x: 475, w: 70 })],
      },
      monsterGrid: {
        ...GRID,
        printedPage: 281,
        locate: "Monster Level",
        column: { xMin: 330, xMax: 570, yMin: 499, yMax: 568 },
        labelMaxX: 420,
        rows: lines({ count: 6 }),
        cellColumns: [cell("level", { x: 432, w: 25 }), cell("xp", { x: 495, w: 50 })],
      },
      quotientGrid: {
        ...GRID,
        printedPage: 281,
        locate: "Encounter Quotient",
        column: { xMin: 330, xMax: 570, yMin: 619, yMax: 664 },
        labelMaxX: 388,
        rows: lines({ count: 4 }),
        cellColumns: [cell("value", { x: 389, w: 30 })],
      },
      partyProse: { ...PROSE, printedPage: 275, locate: "The Basics", values: [
        int("partyMin", "adventurers or by (\\d+), whichever"),
        word("partyMost", "maximum of (\\w+) can go on any single"),
      ] },
      offProse: { ...PROSE, printedPage: 275, locate: "Under- or Over-", values: [int("offTable", "apply an additional -(\\d+) penalty")] },
      sizeProse: { ...PROSE, printedPage: 276, locate: "Party Size", values: [
        word("someFrom", "if there are (\\w+) to \\w+ adventurers"),
        int("someBonus", "to \\w+ adventurers, the party receives a \\+(\\d+) bonus"),
        word("manyFrom", "if there are (\\w+) or more adventurers"),
        int("manyBonus", "or more adventurers, the party receives a \\+(\\d+) bonus"),
      ] },
      resolutionProse: { ...PROSE, printedPage: 276, locate: "The Resolution", values: [
        die("dice", "roll (\\d+d\\d+\\s*\\+\\s*\\d+d\\d+) on the resolution"),
        die("dreadfulWounds", "dreadful:\\s*(\\d+d\\d+)"),
        { key: "dreadfulShare", findRe: "dreadful:[^.]*\\.\\s*(no) treasure", group: 1, words: NONE },
        die("unsatisfactoryWounds", "unsatisfactory:\\s*(\\d+d\\d+-\\d+)"),
        int("unsatisfactoryShare", "unsatisfactory:[^%]*?(\\d+)%"),
        die("indifferentWounds", "indifferent:\\s*(\\d+d\\d+-\\d+)"),
        int("indifferentShare", "indifferent:[^%]*?(\\d+)%"),
        die("satisfactoryWounds", "\\bsatisfactory:\\s*(\\d+d\\d+-\\d+)"),
        int("satisfactoryShare", "\\bsatisfactory:[^%]*?(\\d+)%"),
        die("excellentWounds", "excellent:\\s*(\\d+d\\d+-\\d+)"),
        int("excellentShare", "excellent:[^%]*?(\\d+)%"),
        { key: "stupendousWounds", findRe: "stupendous:[^.]*?(no) adventurers", group: 1, words: NONE },
        int("stupendousShare", "stupendous:[^%]*?(\\d+)%"),
      ] },
      earnedProse: { ...PROSE, printedPage: 277, locate: "Treasure and Experience", values: [part("partialShare", "receives only (one-\\w+) the indicated amount")] },
      hirelingProse: { ...PROSE, printedPage: 277, locate: "Treasure and XP", values: [
        part("hirelingXp", "followers receive (\\w+) combat xp"),
        part("hirelingGp", "followers receive (\\w+) of all loot"),
      ] },
      againProse: { ...PROSE, printedPage: 279, locate: "Multiple Forays", values: [int("againPenalty", "plus an additional -(\\d+) penalty per foray")] },
      situationalProse: { ...PROSE, printedPage: 279, locate: "Situational Modifiers", values: [
        int("roleMissing", "missing key role: -(\\d+)"),
        int("rolesAll", "well-balanced party: \\+(\\d+)"),
        int("wellPrepared", "well prepared for threats in dungeon: \\+(\\d+)"),
        int("poorlyPrepared", "poorly prepared for threats in dungeon: -(\\d+)"),
      ] },
      travelProse: { ...PROSE, printedPage: 279, locate: "Travel Time To Dungeons", values: [
        int("civilizedTimes", "(\\d+)\\s*×\\s*base time if the starting point is civilized"),
        int("borderlandsTimes", "(\\d+)\\s*×\\s*base time if the starting point is borderlands"),
        int("outlandsTimes", "(\\d+)\\s*×\\s*base time if the starting point is outlands"),
      ] },
      unknownProse: { ...PROSE, printedPage: 279, locate: "Unknown Dungeon", values: [
        int("unknownMost", "they receive a \\+(\\d+) modifier instead"),
        part("scoutShare", "facing (one-\\w+) of the total"),
        int("scoutMost", "to a maximum modifier of \\+(\\d+)"),
      ] },
      expeditionProse: { ...PROSE, printedPage: 281, locate: "The Basics", values: [word("expeditionBy", "leveled characters, divided by (\\w+)")] },
      quotientProse: { ...PROSE, printedPage: 281, locate: "Encounter Quotient", values: [
        int("quotientAbove", "greater than (\\d+)"),
        int("quotientBy", "quotient by (\\d+), round"),
        int("quotientTimes", "times -(\\d+)"),
      ] },
      armyProse: { ...PROSE, printedPage: 282, locate: "Army Adjustment", values: [
        int("leaderLevel", "characters of (\\d+)\\s*\\w* level or higher"),
        int("humanLevel", "this is an army level of (\\d+)"),
        int("armyBy", "divide the army adjustment by (\\d+)"),
        int("armyMost", "to a maximum of \\+(\\d+), to determine"),
      ] },
      wearyProse: { ...PROSE, printedPage: 283, locate: "Challenge and", values: [int("wearyPenalty", "apply a -(\\d+) adjustment penalty for each day")] },
      scalingProse: { ...PROSE, printedPage: 284, locate: "Scaling Modifier", values: [
        word("scalingBy", "divide this number by (\\w+) to find"),
        int("unitLoss", "suffers a mortal wound, (\\d+)% of the unit"),
        int("unitRecovers", "(\\d+)% of the casualties will recover"),
        word("recoverWeeks", "of the casualties will recover in (\\w+) week"),
        int("attrition", "saving throw or suffer (\\d+)% casualties"),
        num("unitRound", "round up to the nearest (\\d+\\.\\d+) br"),
      ] },
      spoilsProse: { ...PROSE, printedPage: 284, locate: "Treasure and Experience", values: [
        int("troopXp", "troops in units receive (\\d+)\\s*×"),
        word("lairTimes", "gp value equal to (\\w+) times the experience"),
      ] },
      rearProse: { ...PROSE, printedPage: 285, locate: "Leading from the Rear", values: [word("rearLevels", "counts as (\\w+) levels lower")] },
      laterProse: { ...PROSE, printedPage: 285, locate: "Multiple Rolls for", values: [int("laterPenalty", "applies a stacking -(\\d+) step")] },
      splitProse: { ...PROSE, printedPage: 286, locate: "Splitting Encounters", values: [
        int("splitFrom", "challenge adjustment of -(\\d+) or worse has a"),
        int("splitChance", "or worse has a (\\d+)% chance"),
        die("splitDice", "split into (\\d+d\\d+\\+\\d+) separate"),
        int("splitLeast", "with a minimum challenge adjustment of -(\\d+)"),
        int("splitPenalty", "penalty of -(\\d+) step adjustment is applied per"),
      ] },
    },
  },
};
