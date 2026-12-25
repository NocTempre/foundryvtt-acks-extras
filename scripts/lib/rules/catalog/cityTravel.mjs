// @ts-check
/**
 * The cityTravel document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "cityTravel",
  tables: {
    encounterAfterDark: { shape: "figure", type: "number" },
    encounterIntent: { shape: "scalar", type: "number" },
    dice: { shape: "scalar", type: "string" },
    paces: { shape: "jsonMap" },
    navigation: { shape: "jsonMap" },
    encounters: { shape: "jsonMap" },
    districtTravel: { shape: "jsonMap" },
    gateTolls: { shape: "jsonMap" },
    smuggling: { shape: "jsonMap" },
    treasureTax: { shape: "jsonMap" },
    treasureFence: { shape: "jsonMap" },
    sewerSludge: { shape: "jsonMap" },
    straggling: { shape: "jsonMap" },
  },
};

export default catalog;
