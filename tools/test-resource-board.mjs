// @ts-check
/**
 * The resource board of a character's or a creature's sheet (`character-sheet/board.mjs`): its rows, its choice, what
 * the folded card keeps and what a figure set by hand writes. Every class, item and figure is invented.
 *
 * Run: node tools/test-resource-board.mjs
 */
import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { partyFoundry } from "./foundry-mock.mjs";
import { passed, testAsync as test } from "./suite.mjs";

/** @typedef {import("../scripts/character-sheet/board.mjs").Holder} Holder */
/** @typedef {import("../scripts/character-sheet/board.mjs").Thing} Thing */
/** @typedef {import("../scripts/character-sheet/board.mjs").BoardCell} BoardCell */
/** @typedef {ReturnType<typeof boardOf>} Board */
/** @typedef {Record<string, unknown>} Bag */
/** @typedef {{lists?: Bag[], spent?: Bag, sheet?: Bag, type?: string, fate?: number, survival?: Bag, spells?: Bag}} Told */

let fateOn = false;
const last = (/** @type {string} */ key) => key.slice(key.lastIndexOf(".") + 1);
const i18n = { has: () => false, localize: last, format: (/** @type {string} */ key, /** @type {Record<string, string>} */ data = {}) => [last(key), ...Object.values(data)].join("|") };
/** @type {Bag[]} */
let casting = [];
Object.assign(globalThis, {
  game: { i18n, settings: { get: () => fateOn }, time: { worldTime: 0 }, user: { isGM: false } },
  foundry: partyFoundry(),
  Hooks: { on: () => 0, once: () => 0, callAll: () => true },
  fromUuidSync: () => ({ uuid: "Item.c", documentName: "Item", type: "acks-extras.class", name: "Testcaster", system: { casting, ladders: [], source: {} } }),
});
const WISP = { key: "wisp", label: "Wisp", kind: "vancian", slots: [{ atLevel: 1, s1: 3, s2: 1 }] };
const TIDE = { key: "tide", label: "Tide", kind: "points", pool: [{ atLevel: 1, value: 22 }] };

const { registerFillSource } = await import("../scripts/lib/stack-fill.mjs");
const { chargesFillSource } = await import("../scripts/equipment/charges-fill.mjs");
registerFillSource(chargesFillSource);
const { boardOf, boardPins, cellOf, countable, setLeft, setOnBoard } = await import("../scripts/character-sheet/board.mjs");

/**
 * What a document was told to write, in order.
 * @type {WeakMap<object, Bag[]>}
 */
const written = new WeakMap();
const wrote = (/** @type {object} */ of) => written.get(of) ?? [];

/**
 * A document that keeps what it is told to write.
 * @template T
 * @param {T} data
 * @param {Bag} [flags]
 */
function doc(data, flags = {}) {
  /** @type {Bag[]} */
  const log = [];
  const made = { flags: { "acks-extras": flags }, isOwner: true, getFlag: (/** @type {string} */ _scope, /** @type {string} */ key) => flags[key], update: (/** @type {object} */ change) => Promise.resolve(log.push({ ...change })), ...data };
  written.set(made, log);
  return made;
}
/** @type {(id: string, name: string, quantity: number, system?: Bag, type?: string) => Thing} */
const thing = (id, name, quantity, system = {}, type = "item") => doc({ id, name, type, system: { quantity, ...system } });
/** @type {(id: string, name: string, value: number) => Thing} */
const power = (id, name, value) => doc({ id, name, type: "ability", system: {} }, { extras: { effects: [{ type: "capability", frequency: "perDay", value }] } });

/** @type {(items: Thing[], told?: Told) => Holder} */
function actorOf(items, { lists = [], spent = {}, sheet = {}, type = "character", fate = 0, survival = {}, spells = {} } = {}) {
  casting = lists;
  /** @type {Bag} */
  const flags = { sheet, survival, ...(lists.length ? { classes: { uuid: "Item.c", pools: spent } } : {}) };
  const held = Object.assign([...items], { get: (/** @type {string} */ id) => items.find((i) => i.id === id) });
  const setFlag = (/** @type {string} */ _scope, /** @type {string} */ key, /** @type {unknown} */ value) => {
    flags[key] = value;
    return Promise.resolve();
  };
  return /** @type {Holder} */ (doc({ type, items: held, effects: [], system: { details: { level: 1, fatepoints: fate }, spells }, _source: { system: { spells } }, setFlag }, flags));
}

