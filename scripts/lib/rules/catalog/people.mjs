// @ts-check
/**
 * The people document's plain tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "people",
  tables: {
    classRestrictions: { shape: "records", columns: ["sex:string"], wrap: "classes" },
    hirelingAttributes: { shape: "scalar", type: "string" },
    ageByClass: { shape: "cells", columns: ["level:integer", "track:string", "age:integer"] },
    proficienciesByAge: { shape: "cells", form: "tuple", columns: ["count:integer", "race:string", "from:integer", "to:integer"] },
    hd0: { shape: "gridRows", keyField: "race", columns: ["race:string", "noncombatant:string", "commoner:string", "militia:string", "fighter1:string"], nullKeys: ["noncombatant", "commoner", "militia", "fighter1"] },
  },
};

export default catalog;
