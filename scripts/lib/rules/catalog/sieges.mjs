// @ts-check
/** What a stronghold holds, what wears it down and the throws of an assault, read from the `sieges` document (RR 473-485). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "sieges",
  tables: {
    bombard: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "wood:integer", "stone:integer", "shots:integer", "ammo:integer", "range:integer"], nullKeys: ["wood", "stone", "shots", "ammo", "range"] },
    spells: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "woodBase:string", "woodTimes:number", "stoneBase:string", "stoneTimes:number"] },
    engines: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "size:integer", "br:number"], nullKeys: ["size", "br"] },
    distances: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "artillery:string", "artilleryFeet:integer", "missile:string", "missileFeet:integer", "melee:string", "meleeFeet:integer"] },
    advantages: { shape: "gridRows", keyField: "id", columns: ["id:string", "from:integer"] },
    duration: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "name:string", "max:integer", "c1:integer", "c2:integer", "c3:integer", "c4:integer", "c5:integer", "c6:integer", "c7:integer", "c8:integer", "c9:integer", "c10:integer", "c11:integer", "c12:integer", "c13:integer", "c14:integer"],
      nullKeys: ["max", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8", "c9", "c10", "c11", "c12", "c13", "c14"],
    },
    sites: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "times:integer"], nullKeys: ["times"] },
    bonus: { shape: "gridRows", keyField: "id", columns: ["id:string", "name:string", "per:integer", "units:integer"], nullKeys: ["units"] },
    dice: { shape: "record", columns: ["mine:string", "arson:string"] },
    figures: { shape: "record", columns: ["gpPerShp:integer", "shpPerUnit:integer", "woodShare:number", "breach:integer", "unitsPer:integer", "shipsPer:number", "feetPer:integer", "minUnits:integer", "minShips:integer", "wallGp:integer", "wallFeet:integer", "encircled:integer", "stores:integer", "storesWeeks:integer", "storesPrep:integer", "storesMost:integer", "smuggled:integer", "sabotaged:integer", "extra:integer", "spellWood:integer", "spellStone:integer", "spellFeet:integer", "hugeWood:number", "hugeStone:number", "giganticStone:number", "mineGp:integer", "mineTimes:integer", "petardTimes:integer", "accident:integer", "arsonTimes:integer", "arsonStone:integer", "repairWood:integer", "repairStone:integer", "repairShare:number", "artillery:integer", "missile:integer", "melee:integer", "repeats:integer", "wall:integer", "mounted:number", "hook:integer", "through:integer", "climbing:integer", "defending:integer"] },
  },
};

export default catalog;
