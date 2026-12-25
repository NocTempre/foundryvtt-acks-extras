// @ts-check
/**
 * The library of spell pieces coming into a world, offline (`importSpellPieces`),
 * and what one of them says it does. Every chart row and figure is invented.
 *
 * Usage: node tools/importer/test-spell-piece-import.mjs
 */
import assert from "node:assert/strict";
import { passed, test, testAsync } from "../suite.mjs";
import { gameOver, itemClass, MockFolder, MockPack, noticesTo } from "./world-mock.mjs";
import { Coll } from "./coll-mock.mjs";
import { libraryPackLabel } from "../../scripts/lib/library.mjs";

const told = /** @type {[string, string][]} */ ([]);
const shelf = new MockPack("world.acks-cookbook-judge-item", "Item", libraryPackLabel("Item", "Judge"));
const packs = new Coll([[shelf.collection, shelf]]);
const MockItem = itemClass(packs);
const fields = new Proxy({}, { get: () => Object });
Object.assign(globalThis, {
  ui: noticesTo(told), game: gameOver(packs), Item: MockItem, Folder: MockFolder, fromUuidSync: () => null,
  CONFIG: { Item: { dataModels: { "acks-extras.spellPiece": Object } } },
  foundry: { abstract: { DataModel: Object, TypeDataModel: Object }, data: { fields, validators: { isValidId: () => false } }, utils: { getDocumentClass: () => MockItem, deepClone: structuredClone, escapeHTML: String, setProperty: () => true }, applications: { api: {} } },
});
const { registerTable } = await import("../../scripts/lib/tables.mjs");
const { importSpellPieces } = await import("../../scripts/importer/importing/spell-pieces.mjs");
const { composeSpell, dealsDamage, settles } = await import("../../scripts/magic/spell-pieces.mjs");
const { behaviorView, effectsAlone, leftOpen, rowWords } = await import("../../scripts/magic/piece-library.mjs");

const charts = {
  blastEffects: { r1: { label: "Heading" }, r2: { label: "Hurts", baseCost: "7", baseCostFigure: 7, piece: "damageLevel", numbers: "1d3", kind: "" }, r3: { label: "Dulls", baseCost: "3", baseCostFigure: 3, piece: "conditionHeld", kind: "deafened, prone" } },
  blastRange: { r1: { label: "Near", factor: "x 0.5", factorFigure: 0.5, piece: "feet", numbers: "33" } },
};
const made = () => /** @type {{name: string, type: string, img: string, system: import("../../scripts/magic/piece-library.mjs").PieceSystem, flags: Record<string, {cookbook: {id: string}}>}[]} */ (/** @type {unknown} */ ([...shelf.docs.values()]));

await testAsync("each priced row is one piece, a row that offers two is two, and a heading is their group; a second import makes none", async () => {
  assert.ok((await importSpellPieces()).length === 0 && String(told.at(-1)).includes("tablesFirst"), "no chart, no piece, and the notice says the tables come first");
  registerTable({ id: "customSpells", tables: charts });
  assert.equal((await importSpellPieces({ quiet: true })).length, 4);
  assert.deepEqual(made().map(({ flags }) => flags["acks-extras"]?.cookbook.id), ["spellPiece.blastEffects.r2", "spellPiece.blastEffects.r3.deafened", "spellPiece.blastEffects.r3.prone", "spellPiece.blastRange.r1"]);
  const [hurts] = made();
  assert.deepEqual([hurts?.name, hurts?.type, hurts?.system], ["Hurts", "acks-extras.spellPiece", { figure: 7, times: false, group: "Heading", piece: "damageLevel", numbers: "1d3", kind: "", part: "effect", types: ["blast"] }]);
  if (hurts) hurts.system.figure = 9;
  assert.equal((await importSpellPieces({ quiet: true })).length, 0);
  assert.equal(made()[0]?.system.figure, 9, "a hand's change stands");
});

const piece = (/** @type {Partial<import("../../scripts/magic/piece-library.mjs").PieceSystem>} */ more) => ({ part: "effect", types: ["blast"], figure: 1, times: false, piece: "", numbers: "", kind: "", group: "", effects: [], ...more });

test("a piece says what it puts on the spell, what it leaves open, and one with nothing is the table's", () => {
  assert.match(rowWords(piece({ piece: "damageLevel", numbers: "1d3", kind: "fire" }), "blast"), /1d3 fire/u);
  assert.match(rowWords(piece({ part: "range", piece: "feet", numbers: "33" }), "blast"), /^33/u);
  assert.match(rowWords(piece({}), "blast"), /noPiece/u);
  assert.deepEqual([leftOpen(piece({ piece: "damageLevel", numbers: "1d3" })), leftOpen(piece({ piece: "damageLevel", numbers: "1d3", kind: "fire" })), leftOpen(piece({}))], [true, false, false]);
  assert.deepEqual(behaviorView(piece({ part: "range", piece: "feet", numbers: "33" })).numbers.map(({ value }) => value), ["33"]);
});

test("two ranges, durations or shapes settle one thing; an aura, a source and a cap on damage do not", () => {
  const settled = (/** @type {string} */ part, /** @type {string} */ name) => settles({ key: "a", label: "", to: "", ...piece({ part, piece: name, numbers: "3, 3", times: true }) });
  assert.equal(settled("range", "feet"), settled("range", "miles"));
  assert.equal(settled("target", "line"), settled("target", "sphere"));
  assert.notEqual(settled("target", "creatures"), settled("target", "around"));
  assert.deepEqual([settled("source", "source"), settled("duration", "sustained"), settled("effect", "damageMost"), settled("range", "")], ["", "", "", ""]);
  assert.deepEqual(["damageLevel", "slays"].map((name) => dealsDamage({ key: "a", label: "", to: "", ...piece({ piece: name }) })), [true, false]);
});

test("a piece's own effects reach the spell where no ready one is picked, start from the one it had, and take the build's save and area", () => {
  const own = effectsAlone(piece({ piece: "damageLevel", numbers: "1d3", kind: "fire" }));
  assert.equal(own.length, 1);
  const row = (/** @type {object} */ more) => ({ key: "a", part: /** @type {const} */ ("effect"), label: "Own", figure: 1, times: false, to: "", piece: "", numbers: "", kind: "", ...more });
  const rows = [row({ effects: [...own, { type: "slay", appliesTo: "target" }] }), row({ key: "s", part: "save", piece: "saveNegates" })];
  const { effects, byHand } = composeSpell({ school: "blast", bonus: null, rows: /** @type {never} */ (rows) });
  assert.deepEqual(effects.map(({ key, type }) => [key, type]), [["_a", "damage"], ["_aAnd1", "slay"]]);
  assert.equal(effects.every(({ saveEffect }) => saveEffect === "negates"), true);
  assert.deepEqual(byHand, [], "it is no longer left to the table");
  const both = composeSpell({ school: "blast", bonus: null, rows: /** @type {never} */ ([row({ piece: "damageLevel", numbers: "1d3", kind: "fire", effects: [{ type: "slay" }] })]) });
  assert.deepEqual(both.effects.map(({ type }) => type), ["damage"], "a ready effect stands before a row's own");
});

console.log(`test-spell-piece-import: ${passed} cases passed.`);
