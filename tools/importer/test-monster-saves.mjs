/**
 * The reader behind a monster's saves (`monsters/save-progressions.mjs`) and
 * the importer's use of it (`transforms/stat-block-saves.mjs`'s `savesOf`, `parseSaveAs`). Every table here is
 * invented, in the registry's own shapes: the `monsters` document's
 * `fighterSaves` rows and the `saves` bands of a class Item. No book figure
 * appears.
 */
import assert from "node:assert/strict";
import { monsterSaveCite, monsterSaveRow, saveClassOfAbbr } from "../../scripts/monsters/save-progressions.mjs";
import { savesOf } from "../../scripts/importer/transforms/stat-block-saves.mjs";
import { parseSaveAs } from "../../scripts/importer/stats.mjs";
import { PRIORITY, registerTable, resetTables, unregisterTable } from "../../scripts/lib/tables.mjs";
import { CLASS_TYPE } from "../../scripts/classes/constants.mjs";

let passed = 0;
const ok = (name, fn) => {
  fn();
  passed++;
  console.log(`ok   ${name}`);
};

const band = (min, max, base) => ({ min, max, paralysis: base, death: base + 1, blast: base + 2, implements: base + 3, spells: base + 4 });
const KEYS = ["paralysis", "death", "blast", "implements", "spell"];

ok("nothing imported answers null, never a stand-in row", () => {
  globalThis.game = { items: [], packs: [] };
  resetTables();
  assert.equal(monsterSaveRow({ class: "fighter", level: 3 }), null);
  assert.equal(monsterSaveRow({ class: "mage", level: 3 }), null);
  assert.deepEqual(savesOf({ abbr: "F", level: 3 }), { saveAs: { class: "fighter", level: 3 }, saves: null, unmapped: false });
});

registerTable({ id: "monsters", tables: { fighterSaves: { rows: [band(0, 1, 50), band(2, 3, 40), band(4, null, 30)] } } }, { priority: PRIORITY.WORLD });
/**
 * @param {number} minLevel
 * @param {number} maxLevel
 * @param {number} base
 */
const itemBand = (minLevel, maxLevel, base) => ({ minLevel, maxLevel, paralysis: base, death: base + 1, blast: base + 2, implements: base + 3, spells: base + 4 });
globalThis.game = {
  items: [{ id: "k1", type: CLASS_TYPE, name: "Invented Mage", system: { key: "mage", source: { cite: "Invented p. 2" }, saves: [itemBand(1, 2, 70), itemBand(3, 4, 60)], attack: [] } }],
  packs: [],
};

ok("the fighter reads its imported line, keyed as core keys its saves, the last band open above", () => {
  assert.deepEqual(Object.keys(monsterSaveRow({ class: "fighter", level: 0 })), KEYS);
  assert.deepEqual(monsterSaveRow({ class: "fighter", level: 3 }), { paralysis: 40, death: 41, blast: 42, implements: 43, spell: 44 });
  assert.equal(monsterSaveRow({ class: "fighter", level: 4 }).paralysis, 30);
  assert.equal(monsterSaveRow({ class: "fighter", level: 99 }).paralysis, 30);
});

ok("another class reads the progression its class item prints, and nothing past its last level", () => {
  assert.equal(monsterSaveRow({ class: "mage", level: 4 }).paralysis, 60);
  assert.equal(monsterSaveRow({ class: "mage", level: 5 }), null);
  assert.equal(monsterSaveRow({ class: "mage", level: 0 }), null);
  assert.equal(monsterSaveRow({ class: "thief", level: 2 }), null, "a class with no Item has no row");
  assert.equal(monsterSaveCite("mage"), "Invented p. 2", "the page is the class Item's");
  assert.equal(monsterSaveCite("thief"), null);
});

ok("no class, no level or a missing-row placeholder answers null", () => {
  assert.equal(monsterSaveRow({ class: "", level: 2 }), null);
  assert.equal(monsterSaveRow({ class: "fighter", level: null }), null);
  assert.equal(monsterSaveRow({ class: "fighter", level: "x" }), null);
  assert.equal(monsterSaveRow(), null);
  registerTable({ id: "monsters", tables: { fighterSaves: { rows: [{ __missing: true }] } } }, { priority: PRIORITY.OVERRIDE });
  assert.equal(monsterSaveRow({ class: "fighter", level: 2 }), null);
  unregisterTable("monsters", { priority: PRIORITY.OVERRIDE });
});

ok("an abbreviation names its class in any letter case, NH is the fighter, an unowned one is null", () => {
  assert.equal(saveClassOfAbbr("F"), "fighter");
  assert.equal(saveClassOfAbbr("c"), "crusader");
  assert.equal(saveClassOfAbbr("Dc"), "dwarvenCraftpriest");
  assert.equal(saveClassOfAbbr("nh"), "fighter");
  assert.equal(saveClassOfAbbr("ZZ"), null);
  assert.equal(saveClassOfAbbr(""), null);
});

ok("a printed save reads its abbreviation in upper case and its level, NH at 0", () => {
  assert.deepEqual(parseSaveAs("c 5"), { abbr: "C", level: 5 });
  assert.deepEqual(parseSaveAs("M3"), { abbr: "M", level: 3 });
  assert.deepEqual(parseSaveAs("NH"), { abbr: "NH", level: 0 });
  assert.deepEqual(parseSaveAs("F"), { abbr: "F", level: 0 });
  assert.equal(parseSaveAs("-"), null);
});

ok("a printed class saves as that class at its level, an unowned abbreviation as none and reported", () => {
  const mage = savesOf({ abbr: "m", level: 3 });
  assert.deepEqual(mage.saveAs, { class: "mage", level: 3 });
  assert.equal(mage.saves.paralysis, 60);
  assert.deepEqual(savesOf({ abbr: "ZZ", level: 3 }), { saveAs: null, saves: null, unmapped: true });
  assert.deepEqual(savesOf({ abbr: "NH", level: 7 }).saveAs, { class: "fighter", level: 0 });
});

ok("no save printed: the printed class at its level, else the fighter line at the Hit Dice's level", () => {
  assert.deepEqual(savesOf({ className: "Mage", level: 2 }).saveAs, { class: "mage", level: 2 });
  assert.equal(savesOf({ className: "Mage", level: 2 }).saves.paralysis, 70);
  assert.deepEqual(savesOf({ className: "Zealot", level: 2 }), { saveAs: null, saves: null, unmapped: false });
  assert.deepEqual(savesOf({ hd: "3+1" }).saveAs, { class: "fighter", level: 3 });
  assert.equal(savesOf({ hd: "3+1" }).saves.paralysis, 40);
  assert.deepEqual(savesOf({ hd: "1/2" }).saveAs, { class: "fighter", level: 0 });
  assert.deepEqual(savesOf({}), { saveAs: null, saves: null, unmapped: false });
});

console.log(`\n${passed} passed`);
