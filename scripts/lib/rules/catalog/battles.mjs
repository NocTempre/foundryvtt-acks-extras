// @ts-check
/** What a unit is worth in battle and the throws a battle is fought by, read from the `battles` document (RR 461-471). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "battles",
  tables: {
    ratings: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "name:string", "human:number", "dwarf:number", "elf:number", "kobold:number", "goblin:number", "orc:number", "hobgoblin:number", "gnoll:number", "lizardman:number", "bugbear:number", "ogre:number"],
      nullKeys: ["human", "dwarf", "elf", "kobold", "goblin", "orc", "hobgoblin", "gnoll", "lizardman", "bugbear", "ogre"],
    },
    attack: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "value:integer"], nullKeys: ["value"] },
    stakes: { shape: "gridRows", keyField: "br", columns: ["br:number", "name:string"] },
    distances: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "missile:string", "missileFeet:integer", "melee:string", "meleeFeet:integer"] },
    moraleBands: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "min:integer", "max:integer"], nullKeys: ["min", "max"] },
    moraleModifiers: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "value:integer", "share:number"], nullKeys: ["value", "share"] },
    pursuit: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "target:integer"], nullKeys: ["target"] },
    figures: { shape: "record", columns: ["unitMen:integer", "unitLarge:integer", "unitGigantic:integer", "unitsLeast:integer", "missileMedium:integer", "withdrawShare:number", "leadershipMost:integer", "leadershipBase:integer", "leadershipPer:integer", "strategicLeast:integer", "strategicMost:integer", "strategicPer:integer", "calamityLost:integer", "calamityMore:integer", "restWeeks:integer", "goodAt:integer", "goodBr:number", "greatAt:integer", "greatBr:number", "missile:integer", "melee:integer", "groups:integer", "open:integer", "broken:integer", "close:integer", "loose:number", "heroPer:integer", "heroRound:number", "classAbilities:integer", "casterAbilities:integer", "breakShare:number", "waver:number", "rally:number", "unscreened:integer", "perTurn:integer", "always:integer", "destroyedDead:integer", "routedDead:integer", "routedHurt:integer", "deserted:integer", "taken:integer", "winnerOfficer:integer", "loserOfficer:integer", "wageMonths:integer", "prisonerGp:integer", "leaderShare:integer", "troopXp:integer"] },
  },
};

export default catalog;
