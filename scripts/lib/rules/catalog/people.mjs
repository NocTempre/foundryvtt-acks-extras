// @ts-check
/**
 * The people document's plain tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "people",
  tables: {
    classRestrictions: { shape: "records", columns: ["sex:string"], wrap: "classes" },
    hirelingAttributes: { shape: "scalar", type: "string" },
  },
};

export default catalog;
