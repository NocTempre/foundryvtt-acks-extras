/**
 * On-hit ammunition (`scripts/equipment/on-hit.mjs`), offline: when a shot asks a
 * save and what the card carries (`onHitPost`), that the stack is read before
 * the spend can empty it (`settleShot`), and what the Save press writes
 * (`onHitOutcome`): nothing on a pass, one delayed-damage record on the world
 * clock on a fail, nothing and the Judge's line on a blank figure.
 * Every name and figure below is invented.
 *
 * Usage: node tools/test-on-hit.mjs
 */
import assert from "node:assert/strict";
import { TURN_SECONDS } from "./time-unit-fixture.mjs";
import { judgeEdit } from "./judge-edit-mock.mjs";
import { holding, passed, testAsync as t } from "./suite.mjs";
import { agedBy, daysApplied, effectsLeft, poisonUse, poisonedBy, readPoison } from "../scripts/equipment/poison-logic.mjs";

globalThis.Hooks = { once() {}, on() {}, callAll() {} };
class ForcedDeletion {}
globalThis.foundry = { utils: { randomID: () => "rid" }, data: { operators: { ForcedDeletion } } };
const gameStub = { i18n: { format: (key) => key, localize: (key) => key, has: () => false }, users: [], user: { isGM: true }, time: { worldTime: 1000 }, settings: { get: () => true } };
globalThis.game = gameStub;
globalThis.ui = { notifications: { warn() {}, error() {}, info() {} } };

const { onHitPost, onHitOutcome, settleShot, installOnHit } = await import("../scripts/equipment/on-hit.mjs");
const { ITEM_FLAGS, MODULE_ID } = await import("../scripts/equipment/constants.mjs");
const { FLAG_DELAYED_DAMAGE, FLAG_DRINK } = await import("../scripts/lib/constants.mjs");
const { WEAPON_CATEGORY } = await import("../scripts/equipment/config.mjs");

const FLAG = { saveKind: "sk", saveMod: -2, formula: "3d5", delayTurns: 4, source: "Row Q", cite: "XX p. 9" };
const stackOf = (flag, over = {}) => ({
  uuid: "Actor.a.Item.s",
  name: "Quiver, 9 Arrows",
  type: "item",
  system: { quantity: 9 },
  getFlag: (_m, key) => (key === "onHit" ? flag : undefined),
  ...over,
});
const attacker = { uuid: "Actor.a", name: "Archer" };
const target = { uuid: "Scene.s.Token.t", name: "Target" };

await t("the card flag keys stay as the equipment and lib name them", () => {
  assert.equal(ITEM_FLAGS.DRINK, FLAG_DRINK, "equipment's drink flag is lib's");
});

await t("no card on a miss, with no target token, or from a stack with no hit effect", () => {
  assert.equal(onHitPost({ stack: stackOf(FLAG), isHit: false, target, attacker }), null);
  assert.equal(onHitPost({ stack: stackOf(FLAG), isHit: undefined, target, attacker }), null, "only a true hit asks");
  assert.equal(onHitPost({ stack: stackOf(FLAG), isHit: true, target: null, attacker }), null);
  assert.equal(onHitPost({ stack: stackOf(undefined), isHit: true, target, attacker }), null);
  assert.equal(onHitPost({ stack: stackOf({ formula: "1d4" }), isHit: true, target, attacker }), null, "a flag with no count of turns is no effect");
  assert.equal(onHitPost({ stack: null, isHit: true, target, attacker }), null);
});

await t("a hit with a flagged stack posts the card for the struck token", () => {
  assert.deepEqual(onHitPost({ stack: stackOf(FLAG), isHit: true, target, attacker }), {
    kind: "onHit",
    itemUuid: "Actor.a.Item.s",
    title: "Row Q",
    subtitle: "Archer",
    subjects: [{ key: "Scene.s.Token.t", name: "Target" }],
    saveName: "sk",
    saveMod: -2,
    facts: { formula: "3d5", delayTurns: 4, source: "Row Q", cite: "XX p. 9", struckAt: null },
    speakerActorUuid: "Actor.a",
  });
});

