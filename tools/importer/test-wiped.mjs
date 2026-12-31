// @ts-check
/**
 * What a repair deleted is held against what its import made again: an item of a place's own keeps its number, also
 * where the browser closed in between; what is still missing is named and fails its step; what a standing place made for
 * itself stays, and no price row is merged into it; and an import that reads no rules table still reads what races are built from. No Foundry; the world is
 * a mocked Item shelf, and every name is invented.
 *
 * Usage: node tools/importer/test-wiped.mjs
 */
import assert from "node:assert/strict";
import { passed, test, testAsync } from "../suite.mjs";
import { itemWorld } from "./world-mock.mjs";
import { lostEntries, startBlanks, takeBlanks } from "../../scripts/importer/blank-reads.mjs";
import { initCookbook } from "../../scripts/importer/importing.mjs";
import { importPricedGear } from "../../scripts/importer/importing/equipment.mjs";
import { GM_STEPS } from "../../scripts/importer/getting-started.mjs";
import { data } from "../../scripts/importer/importing/state.mjs";
import { keepGoods, lineAnswered, noteWiped, placeStays, restoreWiped, settleWiped } from "../../scripts/importer/importing/wiped.mjs";
import { stepOutcomes } from "../../scripts/importer/progress.mjs";
import { freeGood, restoreKept, takeKeptGood } from "../../scripts/lib/kept-ids.mjs";
import { BUILDER_DOC_ID } from "../../scripts/classes/builder-logic.mjs";
import { holdPageReads } from "../../scripts/importer/tables-binding.mjs";
import { savedWipe } from "../../scripts/lib/saved-import.mjs";

const { Item, shelf } = itemWorld();
const settings = /** @type {Map<string, unknown>} */ (new Map());
const { game } = /** @type {{game: {settings: object}}} */ (/** @type {unknown} */ (globalThis));
game.settings = {
  get: (/** @type {string} */ _scope, /** @type {string} */ key) => settings.get(key),
  set: (/** @type {string} */ _scope, /** @type {string} */ key, /** @type {unknown} */ value) => Promise.resolve(settings.set(key, structuredClone(value))),
};

/** @type {(id: string, name: string, part?: object) => {name: string, flags: Record<string, Record<string, unknown>>, getFlag: (scope: string, key: string) => unknown}} */
const doc = (id, name, part) => {
  const own = { cookbook: { id }, ...(part && { templatePart: part }) };
  return { name, flags: { "acks-extras": own }, getFlag: (_scope, key) => /** @type {Record<string, unknown>} */ (own)[key] };
};
const good = (/** @type {string} */ id, /** @type {string} */ name) => doc(id, name, { kind: "placeGood", key: id, name });
const goods = [good("alpha.room1-t10", "Tin Comb"), good("alpha.room1-t2", "Brass Bell"), good("alpha.room1-t1", "Old Boot")];
const stepOf = (/** @type {string} */ claim) => (claim.startsWith("alpha.race") ? "stepTablesApply" : "stepPoi");
const empty = { ids: [], goods: [] };

test("an item of a place's own takes the number it stood under, whatever is made before it", () => {
  restoreKept(empty);
  keepGoods(goods);
  // The good before it is the library's now, so the count alone would hand its number on.
  assert.equal(takeKeptGood("alpha.room1", "Brass Bell"), "alpha.room1-t2");
  assert.equal(takeKeptGood("alpha.room1", "Brass Bell"), null, "given out once");
  assert.equal(takeKeptGood("alpha.room2", "Old Boot"), null, "another place's");
  assert.equal(freeGood("alpha.room1", 1, new Set(["alpha.room1-t2"])), "alpha.room1-t3", "a new item passes the numbers kept and given");
});

await testAsync("what a repair deleted outlives a closed browser, and says no name", async () => {
  restoreKept(empty);
  keepGoods(goods);
  await noteWiped([...goods, doc("alpha.race1", "Tall Folk")], { saved: true, stepOf });
  assert.doesNotMatch(JSON.stringify(savedWipe()), /Tin Comb|Brass Bell|Old Boot|Tall Folk/u);
  assert.deepEqual(savedWipe()?.claims, { stepTablesApply: ["alpha.race1"] }, "a room answers for its items");
  restoreKept(empty);
  restoreWiped();
  assert.equal(takeKeptGood("alpha.room1", "Tin Comb"), "alpha.room1-t10");
});

await testAsync("what was not made again is lost by name, and its step has failed", async () => {
  await noteWiped([doc("alpha.race1", "Tall Folk"), doc("alpha.race2", "Short Folk"), doc("alpha.room1", "Hall")], { saved: false, stepOf });
  for (const id of ["alpha.race2", "alpha.room1"]) await Item.create({ name: id, type: "item", flags: { "acks-extras": { cookbook: { id } } } }, { pack: "world.acks-cookbook--item" });
  startBlanks();
  await settleWiped();
  assert.deepEqual(lostEntries(), ["alpha.race1"]);
  takeBlanks();
  assert.equal(stepOutcomes.get("stepTablesApply")?.state, "failed");
  assert.equal(stepOutcomes.has("stepPoi"), false);
  stepOutcomes.clear();
  await settleWiped();
  assert.equal(stepOutcomes.size, 0, "judged once");
});

