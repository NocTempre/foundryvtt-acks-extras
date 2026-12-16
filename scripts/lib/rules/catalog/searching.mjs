// @ts-check
/**
 * The searching document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "searching",
  tables: {
    specificTarget: { shape: "figure", type: "number" },
    aerialTurnsPerThrow: { shape: "figure", type: "number" },
    canopyPenalty: { shape: "figure", type: "number" },
    movingQuarry: { shape: "figure", type: "number" },
    trackingBonus: { shape: "figure", type: "number" },
    turnsPerThrow: { shape: "figure", type: "number" },
    surveyTarget: { shape: "figure", type: "number" },
    surveyPerSearch: { shape: "figure", type: "number" },
    surveyMisread: { shape: "figure", type: "number" },
    canopyTerrains: { shape: "jsonList" },
    targets: { shape: "ladder", columns: ["min:number", "max:number", "target:number"] },
  },
};

export default catalog;
