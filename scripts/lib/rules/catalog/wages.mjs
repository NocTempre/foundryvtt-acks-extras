// @ts-check
/**
 * The wages document's tables: what a hireling and a troop cost, and how they hold.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "wages",
  tables: {
    henchmanWageByLevel: { shape: "records", columns: ["wage:number"], wrap: "byLevel", bare: "wage" },
    signingBonus: { shape: "record", columns: ["proficient:json", "nonProficient:json"] },
    mercenaryWages: { shape: "rows", columns: ["type:string", "wages:json", "morale:number"] },
    henchmanLimit: { shape: "record", columns: ["base:number"] },
    employerLevelCap: { shape: "bands", band: { cols: ["cap", "perLevel"], nullOpen: true }, columns: ["cap:number", "perLevel:number"], wrap: "rungs" },
    levelMorale: { shape: "record", columns: ["fromLevel:number", "fromBonus:number", "reachLevel:number", "reachBonus:number"] },
    officerMorale: { shape: "record", columns: ["modifier:number"] },
    specialistMorale: { shape: "record", columns: ["standard:number", "crew:number", "navigators:number"] },
    treasureShare: { shape: "record", columns: ["share:number"] },
    xpShare: { shape: "record", columns: ["share:number"] },
    earnings: { shape: "gridRows", keyField: "proficiency", columns: ["proficiency:string", "unit:choice", "rank1:string", "rank2:string", "rank3:string", "each:boolean"], choices: { unit: ["day", "week", "month"] }, nullKeys: ["rank2", "rank3"] },
    livingStandards: { shape: "gridRows", keyField: "standard", columns: ["standard:string", "from:number", "to:number"], nullKeys: ["to"] },
    livingExpenses: { shape: "record", columns: ["maxShare:number", "rentDivisor:number", "warhorsesPerLevel:number", "dogsPerLevel:number"] },
    commandCapacity: { shape: "record", columns: ["platoonInfantry:number", "platoonCavalry:number", "platoonLevel:number", "halfInfantry:number", "halfCavalry:number", "halfLevel:number", "squadInfantry:number", "squadCavalry:number", "squadLevel:number"] },
    baseLoyalty: { shape: "record", columns: ["mercenaryOfficers:number"] },
    mercenaryOfficers: { shape: "rows", columns: ["title:string", "level:number", "moraleModifier:number", "wage:number", "leadershipAbility:number", "strategicAbility:number", "proficiencies:string"] },
    demiHumanTroops: { shape: "rows", columns: ["key:string", "people:string", "ac:number", "acMount:number", "move:number", "hd:string", "hdMount:string", "hp:number", "hpMount:number", "attacks:string", "damage:string", "saveClass:string", "saveLevel:number", "morale:number", "battleRating:number", "wage:number", "note:string", "type:string", "loadout:string", "veteran:boolean", "mounted:boolean"] },
    humanTroops: { shape: "rows", columns: ["key:string", "ac:number", "acMount:number", "move:number", "hd:string", "hdMount:string", "hp:number", "hpMount:number", "attacks:string", "damage:string", "saveClass:string", "saveLevel:number", "morale:number", "battleRating:number", "wage:number", "note:string", "type:string", "loadout:string", "veteran:boolean", "mounted:boolean", "crewed:boolean"], optional: ["crewed"] },
    humanTroopsVeteran: { shape: "rows", columns: ["key:string", "ac:number", "acMount:number", "move:number", "hd:string", "hdMount:string", "hp:number", "hpMount:number", "attacks:string", "damage:string", "saveClass:string", "saveLevel:number", "morale:number", "battleRating:number", "wage:number", "note:string", "type:string", "loadout:string", "veteran:boolean", "mounted:boolean", "crewed:boolean"], optional: ["crewed"] },
    veteranShare: { shape: "record", columns: ["share:number"] },
    eliteTroops: { shape: "record", columns: ["wageExtra:number", "wageEvery:number", "wageMin:number"] },
    eliteMarines: { shape: "record", columns: ["share:number", "wageExtra:number"] },
    commonGear: { shape: "lists" },
    manualOfArms: { shape: "record", columns: ["capacity:number", "lightRanks:number", "heavyRanks:number", "inspectTurns:number", "inspectPer:number", "inspectBonus:number", "inspectLasts:number", "inspectUnit:string"] },
    conscriptPool: { shape: "record", columns: ["pool:number"] },
    troopTraining: { shape: "rows", columns: ["type:string", "timeValue:number", "timeUnit:string", "marshal:string", "training:number", "equipment:number", "totalTroop:number", "totalUnit:number"] },
  },
};

export default catalog;
