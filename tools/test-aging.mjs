// @ts-check
/**
 * Growing old (`scripts/lib/aging.mjs`, RR 19) and scars adding up
 * (`scarringStanding`, RR 517). Every year, adjustment and count is INVENTED.
 * What this pins is the shape: adjustments add up from stage to stage, a loss
 * stops at the class's minimum or the floor and never raises a score, and a
 * raise in age owes one save for each threshold it passes.
 */
import assert from "node:assert/strict";
import { ageCategoryOf, clampAdjustments, cumulativeAdjustment, lastListedYear, oldAgeSavesOwed, oldAgeThresholds, scoreFloor } from "../scripts/lib/aging.mjs";
import { scarringStanding } from "../scripts/lib/wounds.mjs";
import { passed, test as t } from "./suite.mjs";

/** @type {import("../scripts/lib/aging.mjs").AgingRow} */
const ROW = { youth: [5, 9], adult: [10, 19], middleAged: [20, 29], old: [30, 39], ancient: [40, 47] };
const STEPS = { youth: { str: -3, dex: 2 }, adult: { str: 3, dex: -1 }, middleAged: { str: -1, wis: 2 }, old: { str: -4, con: -2 }, ancient: { con: -5 } };

t("a category starts on its own first year", () => {
  assert.deepEqual([4, 9, 10, 29, 30, 90].map((age) => ageCategoryOf(ROW, age)), [0, 0, 1, 2, 3, 4]);
  assert.equal(ageCategoryOf(ROW, Number.NaN), 1, "an unstated age is an adult's");
  assert.equal(ageCategoryOf({ ...ROW, old: null }, 35), 2, "a stage the race lacks is passed over");
});

t("each stage's adjustment adds to those before it", () => {
  assert.deepEqual(cumulativeAdjustment(STEPS, 1), { str: 0, dex: 1 });
  assert.deepEqual(cumulativeAdjustment(STEPS, 4), { str: -5, dex: 1, wis: 2, con: -7 });
  assert.deepEqual(cumulativeAdjustment(STEPS, null), {});
});

t("a loss stops at the class's minimum, else at the floor, and never raises a score", () => {
  const requirements = [{ attr: "str", min: 11 }, { attr: "dex", min: 2 }];
  assert.equal(scoreFloor("dex", requirements, 4), 4, "a minimum under the floor does not lower it");
  assert.equal(scoreFloor("wis", requirements), null);
  const scores = { str: 13, con: 8, dex: 3, wis: 10 };
  assert.deepEqual(clampAdjustments(scores, { str: -5, con: -7, dex: -1, wis: 2 }, { requirements, floor: 4 }), { str: -2, con: -4, dex: 0, wis: 2 });
});

t("a save falls due at the old and ancient years plus Constitution, then every year from the last", () => {
  assert.deepEqual(oldAgeThresholds(ROW, { old: 6, ancient: 4 }).map(({ key, age }) => [key, age]), [["old", 36], ["ancient", 44], ["last", 47]]);
  assert.equal(oldAgeThresholds(ROW, null)[0]?.age, null, "no Constitution, no date");
  const owed = (/** @type {number} */ from, /** @type {number} */ to) => oldAgeSavesOwed(ROW, { old: 6, ancient: 4 }, from, to).map(({ age }) => age);
  assert.deepEqual(owed(35, 36), [36]);
  assert.deepEqual(owed(36, 43), [], "a threshold already passed is not owed twice");
  assert.deepEqual(owed(30, 49), [36, 44, 47, 48, 49]);
  assert.deepEqual(owed(49, 30), [], "growing younger owes nothing");
  assert.equal(lastListedYear({ ...ROW, ancient: [40, 999] }), 40, "an open last stage is counted from its first year");
});

t("scars of one tier add up to one of the next", () => {
  const rule = { minorsPerNotable: 2, notablesPerGruesome: 4, notableImpersonation: null, gruesomeIntimidation: null, gruesomeOtherReactions: null, cite: "" };
  const tier = (/** @type {number} */ minor, /** @type {number} */ notable) => scarringStanding(Array.from({ length: minor + notable }, (_, i) => (i < minor ? "minor" : "notable")), rule).tier;
  assert.deepEqual([tier(0, 0), tier(1, 0), tier(2, 0), tier(1, 3), tier(2, 3)], ["none", "minor", "notable", "notable", "gruesome"]);
});

console.log(`\n${passed} passed`);
