// @ts-check
/**
 * The construction document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "construction",
  tables: {
    wageAndConstructionRates: { shape: "gridRows", keyField: "worker", columns: ["worker:string", "ratePerMonth:string", "ratePerDay:string", "wagePerMonth:string"] },
  },
};

export default catalog;
