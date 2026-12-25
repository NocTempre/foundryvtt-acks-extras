// @ts-check
/** What a month brings an investment, read from the `fortunes` document (RR pp. 384-386): the lowest roll that comes to a row at each risk, and what the row does. */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "fortunes",
  tables: {
    business: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "safe:integer", "cautious:integer", "balanced:integer", "risky:integer", "perilous:integer", "returnPct:number", "worthDice:string", "worthEach:number", "factorPct:number", "months:string", "idle:string", "closed:boolean"] },
    expedition: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "safe:integer", "cautious:integer", "balanced:integer", "risky:integer", "perilous:integer", "returnPct:number", "worthDice:string", "worthEach:number", "factorPct:number", "months:string", "idle:string", "closed:boolean"] },
    lending: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "safe:integer", "cautious:integer", "balanced:integer", "risky:integer", "perilous:integer", "returnPct:number", "worthDice:string", "worthEach:number", "factorPct:number", "months:string", "idle:string", "closed:boolean"] },
  },
};

export default catalog;
