// @ts-check
/**
 * The availability document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "availability",
  tables: {
    marketRulesProse: { shape: "record", columns: ["crowdSize:number", "crowdMultiplier:number", "marketTotalMultiplier:number", "localHubShift:number", "regionalHubShift:number", "lostOnRoll:number", "localHubWait:string", "regionalHubWait:string"] },
    bargainingProse: { shape: "record", columns: ["buyPct:number", "sellPct:number", "rankBonus:number"] },
    arrivalProse: { shape: "record", columns: ["firstShare:number", "secondShare:number", "secondMin:number"] },
    searchFees: { shape: "records", columns: ["fee:string"], wrap: "byMarketClass", bare: "fee" },
    equipmentAvailability: { shape: "gridRows", keyField: "band", columns: ["band:string", "byMarketClass:json", "minCost:number", "maxCost:number"], nullKeys: ["maxCost"] },
    specialistAvailability: { shape: "gridRows", keyField: "type", columns: ["type:string", "byMarketClass:json", "wage:number", "wageUnit:string"], nullKeys: ["wage"] },
    henchmanAvailability: { shape: "gridRows", keyField: "level", columns: ["level:number", "byMarketClass:json", "wage:number"], nullKeys: ["wage"] },
    mercenaryAvailability: { shape: "gridRows", keyField: "type", columns: ["type:string", "byMarketClass:json", "eitherOr:boolean", "desert:boolean"] },
    spellAvailability: { shape: "gridRows", keyField: "service", columns: ["service:string", "kind:string", "level:number", "costGp:number", "byMarketClass:json"] },
    spellSellingProse: { shape: "record", columns: ["sellsOn:number", "dailyMaxFrom:number", "saleDie:string", "otherFaithTimes:number"] },
    careProse: { shape: "record", columns: ["copySp:number", "healer1Gp:number", "healer2Gp:number", "healer3Gp:number", "careDie:string"] },
    writerProse: { shape: "record", columns: ["translateGp:number", "writer1Gp:number", "writer2Gp:number", "writer3Gp:number", "writer4Gp:number"] },
    perpetualSpellFees: { shape: "gridRows", keyField: "id", columns: ["id:string", "level:number", "upfrontGp:number", "monthlyGp:number"] },
  },
};

export default catalog;