await t("the strike's world time is stored and the delay counts from it", () => {
  const post = onHitPost({ stack: stackOf(FLAG), isHit: true, target, attacker, now: 500 });
  assert.equal(post.facts.struckAt, 500);
  assert.equal(onHitPost({ stack: stackOf(FLAG), isHit: true, target, attacker, now: undefined }).facts.struckAt, null);
});

await t("a blank source names the card by the stack, and a blank save stays blank", () => {
  const post = onHitPost({ stack: stackOf({ formula: "1d4", delayTurns: 2 }), isHit: true, target, attacker });
  assert.equal(post.title, "Quiver, 9 Arrows");
  assert.equal(post.saveName, "");
  assert.equal(post.saveMod, null, "a blank modifier is null, never zero");
  assert.deepEqual(post.facts, { formula: "1d4", delayTurns: 2, source: "", cite: "", struckAt: null });
});

/* The flag holds references to the row's figures; the hit reads them live. */
const { PRIORITY, registerTable, resetTables } = await import("../scripts/lib/tables.mjs");
const ref = (figure) => ({ value: "", doc: "zdoc", table: "ztable", row: "zrow", figure });
const REF_FLAG = { saveKind: ref("sk"), saveMod: ref("sm"), formula: ref("dmg"), delayTurns: ref("turns"), source: "Row R", cite: "XX p. 4" };
const register = (row, priority = PRIORITY.WORLD) => registerTable({ id: "zdoc", tables: { ztable: { zrow: row } } }, { priority });

await t("a flag of references reads each figure from the registered row at the hit", () => {
  resetTables();
  register({ sk: "qk", sm: -3, dmg: "2d7", turns: 5 });
  const post = onHitPost({ stack: stackOf(REF_FLAG), isHit: true, target, attacker });
  assert.equal(post.saveName, "qk");
  assert.equal(post.saveMod, -3);
  assert.deepEqual(post.facts, { formula: "2d7", delayTurns: 5, source: "Row R", cite: "XX p. 4", struckAt: null });
  resetTables();
});

await t("an override registered after the stack was flagged is what the hit reads", () => {
  resetTables();
  register({ sk: "qk", sm: -3, dmg: "2d7", turns: 5 });
  const stack = stackOf(REF_FLAG);
  assert.equal(onHitPost({ stack, isHit: true, target, attacker }).facts.formula, "2d7");
  judgeEdit({ id: "zdoc", tables: { ztable: { zrow: { dmg: "4d3", turns: 2, sm: 1 } } } });
  const post = onHitPost({ stack, isHit: true, target, attacker });
  assert.equal(post.facts.formula, "4d3");
  assert.equal(post.facts.delayTurns, 2);
  assert.equal(post.saveMod, 1);
  resetTables();
});

await t("a reference whose figure is blank reads null: no formula or no whole count is no effect, a blank save stays null", () => {
  resetTables();
  assert.equal(onHitPost({ stack: stackOf(REF_FLAG), isHit: true, target, attacker }), null, "nothing registered");
  register({ dmg: "1d4", turns: 1.5 });
  assert.equal(onHitPost({ stack: stackOf(REF_FLAG), isHit: true, target, attacker }), null, "a turn count that is not whole");
  register({ dmg: "1d4", turns: 2 });
  const post = onHitPost({ stack: stackOf(REF_FLAG), isHit: true, target, attacker });
  assert.equal(post.saveName, "");
  assert.equal(post.saveMod, null);
  resetTables();
});

await t("a plain stated value in a slot reads as itself, beside a reference in another", () => {
  resetTables();
  register({ turns: 6 });
  const mixed = { ...FLAG, delayTurns: ref("turns") };
  const post = onHitPost({ stack: stackOf(mixed), isHit: true, target, attacker });
  assert.equal(post.facts.formula, "3d5");
  assert.equal(post.facts.delayTurns, 6);
  assert.equal(post.saveMod, -2);
  resetTables();
});

await t("a passed save writes nothing", () => {
  assert.deepEqual(onHitOutcome({ phase: "verdict", saved: true, card: { ...FLAG, title: "Row Q" } }), { records: [], names: [], life: "raised" });
});

