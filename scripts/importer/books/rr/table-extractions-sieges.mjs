// @ts-check
/**
 * The Revised Rulebook's table extraction map for the `sieges` document: what a
 * stronghold holds, what wears it down, the throws of an assault and how long a
 * siege lasts (RR pp. 473-485). Geometry and anchors only: every figure is read
 * from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/sieges.mjs` lays them out. A file here never imports another
 * book's folder or `table-extractions.mjs`.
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
const read = (/** @type {string} */ take, /** @type {number} */ group = 1) => (/** @type {string} */ key, /** @type {string} */ findRe) => ({ key, findRe, group, take });
const int = read("int");
const share = read("fractionWord");
const printed = read("printed");
const word = read("wordInt");

/** Where each column of besiegers' advantage stands. */
const ADVANTAGES = Object.freeze({ c1: 122, c2: 150, c3: 180, c4: 212, c5: 243, c6: 273, c7: 303, c8: 335, c9: 364, c10: 395, c11: 426, c12: 456, c13: 486, c14: 517 });

/** The Revised Rulebook's contribution for `sieges`, `{docId: {pages, tables}}`. */
export const siegeExtractions = {
  sieges: {
    pages: "RR 473-485",
    tables: {
      strongholdProse: { ...PROSE, printedPage: 473, locate: "Methods of Siege", values: [
        int("gpPerShp", "gp value by (\\d+) and rounding up"),
        int("shpPerUnit", "for every ([\\d,]+) shp, a stronghold can be defended"),
        printed("woodShare", "wooden strongholds have (\\d+/\\d+)"),
        int("breach", "for each ([\\d,]+) shp of damage dealt, a breach"),
      ] },
      blockadeProse: { ...PROSE, printedPage: 474, locate: "Blockade Quick Reference", values: [
        int("unitsPer", "(\\d+) blockading units"),
        printed("shipsPer", "or (\\d+/\\d+) blockading ship"),
        int("feetPer", "each (\\d+). length of circumvallation"),
        int("minUnits", "with a minimum of (\\d+) units"),
        int("minShips", "minimum \\d+ units / (\\d+) ships"),
        int("wallGp", "circumvallations cost (\\d+)gp"),
        int("wallFeet", "circumvallations cost \\d+gp per (\\d+)"),
        int("encircled", "complete circumvallation imposes a [-–−](\\d+) penalty"),
      ] },
      storesProse: { ...PROSE, printedPage: 475, locate: "Effects of a Blockade", values: [
        int("stores", "will be (\\d+)gp per point of unit capacity"),
        int("storesWeeks", "enough for (\\d+) weeks"),
        int("storesPrep", "by (\\d+)gp per point of unit capacity for each week"),
        int("storesMost", "more than ([\\d,]+)gp of supplies per point"),
        int("smuggled", "smuggles ([\\d,]+)gp of supplies"),
        int("sabotaged", "destroys ([\\d,]+)gp of supplies per class level"),
        int("extra", "extra supplies by taking a [-–−](\\d+) penalty"),
      ] },
      bombardGrid: { ...GRID, printedPage: 475, locate: "Artillery Bombardment Table", column: { xMin: 72, xMax: 560, yMin: 646, yMax: 746 }, labelMaxX: 170, rows: lines({ count: 9 }), cellColumns: [cell("wood", { x: 185, w: 40 }), cell("stone", { x: 270, w: 40 }), cell("shots", { x: 350, w: 40 }), cell("ammo", { x: 425, w: 50 }), cell("range", { x: 510, w: 40 })] },
      spellGrid: { ...GRID, printedPage: 476, locate: "Spells Versus Structures Table", column: { xMin: 45, xMax: 570, yMin: 492, yMax: 740 }, labelMaxX: 278, rows: lines({ count: 20 }), cellColumns: [cell("stone", { x: 280, w: 140 }), cell("wood", { x: 425, w: 140 })] },
      ruinProse: { ...PROSE, printedPage: 477, locate: "Reduction by Monsters", values: [
        int("spellWood", "dealt to wooden structures by (\\d+)"),
        int("spellStone", "to stone structures by (\\d+)"),
        int("spellFeet", "of structure affected / (\\d+) square"),
        printed("hugeWood", "huge creatures deal (\\d+/\\d+) damage to wooden"),
        printed("hugeStone", "huge creatures deal \\d+/\\d+ damage to wooden structures and (\\d+/\\d+)"),
        printed("giganticStone", "full damage to wooden structures and (\\d+/\\d+)"),
        int("mineGp", "construction project with a cost of ([\\d,]+)gp"),
        printed("mineDice", "suffers (\\d+d\\d+) ×"),
        int("mineTimes", "suffers \\d+d\\d+ × (\\d+)"),
        int("petardTimes", "increase the damage dealt by (\\d+) ×"),
        int("accident", "loyalty roll of an unmodified \\W?(\\d+)"),
        printed("arsonDice", "destroys (\\d+d\\d+) ×"),
        int("arsonTimes", "destroys \\d+d\\d+ × (\\d+) shp"),
        int("arsonStone", "divide damage from arson by (\\d+)"),
      ] },
      repairProse: { ...PROSE, printedPage: 478, locate: "Stronghold Repair", values: [
        int("repairWood", "wooden construction is repaired at a rate of (\\d+)"),
        int("repairStone", "it is repaired at a rate of (\\d+)"),
        share("repairShare", "only (\\w+) of all damage"),
        int("artillery", "battle rating of the artillery units? that remain in the zone\\. the target value for the attack throws is (\\d+)"),
      ] },
      assaultProse: { ...PROSE, printedPage: 479, locate: "Attack Throw Modifiers during Assaults", values: [
        int("missile", "battle rating of the missile units? that remain in the zone\\. the target value for the attack throws is (\\d+)"),
        int("melee", "battle rating of the units that remain in the zone\\. the target value for the attack throws is (\\d+)"),
      ] },
      assaultGrid: { ...GRID, rowTol: 5, printedPage: 479, locate: "Attack Throw Modifiers during Assaults", column: { xMin: 329, xMax: 560, yMin: 541, yMax: 574 }, labelMaxX: 520, rows: lines({ count: 3 }), cellColumns: [cell("value", { x: 526, w: 30 })] },
      engineGrid: { ...GRID, printedPage: 480, locate: "Artillery and Siege Equipment Battle Rating", column: { xMin: 45, xMax: 295, yMin: 250, yMax: 510 }, labelMaxX: 165, rows: lines({ count: 24 }), cellColumns: [cell("size", { x: 168, w: 30 }), cell("br", { x: 208, w: 30 })] },
      engineProse: { ...PROSE, printedPage: 480, locate: "Battle Ratings During Assaults", values: [
        word("repeats", "ballista units can make (\\w+) attacks"),
        int("wall", "cavalry units, have their br increased by (\\d+)"),
        share("mounted", "br reduced to one-(\\w+) their base"),
        word("hook", "one defending army unit in the melee phase by (\\w+)"),
        int("through", "attack units in the interior zone at a \\+(\\d+) bonus"),
      ] },
      assaultDistanceGrid: { ...GRID, printedPage: 481, locate: "Assault Encounter Distance Table", column: { xMin: 45, xMax: 570, yMin: 560, yMax: 752 }, labelMaxX: 200, rows: lines({ count: 17 }), cellColumns: [cell("artillery", { x: 203, w: 100 }), cell("missile", { x: 330, w: 100 }), cell("melee", { x: 450, w: 100 })] },
      durationGrid: { ...GRID, printedPage: 484, locate: "Duration of Siege", column: { xMin: 45, xMax: 560, yMin: 133, yMax: 314 }, labelMaxX: 118, rows: lines({ count: 16 }), cellColumns: Object.entries(ADVANTAGES).map(([key, x]) => cell(key, { x, w: 26 })) },
      advantageGrid: { ...GRID, rowTol: 6, printedPage: 484, locate: "Duration of Siege", column: { xMin: 45, xMax: 560, yMin: 114, yMax: 130 }, labelMaxX: 118, rows: lines({ count: 1 }), cellColumns: Object.entries(ADVANTAGES).map(([key, x]) => cell(key, { x, w: 28 })) },
      siteGrid: { ...GRID, printedPage: 484, locate: "Siege Duration Modifier", column: { xMin: 302, xMax: 560, yMin: 364, yMax: 412 }, labelMaxX: 480, rows: lines({ count: 4 }), cellColumns: [cell("times", { x: 500, w: 40 })] },
      bonusGrid: { ...GRID, printedPage: 485, locate: "Artillery / Siege Equipment", column: { xMin: 72, xMax: 300, yMin: 90, yMax: 250 }, labelMaxX: 220, rows: lines({ count: 14 }), cellColumns: [cell("units", { x: 245, w: 40 })] },
    },
  },
};
