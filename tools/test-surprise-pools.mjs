/**
 * The Surprise Matrix's pools and its failed roll (scripts/lib/patches/surprise-card.mjs).
 *
 * Stand-in hooks, notices and matrix: what this pins is that a combatant with
 * no surprise figures is taken out of the matrix's own pools before core
 * rolls, that a roll core throws out of is caught and named rather than lost,
 * and which side the notice names. That core's matrix then rolls and starts
 * the combat is the live recipe's to prove.
 */
import assert from "node:assert/strict";
import { holding, passed, testAsync as ok } from "./suite.mjs";

const hooks = {};
/** @type {({console?: boolean} | undefined)[]} The options each error notice came with. */
const told = [];
const notices = { info: [], error: [] };
globalThis.Hooks = {
  on: (name, fn) => { (hooks[name] ??= []).push(fn); },
  off: (name, fn) => { hooks[name] = (hooks[name] ?? []).filter((f) => f !== fn); },
};
globalThis.game = {
  settings: { get: () => false },
  i18n: { localize: (k) => k, format: (k, d = {}) => (Object.keys(d).length ? `${k}|${Object.values(d).join(",")}` : k), has: () => true },
};
globalThis.ui = { notifications: { info: (m) => notices.info.push(m), error: (/** @type {string} */ m, /** @type {{console?: boolean} | undefined} */ options) => told.push(options) && notices.error.push(m) } };

const { installSurpriseCardPatch, leaveOutUnrollable, emptySides } = await import("../scripts/lib/patches/surprise-card.mjs");
installSurpriseCardPatch();

const combatant = (name, surprise = { surpriseothers: 0, avoidsurprise: 0 }) => ({ name, actor: { name, system: surprise ? { surprise } : {} } });
const pools = () => ({
  friendly: [combatant("Fighter"), combatant("Party", null)],
  hostile: [combatant("Orc"), { name: "Ghost", actor: null }],
  neutral: [],
  secret: [],
});

/** A matrix whose core action reads every combatant's figures, as core's does. */
function matrix(poolSet, marks = null) {
  const reached = [];
  const core = async function () {
    const all = Object.values(this.options.pools).flat();
    for (const c of all) void c.actor.system.surprise.avoidsurprise;
    if (!this.options.pools.friendly.length) throw new Error("Unresolved StringTerm -Infinity requested for evaluation");
    reached.push(all.map((c) => c.name));
    marks?.();
  };
  const app = { options: { classes: ["surprise-matrix-app"], actions: { rollSurprise: core }, pools: poolSet } };
  hooks.renderApplicationV2.forEach((fn) => fn(app));
  return { app, reached };
}
const click = (app) => app.options.actions.rollSurprise.call(app, {}, {});

await ok("a combatant with no actor or no surprise figures leaves the pools; the rest stay", () => {
  const p = pools();
  assert.deepEqual(leaveOutUnrollable(p), ["Party", "Ghost"]);
  assert.deepEqual(p.friendly.map((c) => c.name), ["Fighter"]);
  assert.deepEqual(p.hostile.map((c) => c.name), ["Orc"]);
});

await ok("a side with nothing left is named", () => {
  assert.deepEqual(emptySides({ friendly: [], hostile: [combatant("Orc")] }), ["adventurers"]);
  assert.deepEqual(emptySides({ friendly: [combatant("Fighter")], neutral: [combatant("Orc")] }), []);
});

await ok("core rolls the pools with the unrollable combatants left out, and the user is told who", async () => {
  notices.info.length = notices.error.length = 0;
  const { app, reached } = matrix(pools());
  await click(app);
  assert.deepEqual(reached, [["Fighter", "Orc"]]);
  assert.deepEqual(notices.info, ["ACKS-LIB.surprise.leftOut|Party, Ghost"]);
  assert.deepEqual(notices.error, []);
});

await ok("core's mark never lands on a sleeper, though core does not wait for it", async () => {
  /** @type {string[]} */
  const marked = [];
  const body = (/** @type {string} */ name, /** @type {string[]} */ ...statuses) => {
    const toggleStatusEffect = (/** @type {string} */ id) => Promise.resolve().then(() => marked.push(`${name}: ${id}`));
    return { name, actor: { system: { surprise: {} }, statuses: new Set(statuses), toggleStatusEffect } };
  };
  const dreamer = body("Dreamer", "slumbering");
  const friendly = [dreamer, body("Sentry")];
  const { app } = matrix({ friendly, hostile: [combatant("Orc")], neutral: [], secret: [] }, () => {
    for (const { actor } of friendly) void actor.toggleStatusEffect("surprised");
  });
  await click(app);
  await dreamer.actor.toggleStatusEffect("prone");
  assert.deepEqual(marked, ["Sentry: surprised", "Dreamer: prone"]);
});

await ok("a roll core throws out of is caught, and the notice names the side left empty", async () => {
  notices.info.length = notices.error.length = 0;
  told.length = 0;
  /** @type {unknown[]} */
  const logged = [];
  await holding(console, { error: (/** @type {unknown} */ line) => logged.push(line) }, async () => {
    const { app, reached } = matrix({ friendly: [combatant("Party", null)], hostile: [combatant("Orc")], neutral: [], secret: [] });
    await click(app);
    assert.deepEqual(reached, []);
  });
  assert.deepEqual(notices.error, ["ACKS-LIB.surprise.sideEmpty|ACKS-LIB.surprise.adventurers"]);
  assert.deepEqual(logged, [], "an empty side is no fault, so the console stays clean");
  assert.deepEqual(told, [{ console: false }], "and the notice itself stays off the console");
});

/** @type {(rollSurprise: () => Promise<unknown>) => Promise<void>} Press a cell of a matrix whose adventurers' side is empty, over this core action. */
const pressEmpty = async (rollSurprise) => {
  notices.error.length = 0;
  const app = { options: { classes: ["surprise-matrix-app"], actions: { rollSurprise }, pools: { ...pools(), friendly: [] } } };
  hooks.renderApplicationV2.forEach((fn) => fn(app));
  await click(app);
};

await ok("a cell where nobody rolls still goes through with a side empty", async () => {
  /** @type {string[]} */
  const went = [];
  await pressEmpty(() => Promise.resolve(went.push("core")));
  assert.deepEqual([went, notices.error], [["core"], []]);
});

await ok("any other throw is caught with the general notice, a side left empty or not", async () => {
  await holding(console, { error: () => {} }, () => pressEmpty(() => Promise.reject(new Error("boom"))));
  assert.deepEqual(notices.error, ["ACKS-LIB.surprise.failed"]);
});

console.log(`\n${passed} passed`);