await t("a failed save writes one record on the world clock, the formula rolled when due", () => {
  const done = onHitOutcome({ phase: "verdict", saved: false, card: { ...FLAG, title: "Row Q" } });
  assert.equal(done.records.length, 1);
  assert.equal(done.life, "timed");
  assert.deepEqual(done.names, ["Row Q"]);
  const flag = done.records[0].flags[MODULE_ID][FLAG_DELAYED_DAMAGE];
  assert.deepEqual(flag, { dueAt: 1000 + 4 * TURN_SECONDS, amount: null, formula: "3d5", source: "Row Q", cite: "XX p. 9" });
  assert.equal(done.records[0].name, "Row Q");
  assert.ok(!("combatId" in flag), "no combat clock beside the world's");
});

await t("a card with no formula, no count or no readable clock writes nothing and is the Judge's", () => {
  const judge = { records: [], names: [], life: "raised", state: "judge", judge: true, why: "figure" };
  assert.deepEqual(onHitOutcome({ phase: "verdict", saved: false, card: { ...FLAG, formula: "" } }), judge);
  assert.deepEqual(onHitOutcome({ phase: "verdict", saved: false, card: { ...FLAG, delayTurns: null } }), judge);
  assert.deepEqual(onHitOutcome({ phase: "verdict", saved: false, card: { ...FLAG, delayTurns: 0 } }), judge);
  holding(gameStub.time, { worldTime: null }, () => {
    assert.deepEqual(onHitOutcome({ phase: "verdict", saved: false, card: FLAG }), judge, "an unreadable clock");
  });
});

await t("any phase but the Save press writes nothing", () => {
  assert.deepEqual(onHitOutcome({ phase: "apply", saved: false, card: FLAG }), { records: [], names: [], life: "raised" });
});

await t("installOnHit registers the writer without a world", async () => {
  await installOnHit();
});

/* The shot: the stack is read before the spend empties it. */
const bow = { id: "w", name: "Zorgle Bow", type: "weapon", system: { missile: true, melee: false } };
const profile = { cat: WEAPON_CATEGORY.BOW_CROSSBOW, key: "zorgle" };
const lastArrow = () => {
  const s = stackOf(FLAG, { name: "Quiver, 1 Arrows", system: { quantity: 1 } });
  return s;
};
const actorWith = (stack) => ({ uuid: "Actor.a", name: "Archer", items: [bow, stack] });

await t("the spend that empties the stack does not hide it from the card", async () => {
  const stack = lastArrow();
  const actor = actorWith(stack);
  const order = [];
  const spend = async () => {
    order.push("spend");
    stack.system.quantity = 0;
  };
  const posted = [];
  const post = async (card) => {
    order.push("post");
    posted.push(card);
  };
  settleShot({ actor, item: bow, ctx: {}, outcome: { resolution: { isHit: true }, result: { target } }, type: "missile", profile }, { spend, post });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(order, ["spend", "post"]);
  assert.equal(posted.length, 1, "the emptied stack still asked its save");
  assert.equal(posted[0].itemUuid, "Actor.a.Item.s");
});

await t("the spend is called as it always was, and a miss or a missing target posts nothing", async () => {
  const calls = [];
  const spend = async (...args) => calls.push(args);
  const post = async () => assert.fail("no card");
  const actor = actorWith(stackOf(FLAG));
  settleShot({ actor, item: bow, outcome: { resolution: { isHit: false }, result: { target } }, type: "missile", profile }, { spend, post });
  settleShot({ actor, item: bow, outcome: { resolution: { isHit: true }, result: {} }, type: "missile", profile }, { spend, post });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0], [actor, bow, profile, { type: "missile" }]);
});

await t("the target falls back to the attack context's", async () => {
  const posted = [];
  settleShot({ actor: actorWith(stackOf(FLAG)), item: bow, ctx: { target }, outcome: { resolution: { isHit: true }, result: {} }, type: "missile", profile }, { spend: async () => {}, post: async (c) => posted.push(c) });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(posted[0]?.subjects[0].key, "Scene.s.Token.t");
});

