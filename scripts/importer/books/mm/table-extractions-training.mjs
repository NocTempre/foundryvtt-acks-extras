// @ts-check
/**
 * The Monstrous Manual's table extraction map for how a creature is tamed and
 * trained (MM pp. 354-357), the `creatures` document's other half. Geometry and
 * anchors only: every figure, every trick and every race is read from the
 * Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/creatures.mjs` lays them out.
 */

const PROSE = { shape: "proseValues", book: "mm", locateBare: true };
const read = (/** @type {string} */ key, /** @type {string} */ findRe, take = "int") => ({ key, findRe, group: 1, take });
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ at) => ({ key, ...at, pattern: "raw", row: true, joinGap: 1 });
const lines = (/** @type {{count: number}} */ { count }) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z]", labelPattern: "labelText", optional: true }));

/** One role's paragraph: what it counts as, and how many a hand that knows it and one that does not can control. */
const role = (/** @type {{printedPage: number, locate: string, column: object}} */ at, /** @type {string} */ tricks, able = "", unable = "", take = "wordInt") => ({
  ...PROSE,
  ...at,
  values: [read("tricks", tricks, "wordInt"), ...(able ? [read("able", able, take)] : []), ...(unable ? [read("unable", unable, take)] : [])],
});
const [LEFT_355, RIGHT_355, LEFT_356] = [{ xMin: 68, xMax: 325 }, { xMin: 326, xMax: 595 }, { xMin: 40, xMax: 300 }];

/** The tables of the taming and the training, by id. */
export const trainingExtractions = {
  periodProse: {
    ...PROSE,
    printedPage: 354,
    locate: "The training period assumes",
    column: { xMin: 40, xMax: 300, yMin: 560, yMax: 650 },
    values: [read("domesticTame", "increased (\\d+) ?× ?for taming"), read("domesticTrick", "for taming and (\\d+) ?×"), read("wildTame", "increased to (\\d+) ?× ?taming"), read("wildTrick", "increased to \\d+ ?× ?taming and (\\d+) ?×")],
  },
  laterProse: {
    ...PROSE,
    printedPage: 354,
    locate: "Each monster has a training period",
    column: { xMin: 40, xMax: 300, yMin: 360, yMax: 480 },
    values: [read("laterShare", "taught in (\\w+) a training", "fractionWord")],
  },
  limitProse: {
    ...PROSE,
    printedPage: 354,
    locate: "Normally, a monster can be taught",
    column: { xMin: 301, xMax: 590, yMin: 75, yMax: 170 },
    values: [{ key: "trickDice", findRe: "maximum of (\\d+d\\d+) different", group: 1, take: "printed" }],
  },
  trainerProse: {
    ...PROSE,
    printedPage: 354,
    locate: "Taming and training monsters requires",
    column: { xMin: 301, xMax: 590, yMin: 300, yMax: 490 },
    values: [
      read("rankDomestic", "with (\\w+) rank of", "wordInt"),
      read("rankWild", "with (\\w+) ranks, he can train wild", "wordInt"),
      read("rankDire", "with (\\w+) ranks, he can train dire", "wordInt"),
      read("rankMonstrous", "with (\\w+) ranks, he can train monstrosities", "wordInt"),
      read("atOnce", "manage up to (\\w+) creatures", "wordInt"),
      read("aloneTricks", "tricks is increased by (\\w+)", "wordInt"),
      read("approachBonus", "gains a \\+(\\d+) bonus"),
    ],
  },
  trickList: {
    ...PROSE,
    printedPage: 355,
    locate: "Tricks are tasks",
    column: { ...LEFT_355, yMin: 175, yMax: 618 },
    values: [{ key: "tricksKnown", find: "", take: "runins", span: 4000 }],
  },
  handProse: {
    ...PROSE,
    printedPage: 355,
    locate: "A tamed and trained monster",
    column: { ...LEFT_355, yMin: 620, yMax: 690 },
    values: [read("handOne", "only safely control (\\w+) monster", "wordInt")],
  },
  roleProse1: role({ printedPage: 355, locate: "Drovers are trained", column: { ...RIGHT_355, yMin: 440, yMax: 505 } }, "counts as (\\w+) tricks?", "control up to (\\w+) droving", "can control only (\\w+)\\."),
  roleProse2: role({ printedPage: 355, locate: "Guards are trained", column: { ...RIGHT_355, yMin: 510, yMax: 655 } }, "equivalent to learning (\\w+) tricks?", "control up to (\\d+) guard creatures\\. an", "control up to (\\d+) guard creatures, if", "int"),
  roleProse3: role({ printedPage: 355, locate: "Hunters are trained", column: { ...RIGHT_355, yMin: 660, yMax: 745 } }, "learning only (\\w+) tricks?", "control only (\\w+) hunter", "can control only (\\w+)\\. hunter"),
  roleProse4: role({ printedPage: 356, locate: "Livestock is trained", column: { ...LEFT_356, yMin: 80, yMax: 185 } }, "counts as learning (\\w+) trick", "", "control only (\\w+) livestock"),
  roleProse5: role({ printedPage: 356, locate: "Mounts are trained", column: { ...LEFT_356, yMin: 190, yMax: 375 } }, "counts as (\\w+) tricks?", "control up to (\\w+) mounts"),
  roleProse6: role({ printedPage: 356, locate: "War mounts are trained", column: { ...LEFT_356, yMin: 380, yMax: 555 } }, "counting as (\\w+) tricks?"),
  roleProse7: role({ printedPage: 356, locate: "Work beasts are trained", column: { ...LEFT_356, yMin: 560, yMax: 635 } }, "work beast counts as (\\w+) tricks?", "control (\\w+) work beasts", "can control only (\\w+)\\."),
  spiritProse: {
    ...PROSE,
    printedPage: 355,
    locate: "Guards are trained",
    column: { ...RIGHT_355, yMin: 510, yMax: 655 },
    values: [read("spirit", "morale score \\(ml\\) by (\\d+)"), read("spiritMost", "to a maximum of \\+(\\d+)")],
  },
  meetProse: {
    ...PROSE,
    printedPage: 357,
    locate: "To determine how a tame",
    column: { xMin: 40, xMax: 250, yMin: 180, yMax: 282 },
    values: [read("meetBonus", "apply a \\+(\\d+) bonus"), read("meetTarget", "roll is (\\d+) or higher")],
  },
  bondProse: {
    ...PROSE,
    printedPage: 357,
    locate: "When a trainer has an affinity",
    column: { xMin: 40, xMax: 250, yMin: 480, yMax: 532 },
    values: [read("bondTricks", "teaching it (\\w+) tricks", "wordInt")],
  },
  estrangedProse: {
    ...PROSE,
    printedPage: 357,
    locate: "When a trainer has no affinity",
    column: { xMin: 68, xMax: 325, yMin: 690, yMax: 740 },
    values: [read("estrangedTimes", "period is (\\w+) for all", "times"), read("estrangedSpirit", "is reduced by (\\d+) points")],
  },
  raceGrid: {
    shape: "gridRows",
    book: "mm",
    locateBare: true,
    smallCaps: 1.5,
    labelGap: 1,
    joinGap: 1,
    printedPage: 357,
    locate: "Monster Taming and Training by Race",
    column: { xMin: 250, xMax: 595, yMin: 103, yMax: 524 },
    labelMaxX: 327,
    rows: lines({ count: 40 }),
    cellColumns: [cell("bond", { x: 327, w: 143 }), cell("estranged", { x: 470, w: 125 })],
  },
};
