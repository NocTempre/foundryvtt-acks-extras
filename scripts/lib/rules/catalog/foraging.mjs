// @ts-check
/**
 * The foraging document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "foraging",
  tables: {
    partyGroupSize: { shape: "figure", type: "number" },
    survivalBonus: { shape: "figure", type: "number" },
    huntTarget: { shape: "figure", type: "number" },
    dogTarget: { shape: "figure", type: "number" },
    dogHelpPerDog: { shape: "figure", type: "number" },
    dogHelpCap: { shape: "figure", type: "number" },
    huntTerritory: { shape: "scalar", type: "number" },
    targets: { shape: "jsonMap" },
    yields: { shape: "jsonMap" },
    forageTerrain: { shape: "jsonMap" },
    forageTerritory: { shape: "jsonMap" },
    efficientGrazers: { shape: "jsonList" },
    barrenTerrains: { shape: "jsonList" },
  },
};

export default catalog;
