// @ts-check
/** Who of note lives in a settlement and what it holds by its size, read from the `towns` document (JJ 213-221). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "towns",
  tables: {
    rosters: { shape: "gridRows", keyField: "id", columns: ["id:string", "marketClass:integer", "level:integer", "fighter:number", "crusader:number", "thief:number", "mage:number", "explorer:number", "venturer:number"] },
    sizes: { shape: "gridRows", keyField: "families", columns: ["families:integer", "name:string", "density:integer", "circular:string", "linear:string", "rectangular:string"] },
    markets: {
      shape: "gridRows",
      keyField: "marketClass",
      columns: ["marketClass:integer", "families:integer", "moorage:integer", "loan:integer", "venture:integer", "deposit:integer", "members:integer", "boss:integer", "syndicate:integer", "guild:integer", "treasury:integer"],
      nullKeys: ["guild"],
    },
    figures: { shape: "record", columns: ["storySeats:integer", "seatGp:integer", "smallEach:integer", "middleBase:integer", "middleEach:integer", "middleOver:integer", "largeBase:integer", "largeEach:integer", "largeOver:integer", "hugeBase:integer", "hugeEach:integer", "hugePer:integer", "hugeOver:integer", "per:integer", "facility:integer", "treasuryWeeks:string", "bookGp:integer", "spellBase:integer"] },
  },
};

export default catalog;
