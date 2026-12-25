// @ts-check
/**
 * The treasure document's plain tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "treasure",
  tables: {
    typeClassic: { shape: "records", columns: ["category:string", "avgValue:string", "cp:string", "sp:string", "ep:string", "gp:string", "pp:string", "gems:string", "jewelry:string", "magic:string", "terms:json"], nullBlank: true, later: ["terms"] },
    typeHeroic: { shape: "records", columns: ["category:string", "avgValue:string", "cp:string", "sp:string", "ep:string", "gp:string", "pp:string", "gems:string", "jewelry:string", "magic:string", "terms:json"], nullBlank: true, later: ["terms"] },
    typeGritty: { shape: "records", columns: ["category:string", "avgValue:string", "cp:string", "sp:string", "ep:string", "gp:string", "pp:string", "gems:string", "jewelry:string", "magic:string", "terms:json"], nullBlank: true, later: ["terms"] },
    typeUnits: { shape: "records", columns: ["cp:string", "sp:string", "ep:string", "gp:string", "pp:string"] },
    gemValue: { shape: "bands", band: { text: "type", textKey: "type", cols: ["value"] }, columns: ["value:string"], wrap: "bands" },
    jewelryValue: { shape: "bands", band: { text: "type", textKey: "type", cols: ["value"] }, columns: ["value:string"], wrap: "bands" },
    special: { shape: "grid", band: { text: "result", textKey: "result", cols: ["keep", "terms"] }, columns: ["keep:boolean", "terms:json"], ownDie: true, later: ["terms"] },
    specialPer: { shape: "scalar", type: "string" },
  },
};

export default catalog;
