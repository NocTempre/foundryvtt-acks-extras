/**
 * The Judges Journal's table extraction map for the `demand`, `formation`, `weather`,
 * `chargen` and `acks.classBuilder` documents that the shared extractions do
 * not hold. Anchors only: every figure is read from the Judge's own copy at import (docs/importer/PIPELINE.md),
 * and `formation-binding.mjs`, `weather-binding.mjs` and the classes feature's
 * `chargen-values.mjs` assemble them. A file here never imports another book's
 * folder or `table-extractions.mjs`.
 */

/**
 * The Judges Journal's one-pool options (JJ 387), in the order the page lists
 * them. Each is a row of two values, `nameN` (the heading's own word) and
 * `poolN` (the pool it rolls for every attribute); the extraction names neither the
 * options nor how many the page offers beyond the slots read here, and the
 * consumer's keys are the ordinals (`chargen-values.mjs`).
 */
const VARIANT_ANCHOR = "generating ([a-z ]+?) characters the players roll";
const variantRow = (n) => [
  { key: `name${n}`, findRe: VARIANT_ANCHOR, group: 1, take: "printed", occurrence: n },
  { key: `pool${n}`, findRe: `${VARIANT_ANCHOR} (\\d+d\\d+)`, group: 2, take: "dice", occurrence: n },
];
const VARIANT_POOLS = Object.freeze({
  shape: "proseValues",
  printedPage: 387,
  locate: "attribute generation methods",
  values: [1, 2, 3].flatMap(variantRow),
});

/** What may be done to scores once rolled (JJ 387): the bonus dice and the most a score may be, and the points given and gained in a trade with the least a score may be left at. */
const SCORE_CHANGES = Object.freeze({
  shape: "proseValues",
  printedPage: 387,
  locate: "attribute generation methods",
  values: [
    { key: "bonusPool", findRe: "rolls an additional (\\d+d\\d+)", group: 1, take: "dice" },
    { key: "cap", findRe: "remain capped at (\\d+)", group: 1, take: "int" },
    { key: "give", findRe: "(\\d+) attribute points can be sacrificed", group: 1, take: "int" },
    { key: "gain", findRe: "raise a key attribute (\\d+) point", group: 1, take: "int" },
    { key: "floor", findRe: "can be lowered below (\\d+)", group: 1, take: "int" },
  ],
});

/** The rows of a table labelled by their number alone, from 1 to each figure. */
const NUMBERED_ROWS = { six: 6, twelve: 12 };
const numbered = (/** @type {number} */ count) => Array.from({ length: count }, (_, i) => ({ key: String(i + 1), labelRe: `^${i + 1}$` }));

/** A people's page's printed list of powers, read as its run-in names out of one box of the page. */
const POWER_LIST = { shape: "proseValues", printedPage: 302, locate: "Halfling Value", values: [{ key: "powers", find: "", take: "runins", span: 4000 }] };

/** The figures of a cell cut at its spaces, one part per place, for a cell whose figures are told apart by where they stand. */
const placed = (/** @type {string} */ key, /** @type {string} */ places) => Array.from(places, (place) => ({ key: `${key}${place}`, pattern: "int" }));

/** Three monster levels' lists of wandering monsters side by side (JJ 37), keyed by level. */
const wanderingGrid = (/** @type {string[]} */ levels, /** @type {{yMin: number, yMax: number}} */ rows) => ({
  shape: "gridRows",
  printedPage: 37,
  locate: "Wandering Monsters by Level",
  column: { xMin: 40, xMax: 592, ...rows },
  labelMaxX: 98,
  rowTol: 4,
  joinGap: 1,
  rows: numbered(NUMBERED_ROWS.twelve),
  cellColumns: [{ x: 102 }, { x: 257 }, { x: 412 }].map(({ x }, i) => ({ key: levels[i], x, w: 148, pattern: "raw", row: true })),
});

