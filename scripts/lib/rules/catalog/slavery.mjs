// @ts-check
/**
 * The slavery document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "slavery",
  tables: {
    commonSlaves: { shape: "record", columns: ["laborerCost:number", "laborerUpkeep:number", "laborerLoyalty:number", "laborerConstructionSp:number", "laborersPerFamily:number", "domainMoralePct1:number", "domainMoralePenalty1:number", "domainMoralePct2:number", "domainMoralePenalty2:number", "domainMoralePct3:number", "domainMoralePenalty3:number", "householdCost:number", "householdUpkeep:number", "householdLoyalty:number", "pleasureCost:json", "pleasureUpkeep:number", "pleasureMorale:number", "professionalWageMult:number", "professionalLess:number", "professionalUpkeep:number", "professionalLoyalty:number", "hirelingDisplacement:json"] },
    slaveTroopCosts: { shape: "rows", columns: ["type:string", "costs:json"] },
    slaveLoyalty: { shape: "record", columns: ["enslavedAsAdult:number", "trainerBonus:number", "liberatedFanaticLoyalty:number", "liberatedUpkeep:number"] },
    soldierRules: { shape: "record", columns: ["mercenaryDisplacement:json", "upkeep:number", "ogreUpkeep:number", "indoctrinationYears:number", "indoctrinationUpkeep:number", "marshalWage:number", "marshalPer:number"] },
  },
};

export default catalog;
