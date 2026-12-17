// @ts-check
/**
 * The selection vocabulary document: one table of `{label}` entries for each open ability family.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "acks.selectionVocab",
  tables: {
    "*": { shape: "records", each: "$openFamilies", columns: ["label:string"] },
  },
};

export default catalog;
