// @ts-check
/**
 * The character generation document: the attribute method's groups, the one-pool variants (three ordinal rows), what may be done to rolled scores, the starting-template die and the starting-age rows (three label and formula bands to a line).
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "chargen",
  tables: {
    standard: { shape: "record", columns: ["pool1:string", "count1:integer", "floor1:integer", "pool2:string", "lastSlot2:integer", "floor2:integer", "pool3:string"] },
    variants: { shape: "record", columns: ["name1:string", "pool1:string", "name2:string", "pool2:string", "name3:string", "pool3:string"] },
    scoreChanges: { shape: "record", columns: ["bonusPool:string", "cap:integer", "give:integer", "gain:integer", "floor:integer"] },
    templateDie: { shape: "record", columns: ["die:string"] },
    startingAge: { shape: "lines", columns: ["label1:string", "formula1:string", "label2:string", "formula2:string", "label3:string", "formula3:string"] },
  },
};

export default catalog;
