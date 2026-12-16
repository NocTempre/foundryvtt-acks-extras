// @ts-check
/**
 * The delveEncounters document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "delveEncounters",
  tables: {
    every: { shape: "figure", type: "number" },
    target: { shape: "figure", type: "number" },
    levelRate: { shape: "figure", type: "number" },
    die: { shape: "figure", type: "string" },
    distance: { shape: "figure", type: "string" },
  },
};

export default catalog;
