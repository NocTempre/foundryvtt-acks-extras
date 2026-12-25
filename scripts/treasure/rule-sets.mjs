/**
 * The rules documents the treasure feature reads, as data. `hoard` is a
 * treasure type's deal: the hoard tables and the pages they were read from.
 * `deal` is the deal panel a pot's staging and a fight-over card's Deal block
 * draw: the hoard types and each style's page (`treasure`) and the arms
 * columns with their page (`magicItemTables`), and the gold a lair's experience
 * is worth (`stocking`). A magic card's roll enters the
 * magic items' own set (`magic-items/rule-sets.mjs`).
 */
export default {
  hoard: { docs: ["treasure"] },
  deal: { docs: ["treasure", "magicItemTables", "stocking"] },
};