/** The Judges Journal's contribution for the documents, `{docId: {pages?, tables}}`. */
export const tableExtractions = {
  "magicItems": {
    pages: "JJ 131",
    tables: {
      // The smallest market a spellcaster who makes magic items is found in.
      commissionProse: {
        shape: "proseValues",
        printedPage: 131,
        locate: "Commissioning Magic Items",
        values: [{ key: "smallestClass", find: "can generally only be found in Class I and", take: "roman", span: 16 }],
      },
    },
  },
  // What a terrain encounter's food is worth (JJ 63), and its spoilage and rough
  // going (JJ 66), for `transforms/terrain-finds.mjs`, with what country adds to
  // the roll for a plague's disease.
  "encounters": {
    tables: {
      foodFindProse: {
        shape: "proseValues",
        printedPage: 63,
        locate: "Valuable Terrain Encounters",
        // The passage stands left of the encounter table.
        column: { xMin: 325, xMax: 462 },
        values: [
          { key: "foodDice", findRe: "offers\\s+the\\s+party\\s+(\\d+d\\d+)", group: 1, take: "dice" },
          { key: "foodPounds", findRe: "offers\\s+the\\s+party\\s+\\d+d\\d+\\D{1,5}(\\d+)\\s+pounds", group: 1, take: "int" },
          { key: "foodPerDay", findRe: "(\\d+)\\s+pounds\\s+of\\s+rations\\s+are\\s+sufficient", group: 1, take: "int" },
        ],
      },
      // What lies on p. 64 (herbs, a vista) and p. 65 (a way around, enshrouding ground).
      restfulFindProse: {
        shape: "proseValues",
        printedPage: 64,
        locate: "Useful Herbs:",
        values: [
          { key: "vistaSight", findRe: "encounter\\s+distance\\s+are\\s+(doubled|tripled|halved)", group: 1, words: { doubled: 2, tripled: 3, halved: 0.5 } },
          { key: "herbDice", findRe: "there\\s+will\\s+be\\s+(\\d+d\\d+)\\s+lbs", group: 1, take: "dice" },
          { key: "herbTurnPounds", findRe: "takes\\s+1\\s+turn\\s+per\\s+(\\d+)\\s+lbs", group: 1, take: "int" },
        ],
      },
      obstacleProse: {
        shape: "proseValues",
        printedPage: 65,
        locate: "Enshrouding Terrain:",
        values: [
          { key: "shroudSight", findRe: "encounter\\s+distance\\s+are\\s+(doubled|tripled|halved)", group: 1, words: { doubled: 2, tripled: 3, halved: 0.5 } },
          { key: "challengeDice", findRe: "bypass\\s+the\\s+challenge,\\s+roll\\s+(\\d+d\\d+)", group: 1, take: "dice" },
          { key: "challengeHours", findRe: "bypass\\s+the\\s+challenge,\\s+roll\\s+\\d+d\\d+\\.\\s+on\\s+\\d+\\D{1,4}(\\d+)", group: 1, take: "int" },
        ],
      },
      stoppageProse: {
        shape: "proseValues",
        printedPage: 66,
        locate: "Rough Going:",
        values: [
          { key: "roughShare", findRe: "speeds\\s+are\\s+reduced\\s+by\\s+(\\S+)", group: 1, words: { "1/2": 0.5, "½": 0.5, "1⁄2": 0.5 } },
          { key: "hazardDice", findRe: "bypass\\s+the\\s+hazard,\\s+roll\\s+(\\d+d\\d+)", group: 1, take: "dice" },
          { key: "hazardHours", findRe: "bypass\\s+the\\s+hazard,\\s+roll\\s+\\d+d\\d+\\.\\s+on\\s+\\d+\\D{1,4}(\\d+)", group: 1, take: "int" },
          { key: "spoilDice", findRe: "expedition\\s+loses\\s+(\\d+d\\d+)", group: 1, take: "dice" },
          { key: "spoilPercent", findRe: "expedition\\s+loses\\s+\\d+d\\d+\\D{1,5}(\\d+)\\s*%", group: 1, take: "int" },
          { key: "plagueWet", findRe: "subtract\\s+(\\d+)\\s+if\\s+the\\s+party", group: 1, take: "int" },
          { key: "plagueOpen", findRe: "and\\s+add\\s+(\\d+)\\s+if\\s+the\\s+party", group: 1, take: "int" },
        ],
      },
      // The diseases (JJ 84), for `transforms/diseases.mjs`.
      diseasesRaw: {
        shape: "gridRows",
        printedPage: 84,
        locate: "Disease Type",
        column: { xMin: 40, xMax: 592, yMin: 648, yMax: 724 },
        labelMaxX: 88,
        rowTol: 4,
        joinGap: 1,
        rows: Array.from({ length: 12 }, (_, i) => ({ key: `r${i + 1}`, labelRe: "^\\d", labelPattern: "spreadBand", optional: true })),
        cellColumns: [
          { key: "name", x: 91, w: 95, pattern: "raw", row: true },
          { key: "save", x: 205, w: 35, pattern: "int", row: true },
          { key: "onset", x: 275, w: 50, row: true, split: { at: "\\s+", parts: [{ key: "onset", pattern: "raw" }, { key: "onsetUnit", pattern: "wagePeriod" }] } },
          { key: "lasts", x: 370, w: 55, row: true, split: { at: "\\s+", parts: [{ key: "lasts", pattern: "raw" }, { key: "lastsUnit", pattern: "wagePeriod" }] } },
          { key: "margin", x: 458, w: 85, pattern: "ageBand", row: true },
        ],
      },
    },
  },
  "formation": {
    pages: "JJ 238",
    tables: {
      // JJ ch. 8 Crude Traps (JJ 238): what a crude trap is worth to a finder, a
      // remover, an attack it makes and a save it grants. Finding and removing
      // share one figure in one clause, so one window answers for both.
      crudeTrapProse: {
        shape: "proseValues",
        printedPage: 238,
        locate: "Crude Traps",
        column: { xMin: 40, xMax: 592 },
        values: [
          { key: "findRemove", find: "characters gain a", take: "window", span: 14 },
          { key: "attack", find: "it attacks with a", take: "window", span: 14 },
          { key: "save", find: "target saves with a", take: "window", span: 14 },
        ],
      },
    },
  },
  "demand": {
    tables: {
      // Step 7A's roll, a die less another (JJ 201).
      baseRollProse: {
        shape: "proseValues",
        book: "jj",
        printedPage: 201,
        locate: "Randomly Determine Base Demand Modifiers",
        values: [
          { key: "die", findRe: "roll (?=\\d+ ?d ?\\d+ ?[-–−])", take: "rollFormula", span: 8 },
          { key: "lessDie", findRe: "roll \\d+ ?d ?\\d+ ?[-–−]", take: "rollFormula", span: 8 },
        ],
      },
      // How far a trade route draws a smaller market's demand, and that of two equals (JJ 203).
      tradeRouteProse: {
        shape: "proseValues",
        printedPage: 203,
        locate: "Determine Trade Routes",
        values: [
          { key: "smaller", find: "all of its demand modifiers shifted by", take: "int", span: 6 },
          { key: "equal", find: "each shifts each of its demand modifiers by", take: "int", span: 6 },
        ],
      },
    },
  },
  // Which monster level a dungeon level's encounter is drawn on (JJ 36), and each
  // monster level's list (JJ 37), for `transforms/wandering-monsters.mjs`.
  "delveEncounters": {
    pages: "JJ 37",
    tables: {
      monsterLevelsRaw: {
        shape: "gridRows",
        printedPage: 36,
        locate: "Dungeon Random Encounters",
        column: { xMin: 300, xMax: 592, yMin: 668, yMax: 738 },
        labelMaxX: 340,
        rowTol: 4,
        rows: numbered(NUMBERED_ROWS.six),
        cellColumns: [{ x: 346 }, { x: 375 }, { x: 407 }, { x: 438 }, { x: 472 }, { x: 506 }].map(({ x }, i) => ({ key: String(i + 1), x, w: 31, pattern: "raw", row: true })),
      },
      wanderingUpperRaw: wanderingGrid(["1", "2", "3"], { yMin: 108, yMax: 245 }),
      wanderingLowerRaw: wanderingGrid(["4", "5", "6"], { yMin: 269, yMax: 406 }),
    },
  },
  "weather": {
    tables: {
      // The optional weather-fronts rule (JJ 39): one window opened on its
      // label, from which the binding reads how far a day's result drifts and
      // which unmodified results it leaves alone.
      frontsProse: {
        shape: "proseValues",
        printedPage: 39,
        locate: "Weather Fronts",
        values: [
          { key: "rule", find: "weather fronts:", take: "window", span: 200 },
        ],
      },
    },
  },
  "chargen": {
    pages: "JJ 387",
    tables: { variants: VARIANT_POOLS, scoreChanges: SCORE_CHANGES },
  },
  // The class builder's racial ladder the shared extractions leave out, read as
  // the elf's and the dwarf's are (JJ 302).
  "acks.classBuilder": {
    pages: "JJ 306",
    tables: {
      halflingRaw: {
        shape: "gridRows",
        printedPage: 302,
        locate: "Halfling Value",
        column: { xMin: 40, xMax: 295 },
        labelMaxX: 100,
        rowTol: 4,
        minCells: 2,
        cellColumns: [
          { key: "label", x: 130, w: 100, row: true, pattern: "raw" },
          { key: "cost", x: 235, w: 45, row: true, pattern: "int" },
        ],
        rows: ["4", "3", "2", "1", "0"].map((n) => ({ key: n, labelRe: `^${n}$` })),
      },
      // What every class of the people is given at value 0, a list the page sets
      // over both columns; its attribute floor, how far its hit die falls and the
      // build points it may not spend.
      halflingPowers: { ...POWER_LIST, column: { xMin: 40, xMax: 295 }, yMin: 600, yMax: 745 },
      halflingPowersMore: { ...POWER_LIST, column: { xMin: 300, xMax: 592 }, yMin: 80, yMax: 470 },
      halflingLimits: {
        shape: "proseValues",
        printedPage: 302,
        locate: "Halfling Value",
        // Verso page: the right print column starts at x≈299.
        colSplit: 295,
        values: [
          { key: "dex", find: "require a minimum dexterity", take: "int", span: 12 },
          { key: "dieSmaller", find: "in addition, they roll", take: "wordInt", span: 6 },
          { key: "dieLeast", findRe: "(?:becomes d\\d+;\\s*d\\d+\\s*){2}becomes d(\\d+)", group: 1, take: "int" },
          { key: "fightingMost", findRe: "cannot allocate more than (\\d+) points to fighting", group: 1, take: "int" },
          { key: "noPoints", findRe: "may not allocate points to the ([a-z]+) value", group: 1, take: "printed" },
        ],
      },
      // The fourth people's floor is one figure for every attribute, and its
      // racial value stands in for the divine one (JJ 303).
      people1Limits: {
        shape: "proseValues",
        printedPage: 303,
        locate: "substitute for it",
        colSplit: 320,
        values: [
          { key: "every", find: "classes require a minimum", take: "int", span: 12 },
          { key: "standsFor", findRe: "never allocate build points to the (divine)", group: 1, take: "printed" },
        ],
      },
      // The spells a racial value adds past the whole arcane progression: how much more
      // each combined value gives, in percent (JJ 301).
      arcaneBoost: {
        shape: "proseValues",
        printedPage: 301,
        locate: "stack with points",
        colSplit: 320,
        values: ["5", "6", "7", "8"].map((n) => ({ key: `v${n}`, findRe: `arcane \\+ \\w+ ${n}:[^%]{0,220}?increased by (\\d+)\\s*%`, group: 1, take: "int" })),
      },
      // Custom Power Trade-Offs (JJ 306): each line gives up picks at one level
      // for picks at others. A cell is cut at its spaces, and a figure is known by
      // its place in the cell; what is no figure there reads null.
      powerTradesRaw: {
        shape: "gridRows",
        printedPage: 306,
        locate: "Custom Power Trade Offs",
        column: { xMin: 40, xMax: 295, yMin: 420, yMax: 660 },
        labelMaxX: 40,
        rowTol: 4,
        rows: Array.from({ length: 30 }, (_, i) => ({ key: `t${i + 1}`, unlabelled: true, optional: true })),
        cellColumns: [
          { key: "spend", x: 49, w: 80, row: true, split: { at: "\\s+", parts: placed("spend", "0123") } },
          { key: "gain", x: 132, w: 160, row: true, split: { at: "\\s+", parts: placed("gain", "012345678") } },
        ],
      },
      // The magic items a class may use, and its key attributes: the value from
      // which a category counts (JJ 297).
      categoryAccess: {
        shape: "proseValues",
        printedPage: 297,
        locate: "Magical Items",
        values: [
          { key: "itemsFrom", find: "class category with a value of at least", take: "int", span: 6 },
          { key: "keysFrom", find: "in which a value of at least", take: "int", span: 6 },
        ],
      },
      // The power one stronghold brings with it, and when (JJ 298).
      strongholdPower: {
        shape: "proseValues",
        printedPage: 298,
        locate: "Custom Class Strongholds and Followers",
        values: [
          { key: "stronghold", findRe: "selects (\\w+) as its stronghold type receives\\b.{0,6}? a bonus custom power at", group: 1, take: "printed" },
          { key: "atLevel", find: "a bonus custom power at", take: "int", span: 8 },
        ],
      },
      // Strongholds and followers a custom class qualifies for (JJ 298). A
      // follower cell runs over two lines; the minimum is a category's value,
      // or two of them.
      strongholdsRaw: {
        shape: "gridRows",
        printedPage: 298,
        locate: "Custom Class Strongholds and Followers",
        column: { xMin: 45, xMax: 592, yMin: 565, yMax: 740 },
        labelMaxX: 196,
        rowTol: 4,
        joinGap: 1,
        labelGap: 1,
        smallCaps: true,
        keyByLabel: true,
        rawLabel: true,
        wrapRows: true,
        rows: Array.from({ length: 12 }, (_, i) => ({ key: `s${i + 1}`, labelRe: "^\\D+$", optional: true })),
        cellColumns: [
          { key: "minimum", x: 199, w: 60, row: true, pattern: "int" },
          { key: "followers", x: 262, w: 145, row: true, pattern: "raw" },
          { key: "requires", x: 408, w: 140, row: true, split: { at: "\\s+", parts: [{ key: "need1", pattern: "raw" }, { key: "need1Word", pattern: "raw" }, { key: "from1", pattern: "int" }, { key: "need2", pattern: "raw" }, { key: "need2Word", pattern: "raw" }, { key: "from2", pattern: "int" }] } },
        ],
      },
    },
  },
};
