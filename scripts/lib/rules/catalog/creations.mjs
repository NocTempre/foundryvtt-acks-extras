// @ts-check
/** What making a creature by research takes, read from the `creations` document (RR 394-397). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "creations",
  tables: {
    projects: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "level:integer", "craftLevel:integer", "hdTimes:integer", "hdGp:number", "minorGp:number", "majorGp:number", "raise:integer", "raisePer:number", "unwillingRaise:integer", "bonusPer:number", "bonus:integer", "bonusCap:integer", "sample:integer", "majors:integer", "minorsPerMajor:integer"],
      nullKeys: ["level", "craftLevel", "hdTimes", "hdGp", "minorGp", "majorGp", "raise", "raisePer", "unwillingRaise", "bonusPer", "bonus", "bonusCap", "sample", "majors", "minorsPerMajor"],
    },
  },
};

export default catalog;
