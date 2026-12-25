// @ts-check
/** What a construction project costs, who may work on it and what magic adds, read from the `sites` document (RR 174-177). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "sites",
  tables: {
    materials: { shape: "gridRows", keyField: "material", columns: ["material:string", "name:string", "gpPerCf:number", "lbsPerCf:number", "damagedAs:string", "per:number"], nullKeys: ["lbsPerCf"] },
    complexities: { shape: "gridRows", keyField: "name", columns: ["name:string", "times:integer"] },
    figures: { shape: "record", columns: ["crewJourneymen:integer", "crewApprentices:integer", "loadPer:integer", "typicalHeads:integer", "typicalGp:integer", "siegeGp:integer", "engineerGp:integer", "mostHeads:integer", "fullHeads:integer", "boughtPct:integer", "curved:integer", "floorPer:integer", "perimeterPer:integer", "wallPer:integer", "upkeepSp:integer", "upkeepCf:integer", "wearCf:integer", "moveTurns:integer", "moveGp:integer", "mudPct:integer", "mouldPct:integer", "wallGp:integer", "faceGp:integer", "hugeTowerHeads:integer", "largeTowerHeads:integer", "engineHeads:integer", "vesselHeads:integer", "crowdedPct:number", "scavengedShare:number", "mudDice:string"] },
  },
};

export default catalog;
