// @ts-check
/** What a dungeon's rooms hold, read from the `stocking` document (JJ 236, 242-243). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "stocking",
  tables: {
    contents: { shape: "gridRows", keyField: "id", columns: ["id:string", "min:integer", "max:integer", "treasure:integer"], nullKeys: ["treasure"] },
    uniques: { shape: "gridRows", keyField: "id", columns: ["id:string", "level:integer", "name:string"] },
    loose: { shape: "gridRows", keyField: "level", columns: ["level:integer", "letters:string"] },
    figures: { shape: "record", columns: ["gpPerXp:integer"] },
  },
};

export default catalog;
