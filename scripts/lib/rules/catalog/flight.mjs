// @ts-check
/**
 * The flight document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "flight",
  tables: {
    aloftFactor: { shape: "figure", type: "number" },
    windFactor: { shape: "figure", type: "number" },
    loadFactors: { shape: "scalar", type: "number" },
  },
};

export default catalog;
