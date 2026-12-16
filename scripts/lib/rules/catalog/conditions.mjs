// @ts-check
/**
 * The conditions document's two engine tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "conditions",
  tables: {
    modifiers: { shape: "records", columns: ["$conditionSlots"] },
    escape: { shape: "records", columns: ["contortionism:integer", "breakPenalty:integer", "$webBonusSizes", "grabbedAt:integer", "cutAc:integer", "burnAc:integer", "burnDamage:string", "burnRounds:integer"] },
  },
};

export default catalog;
