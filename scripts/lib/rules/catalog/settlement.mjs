// @ts-check
/**
 * The settlement document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "settlement",
  tables: {
    marketClassByFamilies: { shape: "rows", columns: ["label:string", "min:number", "max:number", "marketClass:number"] },
  },
};

export default catalog;
