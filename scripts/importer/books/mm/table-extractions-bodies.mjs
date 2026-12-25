// @ts-check
/**
 * The Monstrous Manual's table extraction map for a fallen creature's mundane
 * parts and for what makes a special one worth less or more (MM pp. 366-372):
 * the `harvest` document's second half, beside `table-extractions-harvest.mjs`.
 * Geometry and anchors only: every name and figure is read from the Judge's own
 * copy at import (docs/importer/PIPELINE.md), and `transforms/bodies.mjs` lays
 * them out.
 */

/**
 * A generic run of label claims: each spec takes the next row whose label zone opens with a letter.
 * @param {{count: number}} run
 */
const lines = ({ count }) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z]", labelPattern: "labelText", optional: true }));

/** What every grid shares: small capitals and split runs joined, and the label kept as printed. */
const GRID = { shape: "gridRows", book: "mm", locateBare: true, smallCaps: 1.5, labelGap: 1, joinGap: 1, rawLabel: true };

/** A cell read by a pattern of the fixed library. */
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ at, pattern = "raw") => ({ key, ...at, pattern, row: true, joinGap: 1 });

/** What the sections' sentences share. */
const PROSE = { shape: "proseValues", book: "mm", locateBare: true };
/** One figure: the group of an anchored clause, read by a take of the fixed library. */
const read = (/** @type {string} */ key, /** @type {string} */ findRe, take = "int") => ({ key, findRe, group: 1, take });

