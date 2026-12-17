// @ts-check
/**
 * The monsters document's size tables and its training roles.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "monsters",
  tables: {
    sizeFrontage: { shape: "lines", columns: ["$sizeColumns"] },
    sizeBands: { shape: "lines", columns: ["$sizeColumns"] },
    sizeSquare: { shape: "lines", columns: ["feet:number"] },
    trainingRoles: { shape: "records", columns: ["label:string"] },
  },
};

export default catalog;
