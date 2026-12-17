// @ts-check
/**
 * The people document's plain tables, and the Judge's pairing of a people with a language: one row per people, `language` a `uuid:` reference, `none` true where the Judge set the people to none (a blank cell reads as absent, so "none" is a column of its own).
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "people",
  tables: {
    classRestrictions: { shape: "records", columns: ["sex:string"], wrap: "classes" },
    hirelingAttributes: { shape: "scalar", type: "string" },
    homelandLanguages: { shape: "records", columns: ["language:string", "none:boolean"] },
  },
};

export default catalog;
