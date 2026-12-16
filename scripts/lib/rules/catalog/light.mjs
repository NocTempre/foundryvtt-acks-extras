// @ts-check
/**
 * The light document's one table: each light kind's bright and dim reach and burn time.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "light",
  tables: {
    lightSources: { shape: "records", columns: ["bright:number", "dim:number", "turns:number"] },
  },
};

export default catalog;
