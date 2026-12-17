// @ts-check
/**
 * The gear access document's one table: the carriers listed under each retrieval cost, each side a list of words.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "gearAccess",
  tables: {
    retrieval: { shape: "record", columns: ["action:json", "free:json"] },
  },
};

export default catalog;
