// @ts-check
/**
 * The Judges Journal's table extraction map for the `buildings` document: what a
 * settlement's building is, who is in it, how it is built and what it holds
 * (JJ pp. 223-232). Geometry and anchors only: every band, chance, die and name
 * is read from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/buildings.mjs` lays them out. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */

/**
 * A generic run of label claims: each spec takes the next row whose label zone holds text.
 * @param {{count: number}} run
 */
const lines = ({ count }) => Array.from({ length: count }, (_, i) => ({ key: `row${i + 1}`, labelRe: "\\S", labelPattern: "labelText", optional: true }));

/** What every grid shares: small capitals and split runs joined, cells wrapped over lines, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1, wrapRows: true };

/** A cell read as it is printed. */
const cell = (/** @type {string} */ key, /** @type {{x: number, w: number}} */ { x, w }) => ({ key, x, w, pattern: "raw", row: true });

/** What the section's sentences share. */
const PROSE = { shape: "proseValues", locateBare: true };
const int = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "int" });
const printed = (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group: 1, take: "printed" });

/** One of the lists a throw picks a calling from: a band, the calling, and what the page adds to it. */
const calling = (/** @type {string} */ locate, /** @type {{page: number, count: number, xMin: number, xMax: number, yMin: number, yMax: number, labelMaxX: number, name: {x: number, w: number}, note?: {x: number, w: number}}} */ { page, count, xMin, xMax, yMin, yMax, labelMaxX, name, note }) => ({
  ...GRID,
  printedPage: page,
  locate,
  column: { xMin, xMax, yMin, yMax },
  labelMaxX,
  rows: lines({ count }),
  cellColumns: [cell("name", name), ...(note ? [cell("note", note)] : [])],
});

/** The two tables of a building's make, which share their columns. */
const style = (/** @type {string} */ locate, /** @type {{count: number, yMin: number, yMax: number}} */ { count, yMin, yMax }) => ({
  ...GRID,
  printedPage: 232,
  locate,
  column: { xMin: 45, xMax: 548, yMin, yMax },
  labelMaxX: 380,
  rows: lines({ count }),
  cellColumns: [cell("lower", { x: 381, w: 41 }), cell("middle", { x: 422, w: 41 }), cell("upper", { x: 463, w: 40 }), cell("official", { x: 503, w: 44 })],
});

