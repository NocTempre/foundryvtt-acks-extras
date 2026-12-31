// @ts-check
/**
 * The doors a map's recipe states, offline: a dot (`door-dots.mjs`) naming the
 * nearest traced door and never an unclear one, the map's general rule, the wall
 * a typed door becomes, and a type's figures read at a row's positions. Every
 * figure, map and sentence here is invented.
 *
 * Usage: node tools/importer/test-door-dots.mjs
 */
import assert from "node:assert/strict";
import { passed, test, testAsync } from "../suite.mjs";

Object.assign(globalThis, { foundry: { utils: {}, data: {}, applications: {} }, game: { i18n: { localize: String }, settings: { get: () => null } } });

const { doorsProblems, mapDoorsProblems, readDots, standingDoors, typedDoors } = await import("../../scripts/importer/door-dots.mjs");
const { doorFigures, doorFiguresProblems } = await import("../../scripts/importer/transforms/door-figures.mjs");
const { sceneData, wallSources } = await import("../../scripts/importer/scene-binding.mjs");
const { MODULE_ID } = await import("../../scripts/formation/constants.mjs");

/* A map of two storeys: two doors far apart, a pair of leaves, a secret door, and one door upstairs. */
const map = { crop: { x: 0, y: 0, w: 200, h: 200 }, levels: [{ x: 300, y: 0 }] };
/** @typedef {import("../../scripts/importer/door-dots.mjs").Traced} Traced */
const [west, east, left, right, secret, above] = /** @type {[Traced, Traced, Traced, Traced, Traced, Traced]} */ (/** @type {unknown} */ ([
  { c: [10, 40, 10, 50], door: 1 }, { c: [100, 40, 100, 50], door: 1 }, { c: [40, 150, 50, 150], door: 1 }, { c: [50, 150, 60, 150], door: 1 },
  { c: [150, 100, 160, 100], door: 2 }, { c: [10, 40, 10, 50], door: 1, storey: 1 },
].map((wall) => ({ storey: 0, ...wall }))));
const traced = /** @type {Traced[]} */ ([{ c: [0, 0, 200, 0], door: 0, storey: 0 }, west, east, left, right, secret, above]);
const dots = (/** @type {import("../../scripts/importer/door-dots.mjs").DoorEntry[]} */ doors) => readDots(traced, { ...map, doors });

test("a dot off its door names the nearest one, on its own storey", () => {
  const { named, unclear } = dots([{ type: "door.1", at: [22, 38] }, { type: "door.2", at: [36, 153], double: true }, { type: "door.3", at: [318, 52], storey: 1 }]);
  assert.deepEqual([west, left, above].map((wall) => named.get(wall)?.type), ["door.1", "door.2", "door.3"]);
  assert.deepEqual([named.size, unclear], [3, []]);
});

test("a dot between two doors, or a second on one door, names nothing and is told of", () => {
  assert.deepEqual(dots([{ type: "door.1", at: [55, 45] }]).unclear, [0]);
  assert.deepEqual(dots([{ type: "door.1", at: [50, 160] }]).unclear, [0], "between two leaves");
  const twice = dots([{ type: "door.1", at: [12, 45] }, { type: "door.2", at: [14, 45] }]);
  assert.deepEqual([twice.unclear, twice.named.get(west)?.type], [[1], "door.1"]);
  assert.deepEqual(readDots([], { ...map, doors: [{ type: "door.1", at: [1, 1] }] }).unclear, [0], "a map with no door");
});

test("the general rule reaches every ordinary door no dot names, and no secret one", () => {
  const { named, bare } = dots([{ type: "door.1", stuck: true }, { type: "door.2", storey: 1 }, { type: "door.3", at: [102, 45] }]);
  assert.deepEqual([west, east, left, above].map((wall) => named.get(wall)?.type), ["door.1", "door.3", "door.1", "door.2"]);
  assert.deepEqual(bare, [secret]);
  assert.deepEqual(dots([{ type: "door.3", at: [102, 45] }]).bare.length, 5);
});

test("a list that says something it cannot mean is refused", () => {
  assert.deepEqual(doorsProblems([{ type: "door.1", at: [1, 2] }, { type: "ab1.door12", stuck: true }], map), []);
  const wrong = [[], [{}], [{ at: [1, 2] }], [{ type: "" }], [{ type: "door.1", at: [1] }], [{ type: "door.1", locked: true, open: true }],
    [{ type: "door.1", stuck: "yes" }], [{ type: "door.1", storey: 2 }], [{ type: "door.1" }, { type: "door.2" }], [{ type: "door.1", colour: 1 }], [null]];
  for (const doors of wrong) assert.equal(doorsProblems(doors, map).length > 0, true, JSON.stringify(doors));
});

const typed = await typedDoors(traced, { ...map, doors: [{ type: "door.1", stuck: true }, { type: "door.2", at: [102, 45], open: true }, { at: [14, 45], locked: true, double: true }] }, (id) => Promise.resolve(`Item.${id}`));
const frame = { gridPixels: 1, toScene: (/** @type {number} */ x, /** @type {number} */ y) => [x, y] };
/** @typedef {{c: number[], ds: number, flags?: Record<string, {door: object}>}} Row */

