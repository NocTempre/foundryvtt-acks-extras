// @ts-check
/**
 * The capacity document's one table: the man-sized body's weight.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "capacity",
  tables: {
    riderBody: { shape: "record", columns: ["stone:number"] },
  },
};

export default catalog;
