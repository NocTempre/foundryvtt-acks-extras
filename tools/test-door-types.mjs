// @ts-check
/**
 * A kind of door and what it is worth at the door, offline: what a type states
 * and what it leaves to the general rule, and who may help and what they lend.
 * Every figure here is invented.
 *
 * Usage: node tools/test-door-types.mjs
 */
import assert from "node:assert/strict";
import { passed, test } from "./suite.mjs";

Object.assign(globalThis, { foundry: { utils: {}, data: {}, applications: {} }, game: { i18n: { localize: String }, settings: { get: () => null } } });

const { batterOf, doorTypeOf, helperLimit, typeOfItem, typeOfRow } = await import("../scripts/formation/door-types.mjs");
const { bashHands, bashPlan, doorState, standsOpenChance } = await import("../scripts/formation/doors.mjs");
const { MODULE_ID } = await import("../scripts/formation/constants.mjs");

const heavy = typeOfItem({ uuid: "Item.heavy", name: "Heavy", system: { forceMod: -7, helpers: { single: 2, double: 4 }, helpersAdd: true, openChance: 30, batter: { count: 5, unit: "round", tool: "ram" } } });
const plain = typeOfItem({ name: "Plain" });

test("a type states its figures, and a blank one leaves the general rule", () => {
  assert.equal(heavy.forceMod, -7);
  assert.deepEqual(heavy.batter, { count: 5, unit: "round", tool: "ram" });
  assert.deepEqual([helperLimit(heavy), helperLimit(heavy, true)], [2, 4]);
  assert.deepEqual([helperLimit(plain), helperLimit(plain, true), helperLimit(null, true)], [1, 1, 1]);
  assert.equal(helperLimit(typeOfItem({ system: { helpers: { single: 0, double: null } } }), true), 0, "nobody helps, at two leaves either");
  assert.equal(plain.openChance, null);
});

test("figures that are no figures read as blank", () => {
  const odd = typeOfItem({ system: { forceMod: "x", helpers: { single: -1, double: 1.5 }, helpersAdd: "yes", openChance: "", batter: { count: 0, unit: "turn", tool: "axe" } } });
  assert.deepEqual([odd.forceMod, odd.helpers, odd.helpersAdd, odd.openChance, odd.batter], [0, { single: null, double: null }, false, null, null]);
  for (const raw of [null, {}, { count: 2, unit: "week", tool: "axe" }, { count: 2, unit: "turn", tool: " " }]) assert.equal(batterOf(raw), null);
  assert.deepEqual(typeOfRow({ key: "3:Gate", ordinal: 3, label: "Gate", batter: null }).batter, null);
});

/** @typedef {{type?: string, name?: string, system: Record<string, unknown>}} Held */
/** A character with this Strength modifier. */
const hand = (/** @type {number} */ mod) => /** @type {never} */ ({ system: { scores: { str: { mod } } } });

test("helpers lend what the door's type says", () => {
  const [weak, strong, sickly] = [hand(1), hand(3), hand(-2)];
  assert.deepEqual(bashHands(weak, [strong]), { strMod: 3, pair: true, help: 0 }, "the general rule: the stronger of the two, and the pair");
  assert.deepEqual(bashHands(weak, []), { strMod: 1, pair: false, help: 0 });
  assert.deepEqual(bashHands(weak, [strong, strong, sickly], heavy), { strMod: 1, pair: false, help: 6 }, "each bonus is added, a penalty never");
  assert.deepEqual(bashHands(null, []), { strMod: 0, pair: false, help: 0 });
});

/** A bash against ten. */
const planOf = (/** @type {object} */ terms) => bashPlan(/** @type {Parameters<typeof bashPlan>[0]} */ ({ target: 10, ...terms }));

test("the door and the helpers are terms of the throw", () => {
  const { parts, modifier } = planOf({ door: -7, help: 6 });
  assert.deepEqual(parts, [{ value: 6, key: "help" }, { value: -7, key: "door" }]);
  assert.equal(modifier, -1);
  assert.deepEqual(planOf({}).parts, []);
});

/** A door holding this record. */
const wallOf = (/** @type {object} */ held, ds = 0) => /** @type {never} */ ({ door: 1, ds, getFlag: () => held });

test("a door is stuck only while it is shut fast, and reads a type it cannot reach as none", () => {
  assert.equal(doorState(wallOf({ stuck: true }, 2)).stuck, true);
  assert.equal(doorState(wallOf({ stuck: true }, 1)).stuck, false);
  const held = /** @type {Record<string, Held>} */ ({ "Item.heavy": { type: `${MODULE_ID}.door`, name: "Heavy", system: { forceMod: -7 } }, "Item.sword": { type: "weapon", system: {} } });
  Object.assign(globalThis, { fromUuidSync: (/** @type {string} */ uuid) => held[uuid] ?? null });
  assert.equal(doorTypeOf("Item.heavy")?.forceMod, -7);
  assert.deepEqual([doorTypeOf("Item.sword"), doorTypeOf("Item.gone"), doorTypeOf(""), doorTypeOf(null)], [null, null, null, null]);
  /** @type {{type: unknown, chosenKind: string}} */
  const gone = doorState(wallOf({ type: "Item.gone" }));
  assert.deepEqual([gone.type, gone.chosenKind], [null, "Item.gone"], "a choice that cannot be read is still a choice");
});

test("only a door that is shut and not held may be found standing open", () => {
  const type = { type: "acks-extras.door", name: "Heavy", system: { openChance: 30 } };
  Object.assign(globalThis, { fromUuidSync: () => type });
  assert.deepEqual([0, 1, 2].map((ds) => standsOpenChance(wallOf({ type: "Item.heavy" }, ds))), [30, null, null]);
  type.system.openChance = 0;
  assert.equal(standsOpenChance(wallOf({ type: "Item.heavy" })), null);
});

console.log(`test-door-types: ${passed} cases passed.`);
