// @ts-check
/**
 * The followers document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "followers",
  tables: {
    arrivalLevel: { shape: "record", columns: ["level:number"] },
    platoonSize: { shape: "record", columns: ["troops:number"] },
    followersByClass: { shape: "rows", columns: ["class:string", "stronghold:string", "value:number", "grants:json", "troopTables:json"] },
    companionLevel: { shape: "bands", band: { cols: ["level"], nullOpen: true }, columns: ["level:number"], wrap: "rows" },
    followerLoyalty: { shape: "record", columns: ["fanatic:json"] },
  },
};

export default catalog;