await t("a failed spend or a failed post is logged and never thrown", async () => {
  const logged = [];
  await holding(console, { error: (...a) => logged.push(a) }, async () => {
    assert.doesNotThrow(() =>
      settleShot({ actor: actorWith(stackOf(FLAG)), item: bow, outcome: { resolution: { isHit: true }, result: { target } }, type: "missile", profile }, {
        spend: async () => { throw new Error("spend"); },
        post: async () => { throw new Error("post"); },
      }),
    );
    await new Promise((r) => setTimeout(r, 0));
  });
  assert.equal(logged.length, 2);
});

const VENOM = { saveMod: -1, injury: { time: "3", unit: "round" }, effects: [{ kind: "damage", amount: "5d3" }, { kind: "paralyzed", amount: "2", unit: "turn" }], appliedAt: 1000 };

await t("a poisoned weapon calls for the target's save on a hit, and pricks an untrained hand on a 1", () => {
  const coat = readPoison(VENOM);
  const asks = (/** @type {boolean} */ isHit, /** @type {number} */ natural, trained = false, poison = coat) => poisonedBy({ poison, isHit, natural, trained });
  assert.deepEqual([asks(true, 12), asks(false, 12), asks(false, 1), asks(false, 1, true)], ["target", null, "attacker", null]);
  assert.equal(asks(false, 1, false, readPoison({ ...VENOM, appliedAt: null })), null, "a creature's own venom does not prick it");
  assert.equal(asks(true, 12, false, readPoison({ ...VENOM, injury: null, ingestion: { time: "1", unit: "hour" } })), null, "a poison that must be eaten does nothing on a blade");
});

await t("a creature's venom is its poison, or the special attack that is one", async () => {
  const { venomOn } = await import("../scripts/equipment/item-sheet/poison-fields.mjs");
  const { strikeFlag } = await import("../scripts/importer/monster-strikes.mjs");
  const bears = (/** @type {object} */ flags, type = "weapon") => venomOn({ type, flags: { [MODULE_ID]: flags } });
  const bite = strikeFlag({ on: "bite", kinds: ["paralyzed"], unit: "turn", rounds: "2d3", save: { category: "death", modifier: { flat: -3 } } }, "XX p. 9");
  // An import of an earlier build holds no mark.
  const { venom: _mark, ...older } = bite;
  for (const strike of [bite, older]) {
    assert.deepEqual(readPoison(bears({ strike })), readPoison({ saveMod: -3, injury: { unit: "instant" }, effects: [{ kind: "paralyzed", amount: "2d3", unit: "turn" }], cite: "XX p. 9" }), "the dose is the bite's own");
  }
  assert.ok(bears({ strike: { type: "poisonous", save: "paralysis" } }), "poisonous damage is a venom whatever its save");
  assert.ok(bears({ strike: strikeFlag({ ability: "venom", save: { category: "death" } }, "") }, "ability"), "so is the ability that is one");
  assert.equal(bears({ poison: { saveMod: 5 }, strike: bite }).saveMod, 5, "a poison given by hand comes first");
  assert.deepEqual([bears({}), bears({ strike: { save: "paralysis" } }), bears({ strike: { save: "death", when: "near" } }), bears({ strike: { save: "death" } }, "ability")], [null, null, null, null], "a grab, a stench and a gaze are none");
});

await t("a coat weakens by the day: an easier save, then no damage, its conditions kept", () => {
  const figures = { secondSave: 3, secondShare: 0.25, thirdSave: 6 };
  const coat = readPoison(VENOM);
  assert.deepEqual([1000, 1099, 1100, 1250].map((now) => daysApplied(coat, now, 100)), [0, 0, 1, 2]);
  const use = (/** @type {number} */ days, given = figures) => poisonUse(coat, { days, figures: given });
  assert.deepEqual([0, 1, 2, 5].map((days) => [use(days).saveMod, use(days).share, use(days).effects.length]), [[-1, 1, 2], [2, 0.25, 2], [5, 0, 1], [5, 0, 1]]);
  assert.equal(use(5).effects[0].kind, "paralyzed");
  assert.deepEqual(agedBy(1, null), { bonus: 0, share: 1, blank: true }, "with no figure it stands as printed, and says so");
  assert.deepEqual([effectsLeft(coat, true).length, effectsLeft(coat, false).length, effectsLeft({ ...coat, pass: "half" }, true).length], [0, 2, 1]);
});

console.log(`\n${passed} passed`);
