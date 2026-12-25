// @ts-check
/**
 * The Monstrous Manual's table extraction map for the `creatures` document:
 * what a monster's attributes change, how one gains Hit Dice, and what its age
 * does to it (MM pp. 349-353). Geometry and anchors only: every figure is read
 * from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/creatures.mjs` lays them out.
 */
import { trainingExtractions } from "./table-extractions-training.mjs";

/**
 * A generic run of label claims: each spec takes the next row whose label zone opens with a letter.
 * @param {{count: number}} run
 */
const lines = ({ count }) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z]", labelPattern: "labelText", optional: true }));

/** What every grid shares: small capitals and split runs joined. */
const GRID = { shape: "gridRows", book: "mm", locateBare: true, smallCaps: 1.5, labelGap: 1, joinGap: 1 };

/** A cell read as it is printed. */
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ at) => ({ key, ...at, pattern: "raw", row: true, joinGap: 1 });

/** Where each attack's column of the age table stands, left to right. */
const ATTACKS = Object.freeze([
  { x: 208, w: 16 }, { x: 225, w: 18 }, { x: 245, w: 18 }, { x: 266, w: 18 }, { x: 287, w: 22 }, { x: 313, w: 20 }, { x: 336, w: 20 }, { x: 360, w: 20 },
  { x: 384, w: 20 }, { x: 407, w: 20 }, { x: 431, w: 20 }, { x: 453, w: 20 }, { x: 475, w: 20 }, { x: 498, w: 20 }, { x: 522, w: 21 }, { x: 547, w: 23 },
]);
const attackCells = ATTACKS.map((at, i) => cell(`d${i + 1}`, at));

/** What the sections' sentences share. */
const PROSE = { shape: "proseValues", book: "mm", locateBare: true };
/** One figure: the group of an anchored clause, read by a take of the fixed library. */
const read = (/** @type {string} */ key, /** @type {string} */ findRe, take = "int") => ({ key, findRe, group: 1, take });

