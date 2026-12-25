// @ts-check
/**
 * What stirs in a place, on invented figures: how far a sound goes round walls
 * and through doors, who it wakes, which row a newcomer takes, the chance at
 * dawn, and what the party's reasons are worth.
 */
import assert from "node:assert/strict";
import { LAIR } from "../scripts/location/unrest/fields.mjs";
import * as logic from "../scripts/location/unrest/logic.mjs";
import { doorsBetween, soundTo } from "../scripts/location/unrest/sound.mjs";
import { nameAt, signedAt, spanAt } from "../scripts/importer/transforms/unrest-records.mjs";

/** @typedef {import("../scripts/location/unrest/fields.mjs").Lair} Lair */
/** @typedef {import("../scripts/location/unrest/fields.mjs").Level} Level */
/** @typedef {import("../scripts/location/unrest/logic.mjs").Row} Row */

let passed = 0;
/** @type {(label: string, fn: () => void) => void} */
const test = (label, fn) => {
  fn();
  passed += 1;
  console.log(`  ok  ${label}`);
};
/** @type {(id: string, more?: Partial<Lair>) => Lair} */
const lair = (id, more = {}) => /** @type {Lair} */ (/** @type {unknown} */ ({ id, name: id, state: LAIR.asleep, feet: null, needs: null, needsFor: "", ...more }));
const soft = /** @type {Level} */ (/** @type {unknown} */ ({ id: "soft", name: "Soft", steps: [{ feet: 70, needs: 13 }, { feet: 30, needs: 7 }, { feet: null, needs: null }] }));
/** @type {(lairs: Lair[]) => import("../scripts/location/unrest/fields.mjs").Noise} */
const noise = (lairs) => /** @type {never} */ ({ levels: [soft], level: "soft", lairs });
/** @type {(from: number, ...groups: [string, number, number?][]) => Row} */
const row = (from, ...groups) => ({ from, to: from, groups: groups.map(([text, minds, since]) => ({ id: `${from}${text}`, text, from: "", lair: "here", minds, since: since ?? null })) });

test("a distance needs what its nearest stated step says, its edge included", () => {
  assert.deepEqual([0, 30, 31, 70, 71, null].map((feet) => logic.needsAt(soft, feet)), [7, 7, 13, 13, null, null]);
  assert.equal(logic.reachOf(soft), 70);
  assert.equal(logic.needsAt(undefined, 5), null);
});

test("a typed distance and need win over the worked ones, the need for its own loudness alone", () => {
  const lairs = [lair("far"), lair("typed", { feet: 60, needs: 2, needsFor: "soft" }), lair("other", { needs: 2, needsFor: "loud" }), lair("lost")];
  const heard = logic.heardAt(noise(lairs), new Map([["far", Infinity], ["typed", 10], ["other", 20]]));
  assert.deepEqual(heard.map(({ lair: { id }, feet, needs, far }) => [id, feet, needs, far]), [["other", 20, 7, false], ["typed", 60, 2, false], ["lost", null, null, false], ["far", null, null, true]]);
});

test("only sleepers who can hear are thrown for, or the nearest of them", () => {
  const heard = logic.heardAt(noise([lair("up", { state: LAIR.walking }), lair("near"), lair("next")]), new Map([["up", 5], ["near", 25], ["next", 65]]));
  assert.deepEqual(logic.thrownFor(heard, false).map(({ needs }) => needs), [7, 13]);
  assert.deepEqual(logic.thrownFor(heard, true).map(({ needs }) => needs), [7]);
});

test("a sound turns corners and passes closed doors at a cost, and no wall lets it through", () => {
  const wall = { c: [50, -100, 50, 40], door: false };
  const plan = { points: [{ x: 100, y: 0 }, { x: 50, y: 50 }], barriers: [wall], feetPerPixel: 1, barrier: 9, limit: 500 };
  const [round = 0] = soundTo({ x: 0, y: 0 }, plan);
  assert.ok(Math.abs(round - (2 * Math.hypot(50, 50) + 9)) < 1e-9);
  assert.equal(soundTo({ x: 0, y: 0 }, { ...plan, barriers: [{ ...wall, door: true }] })[0], 109);
  assert.equal(soundTo({ x: 0, y: 0 }, { ...plan, limit: 120 })[0], Infinity);
  assert.equal(doorsBetween({ x: 0, y: 0 }, { x: 100, y: 0 }, [wall]), Infinity);
});

test("a newcomer takes the first empty row, else the one with the fewest bodies", () => {
  assert.equal(logic.rowForNew([row(1, ["Reeds (4)", 0]), row(2), row(3)])?.from, 2);
  assert.equal(logic.rowForNew([row(1, ["Reeds (4)", 0]), row(2, ["Sedge, Wren", 0]), row(3, ["Moss (2)", 0])])?.from, 2);
  assert.equal(logic.rowForNew([]), null);
});

test("the chance at dawn counts who can think, stops at a hundred and gives way to a typed one", () => {
  const rows = [row(1, ["Reeds", 3, 20]), row(2, ["Sedge", 2, 10], ["Moss", 0, 1])];
  const counted = logic.mindsAwake(rows);
  assert.equal(counted, 5);
  const base = { perMind: 4, awake: null, chance: null };
  assert.deepEqual([base, { ...base, awake: 40 }, { ...base, chance: 33 }, { ...base, perMind: null }].map((sleeper) => logic.chanceAtDawn(sleeper, counted)), [20, 100, 33, null]);
  assert.deepEqual(logic.restsNext(rows, { picked: false, rests: [] }).map(({ text }) => text), ["Sedge"]);
  assert.deepEqual(logic.restsNext(rows, { picked: true, rests: [] }), []);
});

test("who stirs is timed from the one above, told apart where the units differ", () => {
  const list = [{ n: 3, unit: "round", timed: true, after: false }, { n: 0, unit: "round", timed: false, after: true }, { n: 2, unit: "round", timed: true, after: true }, { n: 5, unit: "day", timed: true, after: true }, { n: 4, unit: "day", timed: true, after: false }];
  assert.deepEqual(logic.stirTimes(list).map(({ at, unit, later }) => [at, unit, later]), [[3, "round", false], [3, "round", false], [5, "round", false], [5, "day", true], [4, "day", false]]);
});

test("reasons stop at their cap, a penalty does not, and talk needs a mind", () => {
  const waking = /** @type {Pick<import("../scripts/location/unrest/fields.mjs").Waking, "reasons" | "cap">} */ (/** @type {unknown} */ ({ cap: 3, reasons: [{ id: "gift", bonus: 2, talk: false }, { id: "plea", bonus: 2, talk: true }] }));
  const picked = new Set(["gift", "plea"]);
  assert.deepEqual([{ other: 0, thinks: true }, { other: 0, thinks: false }, { other: -5, thinks: true }].map((said) => logic.reasonsWorth(waking, { picked, ...said })), [3, 2, -2]);
  assert.equal(logic.outcomeOf([{ at: 2, shift: -1, fights: false }, { at: 6, shift: 1, fights: false }], 5)?.shift, -1);
  assert.equal(logic.outcomeOf([], 5), null);
});

test("an import reads words at their places and a figure with its sign", () => {
  const paras = ["They wake “sorely vexed” at –4 to all."];
  assert.equal(spanAt(paras, { para: 0, from: 2, to: 3 }), "sorely vexed");
  assert.equal(nameAt(paras, [0, 3]), "Vexed");
  assert.equal(signedAt(paras, [0, 5]), -4);
  assert.equal(signedAt(paras, undefined), null);
});

console.log(`test-location-unrest: ${passed} passed`);
