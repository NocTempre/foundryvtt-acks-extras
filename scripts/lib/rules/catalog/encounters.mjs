// @ts-check
/**
 * The encounters document's plain tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "encounters",
  tables: {
    "territory": { shape: "grid", band: { humanText: "outcome", cols: ["outcome"] }, columns: ["outcome:choice"], choices: { outcome: ["columnShift", "none", "civilized", "monster", "dangerousTerrain", "valuableTerrain", "uniqueTerrain"] }, leads: "outcome" },
    "rarity": { shape: "grid", band: { humanText: "rarity", cols: ["rarity"] }, columns: ["rarity:choice"], choices: { rarity: ["common", "uncommon", "rare", "veryRare"] }, leads: "rarity", indexes: "rarityByTerrain" },
    "civilized": { shape: "grid", band: { text: "name", textKey: "name" } },
    "monsters.*": { shape: "grid", band: { text: "name", textKey: "name" }, each: "$monsterTerrains" },
    "terrainSubTables": { shape: "grid", band: { text: "name", textKey: "name" }, ownDie: true },
    "terrainEncounters": { shape: "lists" },
    "terrainFinds": { shape: "record", columns: ["foodDice:string", "foodPounds:integer", "foodPerDay:integer", "spoilDice:string", "spoilPercent:integer", "roughShare:number", "plagueWet:integer", "plagueOpen:integer", "vistaSight:number", "shroudSight:number", "herbDice:string", "herbTurnPounds:integer", "challengeDice:string", "challengeHours:integer", "hazardDice:string", "hazardHours:integer"] },
    "diseases": { shape: "gridRows", keyField: "name", columns: ["name:string", "min:integer", "max:integer", "saveBonus:integer", "onset:string", "onsetUnit:choice", "lasts:string", "lastsUnit:choice", "margin:integer"], choices: { onsetUnit: ["day", "week"], lastsUnit: ["day", "week"] }, nullKeys: ["min", "max", "margin"] },
    "distance": { shape: "records", columns: ["dice:string", "mult:integer", "avg:integer"] },
    "terrainSight": { shape: "scalar", type: "integer" },
    "evasionModifiers": { shape: "scalar", type: "integer" },
    "ruinModifier": { shape: "scalar", type: "integer" },
    "treasureByTerrain": { shape: "scalar", type: "string" },
    "lairsPerHex": { shape: "scalar", type: "string" },
    "settledLairShare": { shape: "scalar", type: "number" },
  },
};

export default catalog;