/** The body-parts extractions, `{tableId: extraction}`, joined to the `harvest` document. */
export const bodyExtractions = {
  hornGrid: {
    ...GRID,
    printedPage: 366,
    locate: "Antlers, Horns and Tusks",
    column: { xMin: 45, xMax: 590, yMin: 334, yMax: 712 },
    labelMaxX: 190,
    rows: lines({ count: 40 }),
    cellColumns: [cell("count", { x: 194, w: 60 }), cell("rate", { x: 262, w: 80 }, "raw"), cell("worth", { x: 350, w: 90 })],
  },
  featherGrid: {
    ...GRID,
    printedPage: 367,
    locate: "Feathers and Plumage",
    column: { xMin: 190, xMax: 590, yMin: 515, yMax: 732 },
    labelMaxX: 262,
    rows: lines({ count: 24 }),
    cellColumns: [cell("count", { x: 263, w: 42 }), cell("perStone", { x: 350, w: 45 }, "int"), cell("worth", { x: 398, w: 48 })],
  },
  furGrid: {
    ...GRID,
    printedPage: 369,
    locate: "Foe Fur",
    column: { xMin: 72, xMax: 320, yMin: 108, yMax: 540 },
    labelMaxX: 205,
    rows: lines({ count: 44 }),
    cellColumns: [cell("stone", { x: 210, w: 50 }), cell("worth", { x: 285, w: 35 }, "num")],
  },
  hideGrid: {
    ...GRID,
    printedPage: 369,
    locate: "Monster Armored Hide",
    column: { xMin: 326, xMax: 592, yMin: 198, yMax: 484 },
    labelMaxX: 430,
    rows: lines({ count: 32 }),
    cellColumns: [cell("stone", { x: 460, w: 50 }), cell("worth", { x: 535, w: 50 }, "num")],
  },
  dressGrid: {
    ...GRID,
    printedPage: 368,
    locate: "Skinning, Fleshing, and Butchering",
    column: { xMin: 45, xMax: 590, yMin: 108, yMax: 132 },
    labelMaxX: 140,
    rows: lines({ count: 2 }),
    cellColumns: [cell("poundsPerTurn", { x: 144, w: 105 }, "int"), cell("stonePerPound", { x: 308, w: 120 }, "num"), cell("gpPerStone", { x: 440, w: 100 }, "num")],
  },
  goodsGrid: {
    ...GRID,
    printedPage: 368,
    locate: "Pelt Goods",
    column: { xMin: 250, xMax: 590, yMin: 168, yMax: 215 },
    labelMaxX: 284,
    rows: lines({ count: 6 }),
    cellColumns: [cell("worth", { x: 285, w: 80 }), cell("weight", { x: 366, w: 60 }), cell("pelts", { x: 430, w: 140 })],
  },
  hornProse: {
    ...PROSE,
    printedPage: 367,
    locate: "Horns must be captured intact",
    column: { xMin: 70, xMax: 320 },
    values: [
      read("hornRounds", "horns in (\\w+) rounds? per stone", "wordInt"),
      read("hornTurns", "requires (\\d+) turns? \\([^)]*\\) per stone"),
      { key: "hornTrades", find: "properly preparing a horn requires", take: "nounList", until: " proficiency", span: 80 },
    ],
  },
  clawProse: {
    ...PROSE,
    printedPage: 367,
    locate: "Claws, Fangs, Stingers,",
    column: { xMin: 70, xMax: 190, yMin: 470, yMax: 612 },
    values: [
      read("clawScore", "str of (\\d+) or more"),
      read("clawGp", "stone per (\\d+) ?gp"),
      read("clawTurns", "requires (\\w+) turns? and no special", "wordInt"),
    ],
  },
  featherProse: {
    ...PROSE,
    printedPage: 367,
    locate: "Feathers and Plumage",
    column: { xMin: 325, xMax: 595 },
    values: [read("featherTurns", "feathers takes (\\d+) turns? per stone")],
  },
  peltProse: {
    ...PROSE,
    printedPage: 368,
    locate: "Pelts and Meats",
    column: { xMin: 40, xMax: 299, yMin: 225 },
    values: [
      { key: "trades", find: "of the following proficiencies in order to properly prepare animal products:", take: "nounList", until: "\\. if not", span: 160 },
      read("untrainedTimes", "each process is (\\w+)", "times"),
      read("untrainedShare", "as long and yield (\\w+) the value", "fractionWord"),
      read("hireSp", "rate of (\\d+) ?sp per"),
      read("hireHours", "sp per (\\d+) hours"),
    ],
  },
  damagedProse: {
    ...PROSE,
    printedPage: 368,
    locate: "Damaged fur pelts",
    column: { xMin: 300, xMax: 595 },
    values: [read("damagedGp", "damaged fur pelts are worth just (\\d+) ?gp per stone")],
  },
  youngProse: {
    ...PROSE,
    printedPage: 369,
    locate: "Pelts and Meats",
    column: { xMin: 325, xMax: 595, yMin: 500 },
    values: [
      read("baby", "meat worth (\\d+)%"),
      read("juvenile", "meat worth \\d+%, (\\d+)%"),
      read("adolescent", "meat worth \\d+%, \\d+%, and (\\d+)%"),
      read("highFrom", "cha are (\\d+)-\\d+, add"),
      read("highTo", "cha are \\d+-(\\d+), add"),
      read("highPct", "cha are \\d+-\\d+, add (\\d+)%"),
      read("higherFrom", "%[^%]*?cha are (\\d+)-\\d+, add \\d+% to the value\\. if str, con, or cha are \\d+,"),
      read("higherTo", "cha are \\d+-(\\d+), add \\d+% to the value\\. if str, con, or cha are \\d+,"),
      read("higherPct", "cha are \\d+-\\d+, add (\\d+)% to the value\\. if str, con, or cha are \\d+,"),
      read("highestFrom", "cha are (\\d+), add"),
      read("highestPct", "cha are \\d+, add (\\d+)%"),
    ],
  },
  weakProse: {
    ...PROSE,
    printedPage: 370,
    locate: "Monsters with low STR",
    column: { xMin: 40, xMax: 300, yMax: 140 },
    values: [
      read("lowestTo", "cha are (\\d+), reduce"),
      read("lowestPct", "cha are \\d+, reduce [a-z ’']*? by (\\d+)%"),
      read("lowerFrom", "cha are (\\d+)-\\d+, reduce [a-z ’']*? by \\d+%\\. if"),
      read("lowerTo", "cha are \\d+-(\\d+), reduce [a-z ’']*? by \\d+%\\. if"),
      read("lowerPct", "cha are \\d+-\\d+, reduce [a-z ’']*? by (\\d+)%\\. if"),
      read("lowFrom", "cha are (\\d+)-\\d+, reduce [a-z ’']*? by \\d+%\\. the"),
      read("lowTo", "cha are \\d+-(\\d+), reduce [a-z ’']*? by \\d+%\\. the"),
      read("lowPct", "cha are \\d+-\\d+, reduce [a-z ’']*? by (\\d+)%\\. the"),
    ],
  },
  specialProse: {
    ...PROSE,
    printedPage: 372,
    locate: "Ordinary Animals",
    values: [
      read("ordinaryModifiers", "total ability modifiers of \\+(\\d+) or more"),
    ],
  },
  greatProse: {
    ...PROSE,
    printedPage: 373,
    locate: "Number of Special Components",
    column: { xMin: 70, xMax: 320 },
    values: [
      read("least", "assigned a minimum of (\\w+) special component", "wordInt"),
      read("fierceHitDice", "has at least (\\d+) hd and"),
      read("fierceAttacks", "hd and (\\w+) or more attacks", "wordInt"),
    ],
  },
  weakestProse: {
    ...PROSE,
    printedPage: 372,
    locate: "Young and Weak Monsters",
    column: { xMin: 300, xMax: 595, yMin: 620 },
    values: [read("weakestHitDice", "monsters with [a-z ]{4,8} than (\\d+/\\d+) hd", "text")],
  },
};
