// @ts-check
/** A realm's senate, its seats, its aims and its votes, read from the `senate` document (RR 355-359). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "senate",
  tables: {
    sizes: { shape: "gridRows", keyField: "least", columns: ["min:integer", "max:integer", "least:integer", "most:integer"], nullKeys: ["min", "max", "least", "most"] },
    seats: { shape: "gridRows", keyField: "leaders", columns: ["min:integer", "max:integer", "below:integer", "leaders:string", "votes:string"], nullKeys: ["min", "max", "below"] },
    offices: { shape: "gridRows", keyField: "level", columns: ["level:integer", "title:string", "worth:string", "land:string", "families:string", "dayGp:integer", "weekGp:integer", "monthGp:integer", "yearGp:integer"], nullKeys: ["dayGp", "weekGp", "monthGp", "yearGp"] },
    objectives: { shape: "gridRows", keyField: "roll", columns: ["roll:integer", "name:string"] },
    votes: { shape: "gridRows", keyField: "id", columns: ["id:choice", "name:string", "min:integer", "max:integer"], choices: { id: ["condemns", "against", "trend", "for", "endorses"] }, nullKeys: ["min", "max"] },
    modifiers: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "value:integer", "second:integer", "third:integer"], nullKeys: ["value", "second", "third"] },
    figures: { shape: "record", columns: ["baseMorale:integer", "vassalLoyalty:integer", "objectiveDice:string", "loyalDice:string", "voteDice:string", "skilledDay:integer", "skilledWeek:integer", "skilledMonth:integer", "unskilledWeek:integer", "unskilledMonth:integer", "unskilledYear:integer", "revealedOn:integer", "endMorale:integer", "endSenators:integer", "endVassals:integer", "unseatAim:string", "againDice:string"] },
  },
};

export default catalog;
