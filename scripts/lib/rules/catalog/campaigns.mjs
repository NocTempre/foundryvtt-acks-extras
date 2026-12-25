// @ts-check
/** Finding an army and pillaging a domain, read from the `campaigns` document (RR 453-459). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "campaigns",
  tables: {
    reconModifiers: { shape: "gridRows", keyField: "id", columns: ["id:string", "group:string", "name:string", "value:integer", "each:boolean", "min:integer", "max:integer"], nullKeys: ["value", "min", "max"] },
    reconRoll: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer"], nullKeys: ["min", "max"] },
    pillage: { shape: "gridRows", keyField: "families", columns: ["families:integer", "troops:integer", "days:string"], nullKeys: ["troops"] },
    plunder: { shape: "record", columns: ["goldDice:string", "goldUrbanDice:string", "suppliesDice:string", "suppliesGp:integer", "prisonerDice:string", "prisonerPer:integer", "lostDice:string", "lostPer:integer", "strongholdPer:integer", "ransomGp:integer", "moralePenalty:integer"] },
  },
};

export default catalog;
