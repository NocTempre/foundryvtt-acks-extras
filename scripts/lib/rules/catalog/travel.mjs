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
    roads: { shape: "jsonMap" },
    encounterFrequency: { shape: "jsonMap" },
  },
};

export default catalog;
