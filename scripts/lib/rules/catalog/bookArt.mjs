// @ts-check
/**
 * The book-art registry document (`lib/book-art.mjs`): one table per book that declares art, a bare list of rows `{side, pool, band, kind, src, cite, licence?}`. A back has no kind, a texture no pool, and a row with no band holds null.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "bookArt",
  tables: {
    "*": { shape: "ladder", each: "$bookArtBooks", columns: ["side:string", "pool:string", "band:integer", "kind:string", "src:string", "cite:string", "licence:string"], optional: ["licence"] },
  },
};

export default catalog;
