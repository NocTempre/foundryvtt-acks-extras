// @ts-check
/**
 * The defenses document's one table: the resistance figures.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "defenses",
  tables: {
    resistanceProse: { shape: "record", columns: ["fraction:number", "saveBonus:number"] },
  },
};

export default catalog;
