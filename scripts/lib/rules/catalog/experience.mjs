// @ts-check
/**
 * The experience document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "experience",
  tables: {
    keyAttributeXp: { shape: "bands", band: { cols: ["bonus"], nullOpen: true }, columns: ["bonus:number"] },
    monsterXp: { shape: "lines", columns: ["base:integer", "perAbility:integer"] },
    monsterXpBeyond: { shape: "figure", type: "integer" },
    treasureXp: { shape: "record", columns: ["rate:number", "leastSpPerStone:number"] },
    reserveRate: { shape: "figure", type: "number" },
    reserveWait: { shape: "figure", type: "integer" },
    funeralRate: { shape: "figure", type: "number" },
    bankFee: { shape: "figure", type: "number" },
    zeroLevelXp: { shape: "record", columns: ["assumed:number", "base:number", "perProficiency:number"] },
    campaignThreshold: { shape: "lines", columns: ["gp:integer"] },
    campaignXp: { shape: "record", columns: ["gpPerXp:number", "henchmanGpPerXp:number", "hijinkPercent:number", "ownersPercent:number", "operatorsPercent:number", "assistantPercent:number", "minorTimes:number", "furthestTimes:number"] },
    implicitSlots: { shape: "figure", type: "integer" },
  },
};

export default catalog;
