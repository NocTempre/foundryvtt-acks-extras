// @ts-check
/** The monsters that enter a domain, read from the `incursions` document (JJ 101-111). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "incursions",
  tables: {
    daily: { shape: "gridRows", keyField: "hexes", columns: ["hexes:integer", "civilized:number", "borderlands:number", "outlands:number", "unsettled:number"], nullKeys: ["civilized", "borderlands", "outlands", "unsettled"] },
    periods: { shape: "gridRows", keyField: "hexes", columns: ["hexes:integer", "civilized:string", "borderlands:string", "outlands:string", "unsettled:string"] },
    borders: { shape: "gridRows", keyField: "hexes", columns: ["hexes:integer", "isolated:integer", "spearhead:integer", "flank:integer", "line:integer"], nullKeys: ["isolated", "spearhead", "flank", "line"] },
    reaction: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer"], nullKeys: ["min", "max"] },
    adjustments: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "value:integer"] },
    ratings: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "name:string", "br:number", "groups:integer", "size:integer", "groupBr:number", "lairGroups:integer", "lairSize:integer", "lairGroupBr:number", "lair:integer", "notes:string"],
      nullKeys: ["groups", "size", "groupBr", "lairGroups", "lairSize", "lairGroupBr", "lair"],
    },
    figures: { shape: "record", columns: ["classesWorse:integer", "lingerTimes:integer", "assaultTimes:integer", "adverseTimes:integer", "unmetPenalty:integer", "largeTroops:integer", "hugeTroops:integer", "giganticTroops:integer", "colossalTroops:integer", "leaveWeeks:string"] },
  },
};

export default catalog;
