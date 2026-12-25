// @ts-check
/**
 * Naming magic arms and armour (`scripts/equipment/overlays/named.mjs`, JJ
 * 399). Every name and ladder is INVENTED. What this pins: the true name gives
 * everything, a wrong guess waits for a level, and a new name gives one rung,
 * then one more for each level its present bearer gains.
 */
import assert from "node:assert/strict";
import { ITEM_FLAGS, MODULE_ID } from "../scripts/equipment/constants.mjs";
import { advanceOnLevelUp, advanceWieldedOnLevelUp, canGuess, levelsGained, renameUpdates, resolveGuess, unlockedBonuses } from "../scripts/equipment/overlays/named.mjs";
import { passed, test as t } from "./suite.mjs";

const LADDER = ["damage", "hit", "ac", "hit"];
const PATH = `flags.${MODULE_ID}.${ITEM_FLAGS.NAMED}`;
/** An item only as far as the rule reads one. */
const blade = (/** @type {object} */ record = {}, equipped = true) => {
  const held = { trueName: "Quill Of Ash", ladder: LADDER, ...record };
  return /** @type {never} */ ({ system: { equipped }, getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => (scope === MODULE_ID && key === ITEM_FLAGS.NAMED ? held : undefined) });
};
const bearer = (/** @type {string} */ id, /** @type {number} */ level, /** @type {object[]} */ items = []) => /** @type {never} */ ({ id, items, system: { details: { level } } });

t("the true name, however it is cased, reveals every power", () => {
  const { correct, updates } = resolveGuess(blade(), bearer("a", 2), "  quill of  ASH ");
  assert.equal(correct, true);
  assert.deepEqual(updates, { [`${PATH}.revealed`]: true, [`${PATH}.givenName`]: "Quill Of Ash", name: "Quill Of Ash" });
  assert.deepEqual(unlockedBonuses(blade({ revealed: true })), { hit: 2, damage: 1, ac: 1, encumbrance: 0, power: 0 });
});

t("a wrong guess bars that bearer until a higher level, and no other", () => {
  const { correct, updates } = resolveGuess(blade(), bearer("a", 2), "Ash");
  assert.equal(correct, false);
  assert.deepEqual(updates, { [`${PATH}.guesses`]: { a: 2 } });
  const guessed = blade({ guesses: { a: 2 } });
  assert.deepEqual([canGuess(guessed, bearer("a", 2)), canGuess(guessed, bearer("a", 3)), canGuess(guessed, bearer("b", 1))], [false, true, true]);
  assert.equal(resolveGuess(guessed, bearer("a", 2), "Quill Of Ash").allowed, false, "even the right name waits");
});

t("a new name gives the first rung of the Judge's order", () => {
  assert.equal(renameUpdates(blade(), "Kettle", 5)[`${PATH}.unlocked`], 1);
  assert.deepEqual(unlockedBonuses(blade({ unlocked: 1 })), { hit: 0, damage: 1, ac: 0, encumbrance: 0, power: 0 });
  assert.equal(renameUpdates(blade({ unlocked: 3 }), "Kettle", 1)[`${PATH}.unlocked`], 3, "a later bearer keeps what was unlocked");
});

t("each level gained while it is borne gives one more rung, up to the last", () => {
  assert.deepEqual(advanceOnLevelUp(blade({ unlocked: 1 })), { [`${PATH}.unlocked`]: 2 });
  assert.deepEqual(advanceOnLevelUp(blade({ unlocked: 3 }), 5), { [`${PATH}.unlocked`]: 4 });
  assert.equal(advanceOnLevelUp(blade({ unlocked: 4 })), null);
  assert.equal(advanceOnLevelUp(blade({ revealed: true })), null);
  const worn = blade({ unlocked: 1 });
  assert.deepEqual(advanceWieldedOnLevelUp(bearer("a", 3, [worn, blade({ unlocked: 1 }, false)])).map(({ item }) => item === worn), [true], "one left in the pack learns nothing");
  assert.deepEqual([levelsGained(2, 4), levelsGained(4, 2), levelsGained(null, 4)], [2, 0, 0]);
});

console.log(`\n${passed} passed`);
