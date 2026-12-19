// @ts-check
/**
 * The construction document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "construction",
  tables: {
    wageAndConstructionRates: { shape: "gridRows", keyField: "worker", columns: ["worker:string", "ratePerMonth:string", "ratePerDay:string", "wagePerMonth:string"] },
    researchByLevel: { shape: "gridRows", keyField: "id", columns: ["id:string", "level:number", "ratePerDay:string", "throw:number"] },
    researchCapProse: { shape: "record", columns: ["itemRateCapGp:number"] },
    researchThrowProse: { shape: "record", columns: ["failsThrough:number"] },
    enchanterProse: { shape: "record", columns: ["smallItemLevel:number", "itemLevel:number"] },
  },
};

export default catalog;