test("a typed door's wall points at its type and stands as the map says", () => {
  const rows = /** @type {Row[]} */ (/** @type {unknown} */ (wallSources(/** @type {never} */ (typed), /** @type {never} */ (frame))));
  const at = (/** @type {{c: number[]}} */ { c }) => /** @type {Row} */ (rows.find((row) => row.c.join() === c.join()));
  assert.deepEqual([at(east).ds, at(east).flags?.[MODULE_ID]?.door], [1, { type: "Item.door.2" }]);
  assert.deepEqual([at(west).ds, at(west).flags?.[MODULE_ID]?.door], [2, { double: true }]);
  assert.deepEqual([at(left).ds, at(left).flags?.[MODULE_ID]?.door], [2, { type: "Item.door.1", stuck: true }]);
  assert.equal("flags" in at(secret), false);
  assert.equal("flags" in /** @type {Row} */ (rows[0]), false, "a wall that is no door carries nothing");
});

const none = () => Promise.resolve("");
await testAsync("a map with no list is left as it was traced", async () => {
  assert.equal(await typedDoors(traced, map, none), traced);
  assert.equal(await typedDoors(null, { ...map, doors: [{ type: "door.1" }] }, none), null);
});

await testAsync("a locked door lists the key its row names, and none where the world holds none", async () => {
  const doors = [{ at: /** @type {[number, number]} */ ([(west.c[0] + west.c[2]) / 2, (west.c[1] + west.c[3]) / 2]), locked: true, key: "place.1-t0" }];
  const key = { uuid: "Item.key", name: "A key", source: null };
  const held = (/** @type {string} */ id) => Promise.resolve(id === "place.1-t0" ? key : null);
  const state = async (/** @type {typeof held|undefined} */ keyOf) => (await typedDoors(traced, { ...map, doors }, none, keyOf))?.find((wall) => wall.held)?.held;
  assert.deepEqual(await state(held), { ds: 2, state: { keys: [key] } });
  assert.deepEqual((await typedDoors(traced, { ...map, doors: [{ ...doors[0], key: ["place.1-t0", "place.1-t1"] }] }, none, held))?.find((wall) => wall.held)?.held?.state, { keys: [key] }, "of several keys, those the world holds");
  assert.deepEqual(await state(undefined), { ds: 2, state: {} });
  assert.deepEqual(doorsProblems([{ at: [1, 1], key: "place.1-t0" }], map).length, 2, "a key alone opens nothing");
});

await testAsync("a map with no traced walls holds a door that states its own line, and stays out of doors", async () => {
  const plan = { ...map, doors: [{ line: /** @type {[number, number, number, number]} */ ([10, 40, 20, 40]), locked: true, key: "place.1-t0" }] };
  assert.deepEqual(mapDoorsProblems(plan), []);
  assert.equal(mapDoorsProblems({ ...plan, walls: {} }).length, 1, "a traced map finds its doors itself");
  assert.equal(mapDoorsProblems({ ...map, doors: [...plan.doors, { at: [1, 1], locked: true }] }).length, 1, "a dot needs walls");
  assert.equal(mapDoorsProblems({ ...map, doors: [{ line: [1, 1, 1, 1], locked: true }] }).length, 1);
  assert.deepEqual(standingDoors({ ...plan, walls: {} }), []);
  const key = { uuid: "Item.key", name: "A key", source: null };
  const doors = await typedDoors(standingDoors(plan), plan, none, () => Promise.resolve(key));
  const routes = wallSources(/** @type {never} */ (doors), /** @type {never} */ (frame));
  assert.deepEqual(routes, [{ c: [10, 40, 20, 40], door: 1, ds: 2, flags: { [MODULE_ID]: { door: { keys: [key] } } } }]);
  const scene = /** @type {{walls: object[], regions: object[], tokenVision: boolean}} */ (/** @type {unknown} */ (sceneData(/** @type {never} */ ({ id: "a.plan", book: "a", name: "A plan", extraction: { ...plan, feetPerPoint: 1 }, src: "a.webp", routes }))));
  assert.deepEqual([scene.walls, scene.regions, scene.tokenVision], [routes, [], false]);
});

const text = "The gate takes -9 to shift; up to four may push, six at both leaves, and 15% stand open.";
/** @type {(word: string) => [number, number]} */
const span = (word) => [text.indexOf(word), text.indexOf(word) + word.length];

test("a door's figures are read where its row says", () => {
  const stated = /** @type {import("../../scripts/importer/transforms/door-figures.mjs").StatedDoor} */ ({ force: span("9"), single: span("four"), double: span("six"), open: span("15"), adds: true, grid: 4 });
  assert.deepEqual(doorFiguresProblems(stated, text), []);
  const batter = { count: 1, unit: "turn", tool: "axe" };
  assert.deepEqual(doorFigures(stated, text, (n) => (n === 4 ? batter : null)), { forceMod: -9, helpers: { single: 4, double: 6 }, helpersAdd: true, openChance: 15, batter });
  assert.deepEqual(doorFigures({ alone: true }, text, () => null), { forceMod: 0, helpers: { single: 0, double: 0 }, helpersAdd: false, openChance: null });
  assert.equal(doorFiguresProblems({ force: span("gate") }, text).length, 1);
  assert.equal(doorFiguresProblems(/** @type {never} */ ({ alone: true, single: span("four"), odd: 1 }), text).length, 2);
});

console.log(`test-door-dots: ${passed} cases passed.`);
