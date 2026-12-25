// @ts-check
/** A party of NPC adventurers, what each carries, and a ruler's entourage, read from the `npcs` document (JJ 249-251, 259-260). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "npcs",
  tables: {
    alignments: { shape: "gridRows", keyField: "name", columns: ["name:string", "min:integer", "max:integer"] },
    levels: { shape: "gridRows", keyField: "id", columns: ["id:integer", "min:integer", "max:integer", "shift:integer"] },
    carried: { shape: "gridRows", keyField: "level", columns: ["level:integer", "letter:string", "times:number", "common:string", "uncommon:string", "rare:string", "veryRare:string", "legendary:string"], nullKeys: ["times"] },
    rulers: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:integer", "min:integer", "max:integer", "title:string", "income:integer", "salary:integer", "supply:integer", "tithe:integer", "others:integer", "divine:integer"],
      nullKeys: ["income", "salary", "supply", "tithe", "others", "divine"],
    },
    courts: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "court:choice", "level:integer", "salary:integer", "divine:integer", "others:integer"],
      choices: { court: ["emperor", "king", "prince", "duke", "count", "viscount", "baron"] },
      nullKeys: ["salary", "divine", "others"],
    },
    figures: { shape: "record", columns: ["countDice:string", "settlementFrom:integer", "swapFor:integer", "swapLower:integer", "mountChance:integer", "magicBy:integer"] },
  },
};

export default catalog;
