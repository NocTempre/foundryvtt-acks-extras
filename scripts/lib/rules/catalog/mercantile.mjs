// @ts-check
/**
 * The mercantile document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "mercantile",
  tables: {
    impactProse: { shape: "record", columns: ["impactCap:number", "familyScaledClass:number", "familiesPerImpact:number"] },
    assessmentProse: { shape: "record", columns: ["bands:json"] },
    priceShiftProse: { shape: "record", columns: ["largeClassEdge:number", "largeClassShift:number", "smallClassEdge:number", "smallClassShift:number", "sowingShift:number", "harvestShift:number"] },
    negotiationProse: { shape: "record", columns: ["commonCha:number", "commonRanks:number", "preciousCha:number", "preciousWil:number", "preciousRanks:number", "extraRanks:number", "rankStep:number", "priceSteps:number", "bands:json"] },
    marketCharacteristics: { shape: "gridRows", keyField: "marketClass", columns: ["marketClass:number", "baselineCargo:string", "toll:string", "tariff:string", "consignments:string", "passengers:string"] },
    tariffProse: { shape: "record", columns: ["preciousDie:string", "commonDie:string"] },
    moorageRates: { shape: "gridRows", keyField: "kind", columns: ["kind:string", "berth:string", "anchor:string"] },
    merchandiseTypes: { shape: "gridRows", keyField: "type", columns: ["type:string", "byMarketClass:json", "container:string", "pricePerStone:number", "priceStep:number", "tier:string"] },
  },
};

export default catalog;
