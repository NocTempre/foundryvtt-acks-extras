// @ts-check
/**
 * The demand document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "demand",
  tables: {
    baseRollProse: { shape: "record", columns: ["die:string", "lessDie:string"] },
    rangeOfTrade: { shape: "gridRows", keyField: "marketClass", columns: ["marketClass:number", "road:string", "water:string"] },
    tradeRouteProse: { shape: "record", columns: ["smaller:number", "equal:number"] },
  },
};

export default catalog;
