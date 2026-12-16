// @ts-check
/**
 * The monsters document's size tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "monsters",
  tables: {
    sizeFrontage: { shape: "lines", columns: ["$sizeColumns"] },
    sizeBands: { shape: "lines", columns: ["$sizeColumns"] },
    sizeSquare: { shape: "lines", columns: ["feet:number"] },
  },
};

export default catalog;
