// @ts-check
/** What pricing a magic item by its effects takes, read from the `itemDesign` document (RR 391-392; TT 18, 288-296). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "itemDesign",
  tables: {
    effects: { shape: "gridRows", keyField: "id", columns: ["id:string", "kind:string", "name:string", "gp:number", "times:number", "level:integer"], nullKeys: ["gp", "times", "level"] },
    implements: { shape: "gridRows", keyField: "id", columns: ["id:string", "least:integer", "most:integer", "casterLevel:integer"], nullKeys: ["least", "most", "casterLevel"] },
    rarities: { shape: "gridRows", keyField: "id", columns: ["id:string", "most:number", "pages:integer", "worth:number"], nullKeys: ["most", "pages", "worth"] },
    rules: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "second:number", "third:number", "rest:number", "foe:number", "darts:integer", "arrows:integer", "drawbackPower:number", "drawbackItem:number", "consumed:number", "moderate:number", "challenging:number", "cursedBonus:integer", "potionChoice:integer"],
      nullKeys: ["second", "third", "rest", "foe", "darts", "arrows", "drawbackPower", "drawbackItem", "consumed", "moderate", "challenging", "cursedBonus", "potionChoice"],
    },
  },
};

export default catalog;
