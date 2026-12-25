// @ts-check
/**
 * The domain document's tables that no extraction gives a shape of its own.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "domain",
  tables: {
    dutyLoyalty: { shape: "record", columns: ["eachExtra:integer"] },
    monopolyCharter: { shape: "record", columns: ["volume:number", "steps:integer"] },
    favorsDuties: { shape: "gridRows", keyField: "name", columns: ["name:string", "min:integer", "max:integer", "side:choice", "pays:choice", "gpPerFamily:number", "capPerHexGp:integer", "garrison:boolean", "lasts:boolean", "single:boolean", "charter:boolean", "favorUpTo:integer", "sides:integer"], choices: { side: ["duty", "favor", "revoke"], pays: ["none", "month", "tribute", "loan"] }, nullKeys: ["gpPerFamily", "capPerHexGp", "favorUpTo", "sides"] },
  },
};

export default catalog;
