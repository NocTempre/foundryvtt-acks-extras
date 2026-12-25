// @ts-check
/** Syndicates and their hijinks, read from the `hijinks` document (RR 360-369). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "hijinks",
  tables: {
    hideouts: { shape: "gridRows", keyField: "marketClass", columns: ["marketClass:integer", "members:integer", "valueGp:integer", "level:integer"], nullKeys: ["members", "valueGp", "level"] },
    kinds: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "name:string", "skill:string", "outcome:string", "planned:boolean", "per:choice", "payDice:string", "payGp:integer", "payZeroGp:integer", "payShare:integer", "hasty:boolean", "hastyDice:string", "hastyGp:integer", "hastyChance:integer", "againstAc:integer", "victimPenalty:integer", "aids:string", "aidBonus:integer", "particular:integer", "extraPenalty:integer", "charge1:string", "charge2:string", "charge3:string"],
      choices: { per: ["perpetrator", "victim", "none"] },
      nullKeys: ["payGp", "payZeroGp", "hastyGp", "hastyChance", "againstAc", "victimPenalty", "aidBonus", "particular", "extraPenalty"],
    },
    memberTribute: { shape: "gridRows", keyField: "level", columns: ["level:integer", "gp:integer"], nullKeys: ["gp"] },
    times: { shape: "gridRows", keyField: "level", columns: ["level:integer", "plan:string", "perform:string", "layLow:string", "hasty:string"] },
    crimes: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "name:string", "waitDice:string", "waitUnit:choice", "severity:integer", "punitive:string", "punitiveGp:integer", "standard:string", "standardGp:integer", "lesser:string", "lesserGp:integer"],
      choices: { waitUnit: ["days", "weeks", "months"] },
      nullKeys: ["severity", "punitiveGp", "standardGp", "lesserGp"],
    },
    verdicts: { shape: "gridRows", keyField: "name", columns: ["name:string", "min:integer", "max:integer", "punishment:choice"], choices: { punishment: ["punitive", "standard", "lesser", "none", "damages"] }, nullKeys: ["min", "max"] },
    management: { shape: "gridRows", keyField: "name", columns: ["name:string", "min:integer", "max:integer"], nullKeys: ["min", "max"] },
    figures: { shape: "record", columns: ["caughtBy:integer", "caughtLow:integer", "hotBy:integer", "hotLow:integer", "feeZeroGp:integer", "lawyer1Gp:integer", "lawyer2Gp:integer", "lawyer3Gp:integer", "branded:integer", "maimed:integer", "proscribed:integer", "dayGp:integer", "weekGp:integer", "monthGp:integer", "yearGp:integer", "dayPenalty:integer", "crewPenalty:integer", "ruffianLevel1:integer", "ruffianBonus1:integer", "ruffianLevel2:integer", "ruffianBonus2:integer", "chargeLow:integer", "chargeMid:integer", "evidenceFor:string", "evidenceAgainst:string", "chargeDie:string", "briberCaughtLow:integer", "briberDay:integer", "briberWeek:integer", "briberMonth:integer", "bribeWeek:integer", "bribeMonth:integer", "bribeYear:integer", "levelEach:integer"] },
  },
};

export default catalog;
