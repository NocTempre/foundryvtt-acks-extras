// @ts-check
/**
 * The demand document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "demand",
  tables: {
    rangeOfTrade: { shape: "gridRows", keyField: "marketClass", columns: ["marketClass:number", "road:string", "water:string"] },
  },
};

export default catalog;
