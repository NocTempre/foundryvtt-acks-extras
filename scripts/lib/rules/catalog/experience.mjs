// @ts-check
/**
 * The experience document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "experience",
  tables: {
    keyAttributeXp: { shape: "bands", band: { cols: ["bonus"], nullOpen: true }, columns: ["bonus:number"] },
    reserveRate: { shape: "figure", type: "number" },
    funeralRate: { shape: "figure", type: "number" },
    bankFee: { shape: "figure", type: "number" },
    zeroLevelXp: { shape: "record", columns: ["assumed:number", "base:number", "perProficiency:number"] },
    implicitSlots: { shape: "figure", type: "integer" },
  },
};

export default catalog;
