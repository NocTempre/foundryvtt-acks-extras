// @ts-check
/** What a settlement's buildings are, who is in them and how they are made, read from the `buildings` document (JJ 223-232). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "buildings",
  tables: {
    types: { shape: "gridRows", keyField: "id", columns: ["id:string", "size:string", "type:string", "name:string", "min:integer", "max:integer"] },
    occupants: { shape: "gridRows", keyField: "id", columns: ["id:string", "who:string", "workshop:string"], nullKeys: ["workshop"] },
    people: { shape: "gridRows", keyField: "id", columns: ["id:string", "where:string", "calling:string", "name:string", "note:string", "min:integer", "max:integer"], nullKeys: ["note"] },
    callings: { shape: "gridRows", keyField: "id", columns: ["id:string", "list:string", "name:string", "note:string", "min:integer", "max:integer"], nullKeys: ["note"] },
    npcClasses: { shape: "gridRows", keyField: "id", columns: ["id:string", "path:string", "name:string", "min:integer", "max:integer"] },
    levels: { shape: "gridRows", keyField: "level", columns: ["level:integer", "min:integer", "max:integer"] },
    depots: { shape: "gridRows", keyField: "id", columns: ["id:string", "kinds:string", "dice:string", "gp:integer", "workers:string", "chance:integer"], nullKeys: ["gp", "chance"] },
    shows: { shape: "gridRows", keyField: "min", columns: ["min:integer", "max:integer", "name:string", "patrons:string"], nullKeys: ["patrons"] },
    pens: { shape: "gridRows", keyField: "id", columns: ["id:string", "holds:string", "min:integer", "max:integer"] },
    walls: { shape: "gridRows", keyField: "id", columns: ["id:string", "district:string", "name:string", "order:integer", "masonry:boolean", "min:integer", "max:integer"] },
    roofs: { shape: "gridRows", keyField: "id", columns: ["id:string", "district:string", "name:string", "order:integer", "masonry:boolean", "min:integer", "max:integer"] },
    figures: { shape: "record", columns: ["small:integer", "medium:integer", "large:integer", "huge:integer", "splitMedium:integer", "splitMediumDice:string", "splitLarge:integer", "splitLargeDice:string", "splitHuge:integer", "splitHugeDice:string", "shopDie:string", "storeTo:integer", "penDie:string", "largeBonus:integer", "hugeBonus:integer", "coinFactor:number", "goodsDie:string"] },
  },
};

export default catalog;
