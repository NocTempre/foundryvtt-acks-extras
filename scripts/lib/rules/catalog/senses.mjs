// @ts-check
/**
 * The senses document's three one-figure tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "senses",
  tables: {
    nightVisionProse: { shape: "record", columns: ["indoorFactor:number"] },
    shadowySensesProse: { shape: "record", columns: ["shadowyReach:number"] },
    lightlessDefaultProse: { shape: "record", columns: ["defaultReach:number"] },
  },
};

export default catalog;
