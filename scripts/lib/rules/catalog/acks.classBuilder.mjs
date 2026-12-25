// @ts-check
/**
 * The class builder document: the budget's figures and the magic types as keyed values, the ladders (hit dice, fighting, thievery, tradeoffs, power trades and strongholds) as rows, and the page's armour limits.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "acks.classBuilder",
  tables: {
    budget: { shape: "jsonMap" },
    hd: { shape: "ladder", columns: ["value:integer", "die:string", "mortalWounds:integer", "cost:integer"] },
    fighting: { shape: "ladder", columns: ["value:integer", "sub:string", "label:string", "cost:integer", "attackAs:string", "attack:json", "damage:json", "cleaves:string", "styles:json", "weapons:string", "armor:string"] },
    thievery: { shape: "ladder", columns: ["value:integer", "skills:integer", "cost:integer"] },
    magicTypes: { shape: "jsonMap" },
    tradeoffs: { shape: "ladder", columns: ["key:string", "label:string", "powersGained:integer", "xpDelta:integer", "xpDeltaMinFighting:integer"] },
    powerTrades: { shape: "ladder", columns: ["key:string", "spend:json", "gain:json"] },
    strongholds: { shape: "ladder", columns: ["key:string", "label:string", "minimum:integer", "followers:string", "needs:json"] },
    thiefLimits: { shape: "record", columns: ["forbidden:string", "noShield:string", "skills:string"] },
  },
};

export default catalog;
