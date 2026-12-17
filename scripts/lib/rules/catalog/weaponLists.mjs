// @ts-check
/**
 * The weapon lists document: the noun lists, option lists and thrown kinds the weapon rows are placed against.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "weaponLists",
  tables: {
    category: { shape: "jsonMap" },
    options: { shape: "jsonMap" },
    focus: { shape: "jsonMap" },
    damageType: { shape: "jsonMap" },
    throwables: { shape: "jsonMap" },
    twoHands: { shape: "jsonList" },
  },
};

export default catalog;
