// @ts-check
/**
 * The harvest document's plain tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "harvest",
  tables: {
    identify: { shape: "record", columns: ["proficiencies:json", "turns:integer", "unusualDie:string", "unusualOn:integer"] },
    appraise: { shape: "record", columns: ["proficiencies:json"] },
    harvesting: { shape: "record", columns: ["freeParts:json", "freeTurns:integer", "perValue:integer", "minTurns:integer"] },
    storage: { shape: "record", columns: ["lossPct:integer", "lossFeet:integer", "lossTurns:integer", "jarCost:integer", "jarStoneGp:integer", "greatSouledTimes:integer"] },
    horns: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "count:integer", "part:string", "stoneGp:integer", "dice:string", "silver:boolean"] },
    feathers: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "countDice:string", "perStone:integer", "dice:string", "silver:boolean"] },
    furs: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "sixths:integer", "gp:number"] },
    hides: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "sixths:integer", "gp:number"] },
    dressing: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "poundsPerTurn:integer", "stonePerPound:number", "gpPerStone:number"] },
    goods: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "dice:string", "weight:integer", "weightByPelt:boolean", "pelts:integer", "peltsByWeight:boolean"] },
    peltScores: { shape: "gridRows", keyField: "id", columns: ["id:string", "from:integer", "to:integer", "pct:integer"] },
    bodyRules: {
      shape: "record",
      columns: ["hornRounds:integer", "hornTurns:integer", "hornTrades:json", "clawScore:integer", "clawGp:integer", "clawTurns:integer", "featherTurns:integer", "trades:json", "untrainedTimes:integer", "untrainedShare:number", "hireSp:integer", "hireHours:integer", "damagedGp:integer", "baby:integer", "juvenile:integer", "adolescent:integer", "ordinaryModifiers:integer", "least:integer", "fierceHitDice:integer", "fierceAttacks:integer", "weakestHitDice:number"],
    },
  },
};

export default catalog;
