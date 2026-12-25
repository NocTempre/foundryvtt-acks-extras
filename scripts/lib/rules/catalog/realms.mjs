// @ts-check
/** How big a realm of each kind is and how it divides among its vassals, read from the `realms` document (JJ 197-209). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "realms",
  tables: {
    kinds: {
      shape: "gridRows",
      keyField: "kind",
      columns: ["kind:string", "level:string", "lowFamilies:integer", "highFamilies:integer", "lowHexes:integer", "highHexes:integer", "own:integer", "strongholdGp:integer", "lowIncome:integer", "highIncome:integer", "lowUrban:integer", "highUrban:integer", "lowVassals:integer", "highVassals:integer"],
      nullKeys: ["level", "lowVassals", "highVassals"],
    },
    settlements: { shape: "gridRows", keyField: "families", columns: ["families:integer", "name:string", "low:integer", "high:integer", "marketClass:integer"] },
    densities: { shape: "gridRows", keyField: "name", columns: ["name:string", "hex:integer"] },
    figures: { shape: "record", columns: ["capitalLow:integer", "capitalHigh:integer", "frontier:integer", "civilized:integer", "borderlands:integer"] },
  },
};

export default catalog;