/** The Monstrous Manual's contribution for `creatures`, `{docId: {pages, tables}}`. */
export const creatureExtractions = {
  creatures: {
    pages: "MM 349-357",
    tables: {
      loadProse: {
        ...PROSE,
        printedPage: 349,
        locate: "maximum load is adjusted by its STR",
        column: { xMin: 325, xMax: 595, yMin: 180, yMax: 230 },
        values: [read("loadPart", "\\(normal load ?/ ?(\\d+)\\)\\. \\(most"), read("humanoidLoadPart", "humanoid creature.s maximum load .*?\\(normal load ?/ ?(\\d+)\\)")],
      },
      trickProse: {
        ...PROSE,
        printedPage: 349,
        locate: "number of tricks such a monster",
        column: { xMin: 325, xMax: 595, yMin: 450, yMax: 610 },
        values: [read("tricks", "is equal to (\\d+) plus the int"), read("trickLeast", "ranges from (\\d+) to"), read("trickMost", "ranges from \\d+ to (\\d+)"), read("speechFrom", "modifier of (\\d+) or more, it can")],
      },
      speedProse: {
        ...PROSE,
        printedPage: 350,
        locate: "Non-humanoid monsters have their speed",
        column: { xMin: 40, xMax: 300, yMin: 95, yMax: 175 },
        values: [read("speedFeet", "adjusted by (\\d+).{0,2} × dex bonus"), read("speedPer", "\\(speed/(\\d+)"), read("combatShare", "speed is adjusted by (.{3,12}) the exploration", "fractionWord"), read("miles", "con bonus × (\\d+) miles")],
      },
      startProse: {
        ...PROSE,
        printedPage: 350,
        locate: "A sapient monster begins with",
        column: { xMin: 300, xMax: 570, yMin: 220, yMax: 245 },
        values: [read("startClass", "as well as (\\w+) class", "wordInt"), read("startGeneral", "and (\\w+) general proficiency", "wordInt")],
      },
      agelessProse: {
        ...PROSE,
        printedPage: 350,
        locate: "Ageless Monsters",
        column: { xMin: 300, xMax: 570, yMin: 630, yMax: 665 },
        values: [{ key: "agelessYears", find: "will become available", take: "nounList", until: " years", span: 60 }],
      },
      sizeGrid: {
        ...GRID,
        printedPage: 352,
        locate: "Monster Size and Hit Dice",
        column: { xMin: 45, xMax: 296, yMin: 200, yMax: 262 },
        labelMaxX: 160,
        rows: lines({ count: 7 }),
        cellColumns: [cell("maximum", { x: 160, w: 60 })],
      },
      advanceProse: {
        ...PROSE,
        printedPage: 352,
        locate: "A monstrous henchman may advance",
        column: { xMin: 40, xMax: 300, yMin: 110, yMax: 162 },
        values: [read("xp", "requires ([\\d,]+) xp"), read("xpEach", "plus ([\\d,]+) xp per"), read("xpTimes", "xp required (\\w+) with each", "times"), read("roundOver", "greater than ([\\d,]+) xp"), read("roundTo", "to the nearest ([\\d,]+)")],
      },
      beyondProse: {
        ...PROSE,
        printedPage: 352,
        locate: "Monsters have a maximum Hit Dice",
        column: { xMin: 40, xMax: 300, yMin: 270, yMax: 330 },
        values: [read("sapientBeyond", "additional (\\d+) hit dice"), read("beyondHp", "a fixed (\\d+) hp per")],
      },
      gainProse: {
        ...PROSE,
        printedPage: 352,
        locate: "As a monster advances in Hit Dice",
        column: { xMin: 40, xMax: 300, yMin: 450, yMax: 612 },
        values: [
          read("throwPer", "attack throws improve by (\\w+) per", "wordInt"),
          read("acEvery", "point per (\\d+) hd"),
          read("acTimes", "or ([\\d.]+) × its starting", "num"),
          read("damage", "average of (\\d+) hp more"),
          read("tricksEach", "to learn (\\w+) additional", "wordInt"),
        ],
      },
      combatantProse: {
        ...PROSE,
        printedPage: 352,
        locate: "Noncombatant monsters that earn XP",
        column: { xMin: 300, xMax: 570, yMin: 600, yMax: 682 },
        values: [read("youngXp", "must earn ([\\d,]+) xp"), read("youngXpEach", "plus ([\\d,]+) xp per hit point"), read("hpPerDie", "immediately get \\+(\\d+) hit"), read("hpToDie", "each (\\d+) hit points gained")],
      },
      ageGrid: {
        ...GRID,
        printedPage: 353,
        locate: "Monster Age Adjustments and Damage Calculator",
        column: { xMin: 55, xMax: 590, yMin: 149, yMax: 214 },
        labelMaxX: 104,
        rows: lines({ count: 6 }),
        cellColumns: [cell("ac", { x: 105, w: 20 }), cell("speed", { x: 125, w: 20 }), cell("hd", { x: 146, w: 20 }), cell("load", { x: 167, w: 20 }), cell("damage", { x: 188, w: 19 }), ...attackCells],
      },
      averageGrid: {
        ...GRID,
        printedPage: 353,
        locate: "Monster Age Adjustments and Damage Calculator",
        column: { xMin: 188, xMax: 590, yMin: 138, yMax: 149 },
        labelMaxX: 207,
        rows: lines({ count: 1 }),
        cellColumns: attackCells,
      },
      agePerProse: {
        ...PROSE,
        printedPage: 353,
        locate: "Monster Age Adjustments and Damage Calculator",
        column: { xMin: 55, xMax: 590, yMin: 214, yMax: 228 },
        values: [read("ageSpeedPer", "per (\\d+)")],
      },
      ageProse: {
        ...PROSE,
        printedPage: 353,
        locate: "The following additional rules apply",
        column: { xMin: 68, xMax: 325, yMin: 340, yMax: 670 },
        values: [
          read("babySizes", "baby monsters are (\\w+) size", "wordInt"),
          read("juvenileSizes", "juvenile monsters are (\\w+) size", "wordInt"),
          read("perHitPoint", "as \\+/-([\\d.]+)", "num"),
          read("speedStep", "speed divisible by (\\d+)"),
          { key: "leastHd", findRe: "fewer than ([\\d/]+) hd have", group: 1, take: "printed" },
          read("leastHp", "hd have (\\d+) hp"),
          read("leastMorale", "hp and ml (-\\d+)", "signedInt"),
        ],
      },
      ageScoreProse: {
        ...PROSE,
        printedPage: 353,
        locate: "If you are using attributes for the monster",
        column: { xMin: 326, xMax: 595, yMin: 400, yMax: 440 },
        values: [read("scoreMost", "penalty \\((-\\d+),", "signedInt"), read("scoreMiddle", "penalty \\(-\\d+, (-\\d+),", "signedInt"), read("scoreLeast", "or (-\\d+)\\) for the age", "signedInt")],
      },
      ...trainingExtractions,
    },
  },
};
