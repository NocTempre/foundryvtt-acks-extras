// @ts-check
/** What a place of power does at each of its ranks, read from the `power` document (JJ 88-91). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "power",
  tables: {
    powerPlaces: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "source:choice", "rank:choice", "deathLevels:integer", "healingLevels:integer", "ownLevels:integer", "otherLevels:integer", "research:integer", "creatures:integer", "raisedHp:integer", "raisedTimes:integer", "restHp:integer", "enervation:integer", "chance:integer", "every:string", "stays:string", "turning:string", "corruption:string"],
      choices: { source: ["evil", "good", "element"], rank: ["minor", "major", "supreme"] },
    },
  },
};

export default catalog;
