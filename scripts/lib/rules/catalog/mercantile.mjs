// @ts-check
/**
 * The mercantile document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "mercantile",
  tables: {
    impactProse: { shape: "record", columns: ["impactCap:number", "familyScaledClass:number", "familiesPerImpact:number"] },
    assessmentProse: { shape: "record", columns: ["bands:json", "goodsDie:string", "expertRanks:number"] },
    priceShiftProse: { shape: "record", columns: ["stepDie:string", "stepLess:number", "largeClassEdge:number", "largeClassShift:number", "smallClassEdge:number", "smallClassShift:number", "sowingShift:number", "harvestShift:number"] },
    negotiationProse: { shape: "record", columns: ["commonCha:number", "commonRanks:number", "preciousCha:number", "preciousWil:number", "preciousRanks:number", "extraRankDie:string", "extraRanks:number", "rankStep:number", "priceSteps:number", "bands:json"] },
    marketCharacteristics: { shape: "gridRows", keyField: "marketClass", columns: ["marketClass:number", "baselineCargo:string", "toll:string", "tariff:string", "consignments:string", "passengers:string"] },
    scarceDemandProse: { shape: "record", columns: ["sellFrom:number", "buyTo:number"] },
    steadyRouteProse: { shape: "record", columns: ["levelShare:number", "overCap:number"] },
    steadyRouteLevels: { shape: "record", columns: ["level1:number", "level2:number", "level3:number"] },
    guildhouseProse: { shape: "record", columns: ["leastGp:number", "followers:string", "weeks:string"] },
    monthlyXpThreshold: { shape: "gridRows", keyField: "id", columns: ["id:string", "level:number", "gp:number"] },
    ventureProfitProse: { shape: "record", columns: ["ownersPct:number", "operatorsPct:number"] },
    monopolyProse: { shape: "record", columns: ["familyGp:number"] },
    rumorProse: { shape: "record", columns: ["dice:string"] },
    routePriceProse: { shape: "record", columns: ["priceSteps:number"] },
    carriageImpactProse: {
      shape: "record",
      columns: [
        "largeClass:number", "largeMarket:number", "smallClass:number", "smallMarket:number", "inRange:number", "unknown:number", "easyWays:number", "hardHex:number", "riverNotSea:number",
        "roadNotRiver:number", "roadNotSea:number", "soonDays:number", "lateDays:number", "offDay:number", "recent:number", "recentDays:number",
      ],
    },
    carriageContractProse: { shape: "record", columns: ["bribeWage:number", "bands:json"] },
    carriageTermsProse: { shape: "record", columns: ["upFront:number", "barMonths:number", "rateCut:number", "scepticDrop:number", "stoneCp:number", "roadMiles:number", "riverMiles:number", "seaMiles:number", "passengerGp:number", "passengerStone:number"] },
    carriageCharterProse: { shape: "record", columns: ["die:string", "target:number", "distanceDie:string", "distanceMiles:number", "backTimes:number", "rationCp:number", "rationStone:number"] },
    cargoHandlingProse: { shape: "record", columns: ["stonesPerHour:number", "stonesPerGp:number", "outsideTimes:number"] },
    unwatchedLossProse: { shape: "record", columns: ["lossDice:string"] },
    boardingProse: { shape: "record", columns: ["headsPerTurn:number"] },
    warehouseProse: { shape: "record", columns: ["rentCp:number", "perFamily:number"] },
    warehouseImpactProse: { shape: "record", columns: ["heldMonths:number"] },
    priceDriftProse: { shape: "record", columns: ["wornPct:number", "wornSteps:number", "resetPct:number", "hoursPerDay:number"] },
    capitalProse: { shape: "record", columns: ["openPct:number", "pledgedPct:number", "class1Gp:number", "class2Gp:number", "class3Gp:number", "class4Gp:number", "class5Gp:number", "class6Gp:number", "perFamilies:number"] },
    investmentProse: {
      shape: "record",
      columns: [
        "dayGp:number", "freeCount:number", "overPenalty:number", "class1Gp:number", "class2Gp:number", "class3Gp:number", "class4Gp:number", "class5Gp:number", "class6Gp:number", "perFamilies:number",
        "risk1:string", "rate1Pct:number", "risk2:string", "rate2Pct:number", "risk3:string", "rate3Pct:number", "risk4:string", "rate4Pct:number", "risk5:string", "rate5Pct:number",
      ],
    },
    liquidationProse: { shape: "record", columns: ["months2:number", "months3:number", "months4:number", "months5:string", "months5More:number"] },
    tariffProse: { shape: "record", columns: ["preciousDie:string", "commonDie:string"] },
    moorageRates: { shape: "gridRows", keyField: "kind", columns: ["kind:string", "berth:string", "anchor:string"] },
    merchandiseTypes: { shape: "gridRows", keyField: "type", columns: ["type:string", "byMarketClass:json", "container:string", "pricePerStone:number", "priceStep:number", "tier:string"] },
  },
};

export default catalog;
