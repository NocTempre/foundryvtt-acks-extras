// @ts-check
/**
 * The throws document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "throws",
  tables: {
    throwProse: { shape: "record", columns: ["autoFailMax:number", "autoSucceedMin:number"] },
    sizeStep: { shape: "record", columns: ["smaller:number", "larger:number"] },
  },
};

export default catalog;
