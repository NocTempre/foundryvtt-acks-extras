// @ts-check
/** What an experiment gains and risks, read from the `experiments` document (RR 110, 408-420). */

/** @type {import("../catalog.mjs").DocCatalog} */
const catalog = {
  doc: "experiments",
  tables: {
    ability: { shape: "gridRows", keyField: "id", columns: ["id:string", "levels:integer", "failMax:integer"], nullKeys: ["levels", "failMax"] },
    advantages: { shape: "gridRows", keyField: "id", columns: ["id:string", "value:integer"], nullKeys: ["value"] },
    methods: { shape: "gridRows", keyField: "id", columns: ["id:string", "degree:integer", "name:string", "advantages:integer", "mishap:string", "assistant:string", "level:integer"], nullKeys: ["advantages", "level"] },
    degrees: { shape: "gridRows", keyField: "id", columns: ["id:string", "degree:integer", "name:string", "over:integer", "level:integer"], nullKeys: ["over", "level"] },
    results: {
      shape: "gridRows",
      keyField: "id",
      columns: ["id:string", "name:string", "first:string", "second:string", "third:string", "firstCount:integer", "firstDice:string", "secondCount:integer", "secondDice:string", "thirdCount:integer", "thirdDice:string"],
      nullKeys: ["firstCount", "secondCount", "thirdCount"],
    },
    mishaps: { shape: "gridRows", keyField: "id", columns: ["id:string", "kind:string", "roll:integer", "first:string", "second:string", "third:string", "firstMutation:string", "secondMutation:string", "thirdMutation:string", "firstSignature:string", "secondSignature:string", "thirdSignature:string"] },
    mutations: { shape: "gridRows", keyField: "id", columns: ["id:string", "roll:integer", "text:string"] },
    signatures: { shape: "gridRows", keyField: "id", columns: ["id:string", "roll:integer", "text:string"] },
    abilities: { shape: "gridRows", keyField: "id", columns: ["id:string", "roll:integer", "text:string"] },
  },
};

export default catalog;
