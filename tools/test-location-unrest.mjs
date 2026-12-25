// @ts-check
/**
 * What stirs in a place, on invented figures: how far a sound goes round walls
 * and through doors, who it wakes, which row a newcomer takes, the chance at
 * dawn, what the party's reasons are worth, who falls when a room is cleared,
 * what is due to those who clear, and what pleases a pool.
 */
import assert from "node:assert/strict";
import { ALTAR, BEATS, LAIR } from "../scripts/location/unrest/fields.mjs";
import * as altars from "../scripts/location/unrest/altar-logic.mjs";
import * as clearing from "../scripts/location/unrest/clearing-logic.mjs";
import * as logic from "../scripts/location/unrest/logic.mjs";
import { roundDice } from "../scripts/formation/trap-hold.mjs";
import { doorsBetween, soundTo } from "../scripts/location/unrest/sound.mjs";
import { nameAt, numberAt, signedAt, spanAt } from "../scripts/importer/transforms/unrest-records.mjs";
import { statedThings, thingsProblems } from "../scripts/importer/transforms/place-things.mjs";
import { passed, test } from "./suite.mjs";

/** @typedef {import("../scripts/location/unrest/fields.mjs").Lair} Lair */
/** @typedef {import("../scripts/location/unrest/fields.mjs").Level} Level */
/** @typedef {import("../scripts/location/unrest/logic.mjs").Row} Row */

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
  assert.deepEqual([numberAt(["Four reeds, 12 rushes"], [0, 0]), numberAt(["Four reeds, 12 rushes"], [0, 2]), numberAt(["Four reeds"], [0, 1])], [4, 12, null]);
  assert.equal(nameAt(["a Lore (hidden) of"], [0, 1, 2]), "Lore (hidden)");
});

const bodies = [{ name: "Moss folk", n: 7, thinks: false }, { name: "Reed elder", n: 2, thinks: true }];
/** @type {(more?: Partial<import("../scripts/location/unrest/fields.mjs").Band>) => import("../scripts/location/unrest/fields.mjs").Band} */
const band = (more = {}) => ({ id: "b", name: "Reeve", uuid: "", here: 20, lost: 0, stops: 6, stopped: false, come: 3, every: 2, most: 8, came: 0, ...more });

test("half of a room is half of the mindless it first held, and those who can think fall with the last of them", () => {
  assert.equal(clearing.textOf(clearing.leftOf(bodies, BEATS.half, null)), "Moss folk (3), Reed elder (2)");
  assert.equal(clearing.textOf(clearing.leftOf([{ name: "Moss folk", n: 3, thinks: false }, { name: "Reed elder", n: 2, thinks: true }], BEATS.half, 7)), "");
  assert.equal(clearing.textOf(clearing.leftOf([{ name: "Reed elder", n: 2, thinks: true }], BEATS.half, 7)), "");
  assert.deepEqual([clearing.leftOf(bodies, BEATS.none, null), clearing.textOf(clearing.leftOf(bodies, BEATS.all, null))], [bodies, ""]);
  assert.deepEqual(clearing.kindsIn("Moss folk (3), Reed elder"), [{ name: "Moss folk", n: 3 }, { name: "Reed elder", n: 1 }]);
});

test("losses stop the work at their limit, and only newcomers who make them good start it again", () => {
  const down = clearing.bandAfter(band(), 6);
  assert.deepEqual([down.here, down.lost, down.stopped], [14, 6, true]);
  const some = clearing.bandAfter(down, -4);
  assert.deepEqual([some.lost, some.stopped], [2, true]);
  assert.deepEqual([clearing.bandAfter(some, -3).lost, clearing.bandAfter(some, -3).stopped], [0, false]);
  assert.equal(clearing.bandAfter(band({ stops: null }), 15).stopped, false);
});

test("newcomers are due by the week, less those who came, up to their most", () => {
  assert.deepEqual([1, 2, 5, 40].map((weeks) => clearing.dueOf(band({ came: 3 }), weeks)), [0, 0, 3, 5]);
  assert.equal(clearing.dueOf(band({ come: null }), 9), 0);
});

