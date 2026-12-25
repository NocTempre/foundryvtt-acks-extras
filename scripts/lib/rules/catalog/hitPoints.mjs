// @ts-check
/**
 * The hit points document's figures: the 1st-level die floor, what a level adds when its reroll falls short, and what a character leaving 0th level keeps, with the die a 0th-level character rolls.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "hitPoints",
  tables: {
    firstLevel: { shape: "record", columns: ["dieMinimum:integer"] },
    levelGain: { shape: "record", columns: ["minimum:integer"] },
    zeroLevel: { shape: "record", columns: ["carry:integer", "die:string"] },
  },
};

export default catalog;