/** The Judges Journal's contribution for `buildings`, `{docId: {pages, tables}}`. */
export const buildingExtractions = {
  buildings: {
    pages: "JJ 223-224, 226-232",
    tables: {
      typeGrid: {
        ...GRID,
        printedPage: 223,
        locate: "Building Type by Size",
        column: { xMin: 72, xMax: 560, yMin: 594, yMax: 760 },
        labelMaxX: 180,
        rows: lines({ count: 15 }),
        cellColumns: [cell("small", { x: 185, w: 60 }), cell("medium", { x: 285, w: 60 }), cell("large", { x: 385, w: 60 }), cell("huge", { x: 485, w: 60 })],
      },
      sizeProse: { ...PROSE, printedPage: 223, locate: "Building Size", values: [
        int("medium", "about (\\d+)% of buildings should be"),
        int("small", "medium, (\\d+)% small"),
        int("large", "small, (\\d+)% large"),
        int("huge", "large, and (\\d+)% huge"),
        int("splitMedium", "medium buildings have a (\\d+)% chance"),
        printed("splitMediumDice", "medium buildings have a \\d+% chance to be sub-\\s*divided into \\d+ \\((\\d+d\\d+)\\)"),
        int("splitLarge", "large buildings have a (\\d+)% chance"),
        printed("splitLargeDice", "large buildings have a \\d+% chance to be sub-\\s*divided into \\d+ \\((\\d+d\\d+)\\)"),
        int("splitHuge", "huge buildings have a (\\d+)% chance"),
        printed("splitHugeDice", "huge buildings have a \\d+% chance to be sub-\\s*divided into \\d+ \\((\\d+d\\d+)\\)"),
      ] },
      shopProse: { ...PROSE, printedPage: 224, locate: "Shops and Manufactories", values: [
        printed("shopDie", "roll (\\d+d\\d+)\\. on \\d+-\\d+, the shop is a merchant"),
        int("storeTo", "on \\d+-(\\d+), the shop is a merchant"),
      ] },
      depotGrid: {
        ...GRID,
        printedPage: 224,
        locate: "Depot Merchandise",
        column: { xMin: 306, xMax: 548, yMin: 680, yMax: 724 },
        labelMaxX: 345,
        rows: lines({ count: 4 }),
        cellColumns: [cell("kinds", { x: 360, w: 45 }), cell("goods", { x: 408, w: 70 }), cell("workers", { x: 482, w: 60 })],
      },
      showGrid: {
        ...GRID,
        printedPage: 226,
        locate: "Tavern Entertainment",
        column: { xMin: 48, xMax: 545, yMin: 490, yMax: 742 },
        labelMaxX: 95,
        rows: lines({ count: 20 }),
        cellColumns: [cell("name", { x: 100, w: 355 }), cell("patrons", { x: 470, w: 70 })],
      },
      penProse: { ...PROSE, printedPage: 227, locate: "Stables/Pens", values: [
        printed("die", "roll (\\d+d\\d+) or choose"),
        ...[{ key: "coop" }, { key: "kennel" }, { key: "sty" }, { key: "hutch" }, { key: "shed" }, { key: "stable" }].flatMap(({ key }) => [
          printed(`${key}Band`, `on (?:a |an )?(\\d+(?:-\\d+)?), it.s a ${key} with`),
          printed(`${key}Holds`, `it.s a ${key} with (\\d+d\\d+ [a-z]+)`),
        ]),
      ] },
      occupantGrid: {
        ...GRID,
        printedPage: 228,
        locate: "Standard Occupant by Building Type",
        column: { xMin: 45, xMax: 570, yMin: 330, yMax: 728 },
        labelMaxX: 132,
        rows: lines({ count: 32 }),
        cellColumns: [cell("occupants", { x: 134, w: 436 })],
      },
      // A shop's line names its people twice, as a store and as a workshop: the first line's own figure opens the run.
      tradeProse: { ...PROSE, printedPage: 228, locate: "Standard Occupant by Building Type", column: { xMin: 134, xMax: 570, yMin: 330, yMax: 728 }, values: [
        printed("smallStore", "(\\d+ [^()\\d]*\\(store\\)) or "),
        printed("smallWorkshop", "\\(store\\) or ([^()]*\\(workshop\\))"),
        printed("mediumStore", "\\(workshop\\) ([^()]*\\(store\\)) or "),
        printed("mediumWorkshop", "\\(workshop\\) [^()]*\\(store\\) or ([^()]*\\(workshop\\))"),
        printed("largeStore", "\\(workshop\\) [^()]*\\(store\\) or [^()]*\\(workshop\\) (.*?\\(store\\)) or "),
        printed("largeWorkshop", "\\(workshop\\) [^()]*\\(store\\) or [^()]*\\(workshop\\) .*?\\(store\\) or ([^()]*\\(workshop\\))"),
      ] },
      randomGrid: {
        ...GRID,
        printedPage: 229,
        locate: "Random Occupant by Building Type",
        column: { xMin: 72, xMax: 575, yMin: 118, yMax: 332 },
        labelMaxX: 160,
        rows: lines({ count: 19 }),
        cellColumns: [cell("smallCot", { x: 160, w: 34 }), cell("mediumCot", { x: 195, w: 38 }), cell("mediumTownhouse", { x: 234, w: 51 }), cell("largeTownhouse", { x: 286, w: 48 }), cell("street", { x: 336, w: 44 }), cell("note", { x: 494, w: 80 })],
      },
      labourGrid: calling("Laborer Occupation", { page: 229, count: 20, xMin: 72, xMax: 300, yMin: 380, yMax: 604, labelMaxX: 116, name: { x: 118, w: 105 } }),
      hostelGrid: calling("Hosteller Occupation", { page: 229, count: 4, xMin: 72, xMax: 305, yMin: 660, yMax: 702, labelMaxX: 116, name: { x: 118, w: 78 }, note: { x: 198, w: 106 } }),
      specialistGrid: calling("Special Occupation", { page: 229, count: 30, xMin: 325, xMax: 575, yMin: 380, yMax: 704, labelMaxX: 362, name: { x: 364, w: 94 }, note: { x: 459, w: 114 } }),
      mercenaryGrid: calling("Mercenary Occupation", { page: 230, count: 10, xMin: 40, xMax: 154, yMin: 130, yMax: 240, labelMaxX: 78, name: { x: 80, w: 74 } }),
      entertainerGrid: calling("Entertainer Occupation", { page: 230, count: 10, xMin: 160, xMax: 288, yMin: 130, yMax: 240, labelMaxX: 200, name: { x: 203, w: 84 } }),
      ecclesiasticGrid: calling("Minor Ecclesiastic Occupation", { page: 230, count: 10, xMin: 292, xMax: 424, yMin: 130, yMax: 240, labelMaxX: 334, name: { x: 336, w: 88 } }),
      magicianGrid: calling("Minor Magician Occupation", { page: 230, count: 10, xMin: 428, xMax: 565, yMin: 130, yMax: 240, labelMaxX: 470, name: { x: 472, w: 92 } }),
      classGrid: {
        ...GRID,
        printedPage: 230,
        locate: "NPC Class",
        column: { xMin: 45, xMax: 545, yMin: 330, yMax: 418 },
        labelMaxX: 100,
        rows: lines({ count: 8 }),
        cellColumns: [cell("mage", { x: 104, w: 94 }), cell("thief", { x: 200, w: 72 }), cell("crusader", { x: 273, w: 82 }), cell("fighter", { x: 356, w: 84 }), cell("explorer", { x: 441, w: 50 }), cell("venturer", { x: 492, w: 52 })],
      },
      levelGrid: {
        ...GRID,
        printedPage: 230,
        locate: "NPC Level",
        column: { xMin: 45, xMax: 545, yMin: 470, yMax: 478 },
        labelMaxX: 100,
        rows: lines({ count: 1 }),
        cellColumns: [{ x: 104 }, { x: 170 }, { x: 232 }, { x: 296 }, { x: 358 }, { x: 424 }, { x: 488 }].map(({ x }, i) => cell(`level${i + 1}`, { x, w: 56 })),
      },
      merchantGrid: calling("Merchant Occupation", { page: 230, count: 19, xMin: 45, xMax: 560, yMin: 518, yMax: 732, labelMaxX: 95, name: { x: 97, w: 96 }, note: { x: 195, w: 364 } }),
      artisanGrid: calling("Artisan Occupation", { page: 231, count: 45, xMin: 72, xMax: 575, yMin: 110, yMax: 618, labelMaxX: 122, name: { x: 124, w: 96 }, note: { x: 222, w: 352 } }),
      wallGrid: style("Exterior Walls", { count: 14, yMin: 135, yMax: 292 }),
      roofGrid: style("Exterior Roof and Interior Floor and Walls", { count: 7, yMin: 355, yMax: 436 }),
      styleProse: { ...PROSE, printedPage: 232, locate: "Building Style", values: [
        int("largeBonus", "add \\+(\\d+) for large villas"),
        int("hugeBonus", "and \\+(\\d+) for huge villas"),
      ] },
      treasureProse: { ...PROSE, printedPage: 232, locate: "Building Treasure", values: [
        printed("coinFactor", "coin equal to (\\d+(?:\\.\\d+)?) × the wages"),
        printed("goodsDie", "value of equal to (\\d+d\\d+) × earnings"),
      ] },
    },
  },
};
