// @ts-check
/**
 * The Judge's screen document (`judge-screen/`): one table for each page of the inserts, a row for each printed line, keyed `<block>.<line>`, its cells a list with the figures a press works from.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "judgeScreen",
  tables: {
    "*": {
      shape: "ladder",
      each: "$judgeScreenPages",
      columns: ["key:string", "cells:list"],
      items: { cells: ["text:string", "min:integer", "max:integer", "dice:string", "targets:string", "figure:integer", "either:boolean", "cp:integer"] },
    },
  },
};

export default catalog;