test("a tried room comes before the next in order, the risen past their number before both, and a day has one try", () => {
  /** @type {(id: string, tries: number, done?: boolean) => import("../scripts/location/unrest/fields.mjs").Chamber} */
  const room = (id, tries, done = false) => ({ id, uuid: "", name: id, who: "", was: null, tries, done, chance: null, tolls: [] });
  const work = /** @type {import("../scripts/location/unrest/fields.mjs").Clearing} */ (/** @type {unknown} */ ({ first: 4, hold: false, triedOn: 0, rooms: [room("a", 1, true), room("b", 0), room("c", 1)], bands: [band()], risen: { past: 1 } }));
  const risen = [row(1, ["Moss folk", 0]), row(2, ["Moss folk", 0])].flatMap(({ groups }) => groups);
  assert.equal(clearing.nextIn(work, risen.slice(1)).room?.id, "c");
  assert.deepEqual([clearing.nextIn(work, risen).room, clearing.nextIn(work, risen).group], [null, risen[0]]);
  assert.deepEqual([3, 4].map((day) => clearing.worksOn(work, day)), [false, true]);
  assert.deepEqual([{ hold: true }, { triedOn: 4 }, { bands: [band({ stopped: true })] }].map((more) => clearing.worksOn({ ...work, ...more }, 4)), [false, false, false]);
  assert.deepEqual([clearing.movedTo(work.rooms, "c", "a"), clearing.movedTo(work.rooms, "a", "")].map((rooms) => rooms.map(({ id }) => id).join("")), ["cab", "bca"]);
});

test("an altar weakened still stands, a smashed one wants its rubble cleansed, and a pool is no altar", () => {
  /** @type {(state: string, i: number, pool?: boolean) => import("../scripts/location/unrest/fields.mjs").Altar} */
  const slab = (state, i, pool = false) => ({ id: String(i), pool, uuid: "", name: "", state, until: null, stilled: [] });
  assert.equal(altars.standing([slab(ALTAR.dark, 0), slab(ALTAR.weakened, 1), slab(ALTAR.smashed, 2), slab(ALTAR.gone, 3), slab(ALTAR.dark, 4, true)]), 2);
  assert.deepEqual([altars.mayDo(ALTAR.dark, "cleanse"), altars.mayDo(ALTAR.smashed, "cleanse"), altars.mayDo(ALTAR.gone, "smash")], [false, true, false]);
  assert.equal(altars.pleasure([{ id: "a", name: "", bonus: 2, chaotic: false }, { id: "b", name: "", bonus: 5, chaotic: false }], new Set(["a"])), 2);
  assert.deepEqual([altars.isQuiet({ until: 10 }, 9), altars.isQuiet({ until: 10 }, 10), altars.isQuiet({ until: null }, 1)], [true, false, false]);
});

test("a held victim's harm grows by its dice each round", () => {
  assert.deepEqual([1, 2, 4].map((round) => roundDice("2d6", "1d6", round)), ["2d6", "3d6", "5d6"]);
  assert.deepEqual([roundDice("1d6", "", 3), roundDice("1d6", "1d4", 3), roundDice("", "1d4", 2)], ["1d6", "1d6 + 2d4", "1d4"]);
  const text = "Mire Grip holds for 1d6 then 3d6 or 2d4";
  /** @type {(next: [number, number]) => import("../scripts/importer/transforms/place-things.mjs").ThingRow} */
  const grip = (next) => ({ kind: "trap", name: [0, 9], trap: { text: [0, 15], damage: [20, 23], next } });
  assert.equal(statedThings({ things: [grip([29, 32])] }, text, "x")[0]?.trap?.growth, "2d6");
  assert.equal(thingsProblems([grip([36, 39])], text).length, 1);
});

console.log(`test-location-unrest: ${passed} passed`);
