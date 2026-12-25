// @ts-check
/**
 * The figures a skirmish is fought by, read from the `skirmish` document (SKS 2-8):
 * the ground each formation covers and how many stand in it, what a body of
 * each size counts for, and the figures of the orders, attacks and morale.
 */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "skirmish",
  tables: {
    formations: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:choice", "sideFeet:number", "behindFeet:number", "frontFeet:number", "depthFeet:number", "abreast:integer", "abreastPer:number", "ranks:integer", "ranksPer:number"],
      choices: { id: ["irregularFoot", "looseFoot", "formedFoot", "phalanxFoot", "irregularMounted", "looseMounted", "formedMounted", "flyer"] },
      nullKeys: ["sideFeet", "behindFeet", "frontFeet", "depthFeet", "abreast", "abreastPer", "ranks", "ranksPer"],
    },
    sizes: { shape: "gridRows", keyField: "id", columns: ["id:choice", "counts:integer", "most:integer", "felled:integer"], choices: { id: ["man", "large", "huge"] }, nullKeys: ["counts", "most", "felled"] },
    figures: {
      shape: "record",
      columns: [
        "combatants:integer", "heroLevel:integer", "heroDice:integer", "heroicBonus:integer", "heroicPer:integer", "reachPer:number", "orderCost:integer", "extraCost:integer", "lieutenantLess:integer", "leastCost:integer",
        "driftFeet:number", "driftPer:number", "readyRanks:integer", "cleaveOver:number", "cleaveLess:integer", "cleaveGain:integer", "advanceFeet:number", "dressShare:number", "dressFeet:number", "moraleFelled:integer", "moraleShare:number", "proneDice:string",
      ],
    },
  },
};

export default catalog;