const LIT = { icon: "x", sub: "", tone: "tm", pct: 50, title: "", turns: 3 };
const cellsOf = (/** @type {Board} */ board, /** @type {string} */ key) => board.rows.find((r) => r.key === key)?.cells ?? [];
const words = (/** @type {Board} */ board, /** @type {string} */ key) => cellsOf(board, key).map((c) => (c.kind === "socket" ? c.kind : c.word));
const faces = (/** @type {BoardCell[]} */ cells) => cells.map(({ figure }) => [figure?.n, figure?.of].filter(Boolean).join("/"));
const keysOf = (/** @type {Board} */ board) => board.rows.map((r) => r.key);

/** The cell of a key, which has to be there. */
function cellAt(/** @type {Holder} */ actor, /** @type {string} */ key) {
  const cell = cellOf(actor, key);
  assert.ok(cell, key);
  return cell;
}

await test("a list shows what is left at each level, never below none, and one cast from points a single cell with no level words", () => {
  const board = boardOf(actorOf([], { lists: [WISP, TIDE], spent: { wisp: { s1: 5 }, tide: { points: 2 } } }));
  assert.deepEqual(faces(cellsOf(board, "wisp")), ["0/3", "1/1"]);
  assert.deepEqual(cellsOf(board, "wisp").map((c) => c.fill), [0, 100]);
  assert.deepEqual(faces(cellsOf(board, "tide")), ["20/22"]);
  assert.equal(board.heads?.length, 2, "as many level words as the longest list");
  assert.equal(boardOf(actorOf([], { lists: [TIDE] })).heads, null);
});
await test("a list that keeps formulas and casts none has no row, and a cell of points says what a spell costs", () => {
  const kept = { key: "kept", label: "Kept", kind: "formulas", slots: [{ atLevel: 1, s1: 2 }] };
  const board = boardOf(actorOf([], { lists: [kept, { ...TIDE, costs: { s1: 1, s2: 4 } }] }));
  assert.deepEqual(keysOf(board), ["tide", "supplies"]);
  assert.match(cellsOf(board, "tide")[0]?.tip ?? "", /costTip\|1\|1 · costTip\|2\|4$/u);
});
await test("one that casts nothing has supplies and no slots; a creature with nothing to eat has no supplies row", () => {
  assert.deepEqual(keysOf(boardOf(actorOf([]))), ["supplies"]);
  assert.deepEqual(boardOf(actorOf([], { type: "monster" })).rows, []);
});
await test("torches, common oil and ammunition are picked unasked, military oil and an empty stack are not", () => {
  const board = boardOf(actorOf([thing("t", "Torches", 3), thing("o", "Oil, common", 2), thing("m", "Oil, military", 4), thing("e", "Torch", 0)]), { light: LIT });
  assert.deepEqual(words(board, "supplies"), ["food", "water", "light", "Torches", "Oil, common"]);
});
await test("a thing or a power put on the board stands before its own picks, and takes the place of the last", async () => {
  const items = [thing("t", "Torches", 3), thing("o", "Oil, common", 2), thing("u", "Torch, small", 1), thing("r", "Rope", 1), power("p", "Roar", 2)];
  const actor = actorOf(items, { lists: [WISP, TIDE] });
  await setOnBoard(actor, "p", true);
  await setOnBoard(actor, "r", true);
  assert.deepEqual(words(boardOf(actor, { light: LIT }), "supplies").slice(3), ["Roar", "Rope", "Torches"], "two lists: powers share the supplies' row");
  assert.equal(words(boardOf(actor, { light: LIT, editing: true }), "supplies").at(-1), "socket", "a pick of the board's own can make way");
  await setOnBoard(actor, "t", true);
  assert.ok(!words(boardOf(actor, { light: LIT, editing: true }), "supplies").includes("socket"), "full of chosen things");
});
await test("what is taken off stays off, a deleted choice leaves no cell, and play shows no socket", async () => {
  const actor = actorOf([thing("t", "Torches", 3)], { sheet: { pins: ["save:death"], board: { on: ["gone"], off: [] } } });
  await setOnBoard(actor, "t", false);
  assert.deepEqual(words(boardOf(actor), "supplies"), ["food", "water"]);
  assert.deepEqual(/** @type {{pins: string[]}} */ (actor.getFlag("", "sheet")).pins, ["save:death"], "the stars are kept");
  await setOnBoard(actor, "t", true);
  assert.deepEqual(words(boardOf(actor), "supplies"), ["food", "water", "Torches"]);
});
await test("armour, a spell and an ability with no uses are not counted", () => {
  const actor = actorOf([]);
  const counted = [thing("a", "Mail", 1, {}, "armor"), thing("s", "Glimmer", 1, {}, "spell"), doc({ id: "c", type: "ability", name: "Climb", system: {} }), thing("r", "Rope", 1), power("p", "Roar", 1)].map((i) => countable(actor, i));
  assert.deepEqual(counted, [false, false, false, true, true]);
});
await test("fate points stand among the powers while the world plays with them", () => {
  const keys = () => keysOf(boardOf(actorOf([], { fate: 2 })));
  assert.deepEqual(keys(), ["supplies"]);
  fateOn = true;
  assert.deepEqual(keys(), ["supplies", "powers"]);
});
await test("a body that goes without reads so in the word's place, with its mark", () => {
  const [food] = cellsOf(boardOf(actorOf([], { survival: { nourishment: "hungry" } })), "supplies");
  assert.match(food?.cls ?? "", /is-(?:warn|bad)/u);
  assert.notEqual(food?.word, "food");
  assert.ok(food?.corner);
});
await test("the folded card keeps what is starred, two stacks of torches as one count", () => {
  const actor = actorOf([thing("t", "Torches", 3), thing("u", "Torch", 2)], { lists: [WISP], spent: { wisp: { s1: 1 } }, sheet: { pins: ["res:torches", "res:pool-wisp"] } });
  assert.deepEqual(boardPins(actor).map((p) => [p.id, String(p.count)]), [["res:pool-wisp", "3"], ["res:torches", "5"]]);
});
await test("an unidentified wand's charges are neither shown nor filled for a player", () => {
  const wand = doc({ id: "w", name: "Stick", type: "item", system: { quantity: 1, charges: { value: 7, max: 20 } } }, { markets: { magic: true } });
  const actor = actorOf([wand], { sheet: { board: { on: ["w"] } } });
  const cell = cellAt(actor, "item-w");
  assert.deepEqual([cell.figure?.n, cell.most], ["1", null]);
  assert.doesNotMatch(cell.tip, /7|20/u);
});
await test("a figure set by hand is written where it is kept", async () => {
  const wand = thing("w", "Rod", 1, { charges: { value: 2, max: 9 } });
  const rope = thing("r", "Rope", 4);
  const roar = power("p", "Roar", 1);
  const actor = actorOf([wand, rope, roar], { sheet: { board: { on: ["w", "r"] } }, fate: 1, spells: { enabled: true, 1: { value: 0, max: 2 } } });
  await setLeft(actor, cellAt(actor, "item-w"), 5);
  await setLeft(actor, cellAt(actor, "item-r"), 1);
  await setLeft(actor, cellAt(actor, "power-p-perDay"), 0);
  await setLeft(actor, cellAt(actor, "fate"), 3);
  await setLeft(actor, cellAt(actor, "stored-1"), 4);
  assert.deepEqual(wrote(wand), [{ "system.charges.value": 5 }], "charges go up as well as down");
  assert.deepEqual(wrote(rope), [{ "system.quantity": 1 }]);
  assert.deepEqual(Object.values(wrote(roar).at(-1) ?? {}), [[0]], "one use spent now");
  assert.deepEqual(wrote(actor), [{ "system.details.fatepoints": 3 }, { "system.spells.1.max": 4 }]);
});
await test("every game-icons class the module writes has its file named, so none is drawn as a full square", () => {
  const namesIn = (/** @type {string} */ text) => [...text.matchAll(/acks-extras-gi--(?<name>[a-z\d-]+)/gu)].map((m) => m.groups?.["name"] ?? "");
  const cwd = fileURLToPath(new URL("..", import.meta.url));
  const named = new Set(namesIn(readFileSync(`${cwd}styles/lib-icons.css`, "utf8")));
  const drawn = globSync(["scripts/**/*.mjs", "templates/**/*.hbs"], { cwd }).flatMap((file) => namesIn(readFileSync(cwd + file, "utf8")));
  assert.deepEqual(drawn.filter((name) => !named.has(name)), []);
});

console.log(`${passed} passed`);
