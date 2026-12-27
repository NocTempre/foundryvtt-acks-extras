// @ts-check
/**
 * The travel document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "travel",
  tables: {
    terrainMultipliers: { shape: "scalar", type: "number" },
    gettingLost: { shape: "scalar", type: "number" },
    draftEquivalents: { shape: "scalar", type: "number" },
    navigationBonus: { shape: "scalar", type: "number" },
    expedition: { shape: "scalar", type: "number" },
    runPaceProse: { shape: "record", columns: ["times:number"] },
    wideMarch: { shape: "record", columns: ["freeFeet:number", "speed:number", "surprise:integer", "evade:integer"] },
    sureFoot: { shape: "record", columns: ["mountains:number"] },
    roads: { shape: "jsonMap" },
    roadLimits: { shape: "record", columns: ["earth:number", "gravel:number"] },
    encounterFrequency: { shape: "jsonMap" },
  },
};

export default catalog;
