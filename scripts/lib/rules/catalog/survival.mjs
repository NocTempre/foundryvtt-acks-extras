// @ts-check
/**
 * The survival document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "survival",
  tables: {
    food: { shape: "scalar", type: "number" },
    simplified: { shape: "scalar", type: "number" },
    fatigue: { shape: "scalar", type: "number" },
    sleep: { shape: "scalar", type: "number" },
    ration: { shape: "record", columns: ["foodWeight6:number", "waterWeight6:number", "waterGallons:number"] },
    healing: { shape: "scalar", type: "string" },
    water: { shape: "jsonMap" },
    exposure: { shape: "jsonMap" },
    heat: { shape: "jsonMap" },
  },
};

export default catalog;
