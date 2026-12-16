// @ts-check
/**
 * The harvest document's plain tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "harvest",
  tables: {
    identify: { shape: "record", columns: ["proficiencies:json", "turns:integer", "unusualDie:string", "unusualOn:integer"] },
    appraise: { shape: "record", columns: ["proficiencies:json"] },
    harvesting: { shape: "record", columns: ["freeParts:json", "freeTurns:integer", "perValue:integer", "minTurns:integer"] },
    storage: { shape: "record", columns: ["lossPct:integer", "lossFeet:integer", "lossTurns:integer", "jarCost:integer", "jarStoneGp:integer", "greatSouledTimes:integer"] },
  },
};

export default catalog;
