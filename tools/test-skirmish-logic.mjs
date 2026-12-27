// @ts-check
/**
 * A skirmish between platoons (`scripts/formation/skirmish-logic.mjs`, SKS
 * 2-8). Every formation, size and figure below is INVENTED; the real ones
 * arrive through the importer.
 */
import assert from "node:assert/strict";
import { apportion, breaksAt, countOf, facing, formationFor, gapOf, gridOf, onMap, openTo, orderCost, placesOf, presses, reachOf, scaleFor, secondRank, shaken, strike } from "../scripts/formation/skirmish-logic.mjs";
import { passed, test as t, testAsync as later } from "./suite.mjs";

const SIZES = [{ id: "man", counts: 1, most: 12, felled: 3 }, { id: "large", counts: 4, most: 6, felled: 2 }];
const FIGURES = { orderCost: 2, extraCost: 3, lieutenantLess: 4, leastCost: 1, reachPer: 7, moraleShare: 0.5, moraleFelled: 1, dressShare: 0.5 };
const NOTHING = { irregular: false, far: false, disordered: false, casting: false, lieutenant: false };
const ROW = { id: "formedFoot", sideFeet: 0, behindFeet: 0, frontFeet: 28, depthFeet: 21, abreast: 4, abreastPer: 28, ranks: 1, ranksPer: 7 };
const body = (/** @type {number} */ men, over = {}) => ({ id: "a", men, whole: 12, size: "man", formation: "formedFoot", ...over });
const marks = (/** @type {number[]} */ ...hp) => hp.map((left, i) => ({ id: `m${i}`, hp: left, ac: 0 }));
/** Throws that read off a list, and land on 10 or more for 5 damage. */
const from = (/** @type {number[]} */ ...rolls) => ({
  throwAll: (/** @type {number} */ count) => Promise.resolve(Array.from({ length: count }, () => rolls.shift() ?? 1).map((natural) => ({ natural, total: natural, damage: 5 }))),
  hits: (/** @type {{total: number}} */ { total }) => total >= 10,
  hurt: (/** @type {unknown} */ _mark, /** @type {number} */ damage) => damage,
  chance: () => 0,
});

t("heroes count one each and troops by their size, and the count picks the scale", () => {
  assert.equal(countOf([body(10), body(3, { size: "large" })], 2, SIZES), 24);
  const at = { counted: 24, platoons: /** @type {[number, number]} */ ([1, 1]), from: 20, battleFrom: 3 };
  assert.equal(scaleFor(at), "skirmish");
  assert.equal(scaleFor({ ...at, counted: 19 }), "combat");
  assert.equal(scaleFor({ ...at, platoons: [0, 0] }), "combat", "no platoon, no skirmish");
  assert.equal(scaleFor({ ...at, platoons: [3, 2] }), "skirmish", "a battle needs its platoons on both sides");
  assert.equal(scaleFor({ ...at, platoons: [3, 3] }), "battle");
  assert.equal(scaleFor({ ...at, from: null }), null);
});

t("a platoon stands in ranks on its ground, and every body has a place", () => {
  const ground = gridOf(ROW, body(10));
  assert.deepEqual([ground.across, ground.front, ground.depth], [4, 28, 21]);
  const places = placesOf(ground, 10);
  assert.equal(new Set(places.map(({ x, y }) => `${x},${y}`)).size, 10);
  assert.ok(places.every(({ x, y }) => Math.abs(x) < 14 && y > 0 && y < 21));
  assert.equal(gridOf({ ...ROW, frontFeet: null }, body(9, { whole: 9 })).across, 3, "with no ground read, its own squares");
  assert.equal(gridOf(undefined, body(0, { whole: null })).across, 1);
});

t("a platoon turned about keeps its front to the foe", () => {
  const behind = onMap({ x: 100, y: 100 }, 0, { x: 0, y: 5 }, 2);
  assert.deepEqual([Math.round(behind.x), Math.round(behind.y)], [100, 90], "facing south, its rear is north");
  const about = onMap({ x: 100, y: 100 }, 180, { x: 0, y: 5 }, 2);
  assert.deepEqual([Math.round(about.x), Math.round(about.y)], [100, 110]);
  assert.equal(facing({ x: 0, y: 0 }, { x: 0, y: 9 }), 0);
  assert.equal(facing({ x: 0, y: 9 }, { x: 0, y: 0 }), 180);
  assert.equal(gapOf({ x: 0, y: 0, w: 10, h: 10 }, { x: 30, y: 0, w: 5, h: 5 }, 2), 10);
});

