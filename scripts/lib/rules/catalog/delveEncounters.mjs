// @ts-check
/**
 * The delveEncounters document's tables.
 * @type {import("../catalog.mjs").DocCatalog}
 */
const catalog = {
  doc: "delveEncounters",
  tables: {
    every: { shape: "figure", type: "number" },
    target: { shape: "figure", type: "number" },
    levelRate: { shape: "figure", type: "number" },
    die: { shape: "figure", type: "string" },
    monsterLevels: { shape: "grid", band: { humanText: "level", cols: ["level"] }, columns: ["level:integer"], ownDie: true, leads: "monsterLevel" },
    wandering: { shape: "grid", band: { text: "name", textKey: "name" }, ownDie: true },
    distance: { shape: "figure", type: "string" },
  },
};

export default catalog;