await testAsync("a creature its place no longer states is not missed, one it still states is", async () => {
  const lines = [doc("alpha.den1-o0", "Boar"), doc("alpha.den1-o1", "Hound"), doc("alpha.den1-o2", "Crow"), doc("alpha.den1-o3", "Goat"), doc("alpha.den2-o0", "Mule")];
  const books = /** @type {Map<string, {entries: Record<string, object>}>} */ (/** @type {unknown} */ (data.books));
  books.set("alpha", { entries: {
    "alpha.den1": { fields: { "occupants.0.name": {} }, occupantsInText: [{ index: 1 }, { of: "alpha.den3", index: 2 }] },
    "alpha.den2": { fields: {} },
  } });
  for (const id of ["alpha.den1", "alpha.den2"]) await Item.create({ name: id, type: "item", flags: { "acks-extras": { cookbook: { id } } } }, { pack: "world.acks-cookbook--item" });
  await noteWiped(lines, { saved: false, stepOf });
  startBlanks();
  await settleWiped();
  assert.deepEqual(lostEntries(), ["alpha.den1-o0", "alpha.den1-o1", "alpha.den2-o0"]);
  takeBlanks();
  stepOutcomes.clear();
  books.delete("alpha");
});

await testAsync("a sheet whose line somebody stands for now is not missed, after a reload too; one nobody stands for is", async () => {
  await noteWiped([doc("alpha.hall1-o0", "Boar"), doc("alpha.hall1-o1", "Hound")], { saved: true, stepOf });
  await lineAnswered("alpha.hall1-o0");
  restoreWiped();
  startBlanks();
  await settleWiped();
  assert.deepEqual(lostEntries(), ["alpha.hall1-o1"]);
  takeBlanks();
  stepOutcomes.clear();
});

test("what a place made for itself stays where its place does", () => {
  const stay = new Set(["beta.lair1", "alpha.site1"]);
  assert.ok(placeStays("alpha.site1-o0", stay) && placeStays("alpha.site1-t12", stay));
  assert.ok(!placeStays("alpha.site2-o0", stay) && !placeStays("alpha.site1", stay));
});

/** A one-page book that prints a price list of invented goods, where the gear grid's columns stand. */
const priceList = {
  numPages: 1,
  getPage: () => Promise.resolve({
    getViewport: () => ({ width: 612, height: 792 }),
    getTextContent: () => Promise.resolve({
      items: ["Plum (1 crate)", "Tin Comb", "Brass Bell", "Old Boot", "Clay Pipe", "Reed Mat"].flatMap((name, i) =>
        [[name, 70], ["2gp", 232], ["1", 290], [`Spare ${name}`, 322], ["2gp", 479], ["1", 537]].map(([str, x]) =>
          ({ str, transform: [9, 0, 0, 9, x, 700 - i * 12], width: String(str).length, height: 9 }))),
    }),
  }),
};

await testAsync("a price row a repair deleted is made again beside a place's own find of that name", async () => {
  shelf.docs.clear();
  await Item.create({ name: "Plum", type: "item", system: {}, flags: { "acks-extras": good("beta.lair1-t0", "Plum").flags["acks-extras"] } }, { pack: shelf.collection });
  initCookbook({ sessionDocs: new Map([["rr", { doc: priceList }]]) });
  assert.equal((await importPricedGear("folder")).created, 12);
  assert.ok(shelf.contents.some((item) => /** @type {{id?: string} | undefined} */ (item.flags?.["acks-extras"]?.["cookbook"])?.id === "def.priced.plum-1-crate"));
});

await testAsync("an import that reads no rules table asks for the pages races are built from", async () => {
  const calls = /** @type {{phase?: string}[]} */ ([]);
  const api = { cookbookImportTables: (/** @type {null} */ _only, /** @type {{phase?: string}} */ options) => Promise.resolve(calls.push(options)) };
  const step = /** @type {(api: object, options: object) => Promise<unknown>} */ (/** @type {unknown} */ (GM_STEPS.find(([key]) => key === "stepTablesApply")?.[1]));
  await step(api, { run: { held: true } });
  assert.deepEqual(calls.map(({ phase }) => phase), ["apply"], "the tables stay as the world holds them");
  assert.ok((await holdPageReads([BUILDER_DOC_ID])).length > 0, "a book not connected here is named, not passed over");
});

console.log(`test-wiped: ${passed} cases passed`);
