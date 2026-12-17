// @ts-check
/**
 * The conditions document's engine tables, and the two prose reads the cast failure throw reads while a spell is cast.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "conditions",
  tables: {
    modifiers: { shape: "records", columns: ["$conditionSlots"] },
    disfavoredProse: { shape: "record", columns: ["disfavoredFailDie:string", "disfavoredFailEdge:string"] },
    forgetfulProse: { shape: "record", columns: ["forgetfulFailDie:string", "forgetfulFailEdge:string"] },
    escape: { shape: "records", columns: ["contortionism:integer", "breakPenalty:integer", "$webBonusSizes", "grabbedAt:integer", "cutAc:integer", "burnAc:integer", "burnDamage:string", "burnRounds:integer"] },
  },
};

export default catalog;
