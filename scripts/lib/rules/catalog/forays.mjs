// @ts-check
/** Dungeons and wilderness encounters settled by one roll, read from the `forays` document (JJ 275-286). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "forays",
  tables: {
    steps: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "modifier:integer"] },
    strengths: { shape: "gridRows", keyField: "level", columns: ["level:integer", "s1:string", "s2:string", "s3:string", "s4:string", "s5:string", "s6:string", "s7:string"] },
    sizes: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "name:string", "encounters:string", "restock:string", "rollMin:integer", "rollMax:integer", "travel:string", "unit:string"],
      nullKeys: ["rollMin", "rollMax"],
    },
    attempts: { shape: "gridRows", keyField: "id", columns: ["id:string", "min:integer", "max:integer", "step:integer"] },
    outcomes: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer", "wounds:string", "share:integer"], nullKeys: ["min", "max", "share"] },
    levels: {
      shape: "gridRows",
      keyField: "level",
      columns: ["level:integer", "xp:integer", "gp:integer", "magicGp:integer", "letter:string", "rollMin:integer", "rollMax:integer", "monsterMin:integer", "divisor:integer"],
      nullKeys: ["xp", "gp", "magicGp", "rollMin", "rollMax", "monsterMin", "divisor"],
    },
    quotients: { shape: "gridRows", keyField: "id", columns: ["id:string", "max:number", "step:integer"] },
    figures: {
      shape: "record",
      columns: [
        "moreEvery:integer", "moreStep:integer", "partyMin:integer", "partyMost:integer", "offTable:integer", "someFrom:integer", "someBonus:integer", "manyFrom:integer", "manyBonus:integer",
        "partialShare:number", "hirelingXp:number", "hirelingGp:number", "againPenalty:integer", "roleMissing:integer", "rolesAll:integer", "wellPrepared:integer", "poorlyPrepared:integer", "civilizedTimes:integer", "borderlandsTimes:integer", "outlandsTimes:integer",
        "unknownMost:integer", "scoutShare:number", "scoutMost:integer", "expeditionBy:integer", "quotientBy:integer", "quotientTimes:integer",
        "leaderLevel:integer", "humanLevel:integer", "armyBy:integer", "armyMost:integer", "wearyPenalty:integer", "scalingBy:integer", "unitLoss:integer", "unitRecovers:integer", "recoverWeeks:integer", "attrition:integer", "unitRound:number",
        "troopXp:integer", "lairTimes:integer", "rearLevels:integer", "laterPenalty:integer", "splitFrom:integer", "splitChance:integer", "splitLeast:integer", "splitPenalty:integer",
        "dice:string", "splitDice:string",
      ],
    },
  },
};

export default catalog;