t("an order costs its base and its reasons, and a lieutenant takes it no lower than the least", () => {
  assert.equal(orderCost(FIGURES, NOTHING).cost, 2);
  assert.equal(orderCost(FIGURES, { ...NOTHING, far: true, disordered: true }).cost, 8);
  assert.equal(orderCost(FIGURES, { ...NOTHING, lieutenant: true }).cost, 1);
  assert.equal(orderCost(FIGURES, { ...NOTHING, casting: true, lieutenant: true }).cost, 1);
  assert.equal(orderCost({}, NOTHING).cost, null, "not read, not guessed");
  assert.equal(reachOf(FIGURES, 3), 21);
  assert.equal(reachOf(FIGURES, null), null);
});

t("who is engaged neither marches nor charges, and a move leaves the acts it has time for", () => {
  const at = { engaged: false, disordered: false, move: "march" };
  assert.deepEqual(openTo(at), { moves: {}, acts: { cast: "still" } });
  assert.deepEqual(openTo({ ...at, engaged: true }).moves, { march: "engaged", charge: "engaged" });
  assert.deepEqual(openTo({ ...at, move: "retreat" }).acts, { attack: "retreat", defend: "retreat", ready: "retreat", cast: "retreat" });
  assert.deepEqual(openTo({ ...at, move: "charge" }).acts, { defend: "charge", ready: "charge", cast: "charge" });
  assert.deepEqual([openTo({ ...at, move: "hold" }).acts, openTo({ ...at, move: "hold", disordered: true }).acts], [{}, { cast: "disordered" }]);
});

t("who throws after the front rank follows the formation and the weapon", () => {
  assert.equal(secondRank("phalanxFoot", { long: true, missile: false }), "reach");
  assert.equal(secondRank("phalanxFoot", { long: false, missile: false }), "");
  assert.equal(secondRank("looseFoot", { long: false, missile: false }), "rotate");
  assert.equal(secondRank("irregularFoot", { long: true, missile: false }), "");
  assert.equal(formationFor({ type: "heavyInfantry" }), "formedFoot");
  assert.equal(formationFor({ mounted: true }), "irregularMounted");
});

await later("a rank spreads over the foe before it, and one who fells cleaves on", async () => {
  const foe = marks(5, 5, 9);
  const blow = await strike({ count: 2, cleaves: 1, marks: foe, random: false, ...from(15, 3, 12) });
  assert.deepEqual([blow.throws, blow.hits, blow.felled, blow.fellers], [3, 2, 2, 1], "one who fells two is one who moves up");
  assert.deepEqual(blow.blows.map(({ target, cleave }) => [target, cleave]), [["m0", false], ["m1", false], ["m1", true]]);
  assert.equal(foe[2]?.hp, 9);
  const last = await strike({ count: 9, cleaves: 5, marks: marks(5), random: true, ...from(20, 20) });
  assert.deepEqual([last.throws, last.felled], [1, 1], "nobody is left to strike at");
});

await later("those behind come within reach as those before them fall, to a cleave and to the next rank", async () => {
  const rank = async (/** @type {{count: number, cleaves: number, foe: ReturnType<typeof marks>}} */ { count, cleaves, foe }) => (await strike({ count, cleaves, marks: foe, open: 2, random: false, ...from(...Array.from({ length: 20 }, () => 20)) })).blows.map(({ target }) => target);
  const foe = marks(5, 5, 5, 5, 5, 5);
  assert.deepEqual(await rank({ count: 3, cleaves: 0, foe }), ["m0", "m1"], "a third has nobody left before them");
  assert.deepEqual(await rank({ count: 2, cleaves: 1, foe }), ["m2", "m3", "m4", "m5"]);
});

t("what fell disorders a platoon, and what is lost in all tries its morale", () => {
  const at = breaksAt({ formations: [], sizes: SIZES, figures: FIGURES }, { size: "man", start: 11 });
  assert.deepEqual([at.disorder, at.morale], [3, 6], "the part of a platoon rounds up");
  assert.deepEqual(shaken({ felled: 3, down: 5, at }), { disordered: true, morale: false });
  assert.deepEqual(shaken({ felled: 1, down: 6, at }), { disordered: false, morale: true });
  assert.deepEqual(shaken({ felled: 0, down: 6, at }), { disordered: false, morale: false });
  assert.deepEqual([presses(FIGURES, 2, 4), presses(FIGURES, 3, 4), presses({}, 4, 4)], [false, true, false]);
});

t("a count of bodies fills one platoon after another and loses none", () => {
  const made = (/** @type {ReturnType<typeof body>} */ like) => ({ ...like, id: "new" });
  const three = apportion([body(1)], 29, { sizes: SIZES, made });
  assert.deepEqual(three.map(({ id, men }) => [id, men]), [["a", 12], ["new", 12], ["new", 5]]);
  assert.deepEqual(apportion(three, 8, { sizes: SIZES, made }).map(({ men }) => men), [8]);
  assert.deepEqual(apportion([], 8, { sizes: SIZES, made }), []);
});

console.log(`test-skirmish-logic: ${passed} checks passed.`);
