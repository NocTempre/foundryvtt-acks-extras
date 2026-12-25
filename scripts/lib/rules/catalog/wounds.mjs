// @ts-check
/**
 * The wounds document's plain tables; its wound and scarring tables are `wound-codecs.mjs`'s.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "wounds",
  tables: {
    bedRest: { shape: "records", columns: ["count:integer", "unit:choice", "magicDays:integer"], choices: { unit: ["day", "week", "month"] } },
    bedRestHeal: { shape: "record", columns: ["healsTo:integer"] },
  },
};

export default catalog;
