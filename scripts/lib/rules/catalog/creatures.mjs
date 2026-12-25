// @ts-check
/** What a monster's attributes, Hit Dice and age change, and how one is tamed and trained, read from the `creatures` document (MM 349-357). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "creatures",
  tables: {
    growthSizes: { shape: "gridRows", keyField: "id", columns: ["id:string", "maximum:integer"] },
    growthAges: { shape: "gridRows", keyField: "id", columns: ["id:string", "ac:integer", "speed:integer", "hdPct:number", "loadPct:number", "damagePct:number", "score:integer", "smaller:integer", "dice:json"] },
    ageAttacks: { shape: "gridRows", keyField: "id", columns: ["id:string", "average:number"] },
    creatureRules: {
      shape: "record",
      columns: [
        "loadPart:integer", "humanoidLoadPart:integer", "tricks:integer", "trickLeast:integer", "trickMost:integer", "speechFrom:integer",
        "speedFeet:integer", "speedPer:integer", "combatShare:number", "miles:number", "startClass:integer", "startGeneral:integer", "agelessYears:json",
        "xp:integer", "xpEach:integer", "xpTimes:number", "roundOver:integer", "roundTo:integer", "sapientBeyond:integer", "beyondHp:integer",
        "throwPer:integer", "acEvery:integer", "acTimes:number", "damage:integer", "tricksEach:integer",
        "youngXp:integer", "youngXpEach:integer", "hpPerDie:integer", "hpToDie:integer",
        "ageSpeedPer:integer", "babySizes:integer", "juvenileSizes:integer", "perHitPoint:number", "speedStep:integer", "leastHd:number", "leastHp:integer", "leastMorale:integer",
      ],
    },
    trainingRules: {
      shape: "record",
      columns: [
        "domesticTame:number", "domesticTrick:number", "wildTame:number", "wildTrick:number", "laterShare:number", "trickDice:string",
        "rankDomestic:integer", "rankWild:integer", "rankDire:integer", "rankMonstrous:integer", "atOnce:integer", "aloneTricks:integer", "handOne:integer",
        "spirit:integer", "spiritMost:integer", "meetBonus:integer", "approachBonus:integer", "meetTarget:integer", "bondTricks:integer", "estrangedTimes:number", "estrangedSpirit:integer",
      ],
    },
    roleRules: { shape: "gridRows", keyField: "id", columns: ["id:string", "tricks:integer", "able:integer", "unable:integer"] },
    trickRows: { shape: "gridRows", keyField: "id", columns: ["id:string", "label:string", "text:string"] },
    raceTraining: { shape: "gridRows", keyField: "id", columns: ["id:string", "race:string", "bond:string", "estranged:string"] },
  },
};

export default catalog;
