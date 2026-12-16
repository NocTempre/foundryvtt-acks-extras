// @ts-check
/**
 * The magic-item document's plain tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "magicItemTables",
  tables: {
    captions: { shape: "scalar", type: "string" },
    armsSettings: { shape: "scalar", type: "string" },
  },
};

export default catalog;
