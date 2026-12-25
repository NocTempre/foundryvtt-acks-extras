// @ts-check
/**
 * The rulebook's structures coming into a world, offline (`importStructures`):
 * one item per row of the building grids, a held one passed over. Every row is invented.
 *
 * Usage: node tools/importer/test-structure-import.mjs
 */
import assert from "node:assert/strict";
import { passed, test, testAsync } from "../suite.mjs";
import { gameOver, itemClass, itemShelf, MockFolder, noticesTo } from "./world-mock.mjs";

const { packs, shelf } = itemShelf();
const MockItem = itemClass(packs);
Object.assign(globalThis, {
  ui: noticesTo([]), game: gameOver(packs), Item: MockItem, Folder: MockFolder,
  CONFIG: { Item: { dataModels: { "acks-extras.structure": Object } } },
  foundry: { data: { validators: { isValidId: () => false } }, utils: { getDocumentClass: () => MockItem, deepClone: structuredClone, escapeHTML: String, setProperty: () => true }, applications: { api: {} } },
});
const { registerTable } = await import("../../scripts/lib/tables.mjs");
const { importStructures, structureOfRow } = await import("../../scripts/importer/importing/structures.mjs");
const { heldStructures, withStructureItems } = await import("../../scripts/importer/importing/domain-structures.mjs");
const { coversFigure } = await import("../../scripts/importer/held-edits.mjs");
const row = (/** @type {string} */ label, /** @type {object} */ more = {}) => ({ label, cost: "1,200gp", structuralHp: 33, armorClass: 4, unitCapacity: "-", ...more });

test("a row's cells become figures: silver is gold's fraction, a dash is blank, a range gives its first", () => {
  assert.deepEqual(structureOfRow(row("Hut")), { name: "Hut", costGp: 1200, shp: 33, ac: 4, unitCapacity: null, note: "" });
  assert.deepEqual([structureOfRow(row("Fence", { cost: "15sp" })).costGp, structureOfRow(row("Pit", { cost: "" })).costGp], [1.5, null]);
  const ranged = structureOfRow(row("Bank", { unitCapacity: "2.5 – 7" }));
  assert.deepEqual([ranged.unitCapacity, ranged.note.endsWith(": 2.5 – 7")], [2.5, true]);
  const added = structureOfRow(row("Drain", { cost: "+30gp" }));
  assert.deepEqual([added.costGp, added.note.endsWith(": +30gp")], [30, true], "an addition to another structure says so");
  assert.equal(structureOfRow(row("Den", { unitCapacity: 0 })).unitCapacity, 0);
});

await testAsync("with no table there is nothing to make; with one, each row is made once", async () => {
  assert.equal((await importStructures({ quiet: true })).length, 0);
  registerTable({ id: "structures", tables: { strongholds: { row1: row("Hut"), row2: row("Bank") }, civilian: { row1: row("Shed") } } });
  assert.equal((await importStructures({ quiet: true })).length, 3);
  assert.equal((await importStructures({ quiet: true })).length, 0);
  assert.deepEqual([...shelf.docs.values()].map(({ name, type }) => [name, type]), [["Hut", "acks-extras.structure"], ["Bank", "acks-extras.structure"], ["Shed", "acks-extras.structure"]]);
});

/** What a repair compares and writes, over a domain that holds these structures. */
const domain = (/** @type {{id: string, name: string, system: object}[]} */ ...items) => ({ items: items.map((item) => ({ ...item, type: "acks-extras.structure", img: "" })) });
const page = { system: { gmNotes: "", structures: [{ id: "p1", name: "Hut", costGp: 90 }, { id: "p2", name: "Hut", costGp: 40 }] } };

test("a repair finds the page's figures on items it made itself, sees a hand's change, and fills a domain with none", () => {
  const made = domain({ id: "i1", name: "Hut", system: { costGp: 90 } }, { id: "i2", name: "Hut", system: { costGp: 40 } });
  assert.equal(coversFigure(heldStructures(made, page), page.system.structures), true);
  const worn = domain({ id: "i1", name: "Hut", system: { costGp: 70 } }, { id: "i2", name: "Hut", system: { costGp: 40 } });
  assert.equal(coversFigure(heldStructures(worn, page), page.system.structures), false);
  assert.equal(coversFigure(heldStructures(domain({ id: "i1", name: "Hut", system: { costGp: 90 } }), page), page.system.structures), false, "one deleted is a hand's change");
  assert.equal(heldStructures(domain(), page), undefined);
});

test("the build carries its structures as the import's own items, and none where the list was kept", () => {
  const { system, items } = withStructureItems(page);
  assert.deepEqual([Object.keys(system), items?.map(({ flags }) => flags)], [["gmNotes"], [{ "acks-extras": { minted: true } }, { "acks-extras": { minted: true } }]]);
  assert.equal("items" in withStructureItems({ system: { gmNotes: "" } }), false);
});

console.log(`test-structure-import: ${passed} cases passed.`);
