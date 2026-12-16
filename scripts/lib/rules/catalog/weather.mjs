// @ts-check
/**
 * The weather document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "weather",
  tables: {
    dailyTemperatureLow: { shape: "bands", band: { text: "key", textKey: "key", nullOpen: true } },
    dailyTemperatureHigh: { shape: "bands", band: { text: "key", textKey: "key", nullOpen: true } },
    dailyPrecipitation: { shape: "bands", band: { text: "key", textKey: "key", nullOpen: true } },
    dailyWind: { shape: "bands", band: { text: "key", textKey: "key", nullOpen: true } },
    climateModifiers: { shape: "jsonMap" },
    conditionSpeed: { shape: "scalar", type: "number" },
    conditionEffects: { shape: "jsonMap" },
    fronts: { shape: "record", columns: ["step:number", "exempt:json"] },
    accumulation: {
      shape: "record",
      columns: ["mudFromRainy:number", "mudFromDrizzly:number", "mudDrySweltering:number", "mudDryModerate:number", "mudFreeze:number", "snowFromSnowy:number", "snowFromFlurry:number", "snowMeltModerate:number", "snowMeltSweltering:number"],
    },
  },
};

export default catalog;
