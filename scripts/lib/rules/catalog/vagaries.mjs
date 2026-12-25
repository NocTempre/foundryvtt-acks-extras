// @ts-check
/** What befalls a ruler raising troops and an army on campaign, read from the `vagaries` document (JJ 111-113). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "vagaries",
  tables: {
    recruitment: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer", "text:string", "classSteps:integer", "classMonths:string"] },
    war: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer", "text:string"] },
  },
};

export default catalog;
