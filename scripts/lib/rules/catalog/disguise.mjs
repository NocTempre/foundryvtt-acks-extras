// @ts-check
/**
 * The disguise document's one table of four figures.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "disguise",
  tables: {
    disguiseProse: { shape: "record", columns: ["personaBonus:number", "differencePenalty:number", "seeTarget:number", "seePerRank:number"] },
  },
};

export default catalog;
