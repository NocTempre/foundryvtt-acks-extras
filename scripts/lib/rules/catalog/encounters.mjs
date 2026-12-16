// @ts-check
/**
 * The encounters document's plain tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "encounters",
  tables: {
    "territory": { shape: "grid", band: { humanText: "outcome", cols: ["outcome"] }, columns: ["outcome:choice"], choices: { outcome: ["columnShift", "none", "civilized", "monster", "dangerousTerrain", "valuableTerrain", "uniqueTerrain"] } },
    "rarity": { shape: "grid", band: { humanText: "rarity", cols: ["rarity"] }, columns: ["rarity:choice"], choices: { rarity: ["common", "uncommon", "rare", "veryRare"] } },
    "civilized": { shape: "grid", band: { text: "name", textKey: "name" } },
    "monsters.*": { shape: "grid", band: { text: "name", textKey: "name" }, each: "$monsterTerrains" },
    "terrainSubTables": { shape: "grid", band: { text: "name", textKey: "name" }, ownDie: true },
    "terrainEncounters": { shape: "lists" },
    "distance": { shape: "records", columns: ["dice:string", "mult:integer", "avg:integer"] },
    "evasionModifiers": { shape: "scalar", type: "integer" },
    "ruinModifier": { shape: "scalar", type: "integer" },
    "treasureByTerrain": { shape: "scalar", type: "string" },
    "lairsPerHex": { shape: "scalar", type: "string" },
    "settledLairShare": { shape: "scalar", type: "number" },
  },
};

export default catalog;
