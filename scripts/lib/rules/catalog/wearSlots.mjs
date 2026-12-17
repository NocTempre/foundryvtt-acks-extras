// @ts-check
/**
 * The wear slots' one table: how many magic rings one wearer benefits from.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "wearSlots",
  tables: {
    ringCapacity: { shape: "record", columns: ["capacity:number"] },
  },
};

export default catalog;
