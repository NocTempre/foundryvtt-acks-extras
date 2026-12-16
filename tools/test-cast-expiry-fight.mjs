/**
 * Offline test of what a fight does to a condition record that counts its
 * bearer's turns (scripts/magic/cast-expiry.mjs `registerCastExpiry`): the
 * world clock lifts nothing while the fight holds the bearer's turn, and when
 * the fight is deleted or the combatant leaves it the turns left become the
 * record's clock end and the clock then lifts it on time.
 *
 * Run: node tools/test-cast-expiry-fight.mjs
 */
import assert from "node:assert/strict";
import { ROUND_SECONDS } from "./time-unit-fixture.mjs";

let failed = 0;
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL ${name}\n     ${error?.stack ?? error}`);
  }
}

const hooks = new Map();
globalThis.Hooks = {
  on: (name, fn) => hooks.set(name, [...(hooks.get(name) ?? []), fn]),
  once() {},
};
const call = (name, ...args) => (hooks.get(name) ?? []).map((fn) => fn(...args));
globalThis.foundry = { utils: { randomID: () => "id" } };

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

/**
 * An actor holding one condition record on fight c1, bearer k1, with its clock
 * of `rounds` rounds from `startTime` and a turn flag of `count` and `seen`;
 * the world clock stands at `now`.
 */
async function world({ rounds = 1, startTime = 100, edge = "end", count = 1, seen = 0, now = 100 + ROUND_SECONDS } = {}) {
  const { spellEffectData } = await import("../scripts/magic/spell-effect.mjs");
  const data = spellEffectData({
    spell: { uuid: "S", name: "N", img: "i" },
    caster: { uuid: "C" },
    castId: "x",
    role: "recipient",
    statuses: ["afraid"],
    startTime,
    duration: { value: rounds, units: "rounds" },
    turnLife: { combatId: "c1", combatantId: "k1", edge, count, seen },
  });
  const actor = { uuid: "Actor.1", effects: [], deleted: [] };
  const effect = {
    id: "e1",
    uuid: "Actor.1.ActiveEffect.e1",
    parent: actor,
    flags: data.flags,
    update: async (update) => {
      for (const [path, value] of Object.entries(update)) {
        const keys = path.split(".").slice(1);
        const last = keys.pop();
        let at = effect.flags;
        for (const key of keys) at = at[key];
        at[last] = value;
      }
    },
  };
  actor.effects = [effect];
  actor.deleteEmbeddedDocuments = async (_type, ids) => {
    actor.deleted.push(...ids);
    actor.effects = actor.effects.filter((e) => !ids.includes(e.id));
  };
  const combat = { id: "c1", started: true, combatants: new Map([["k1", { id: "k1" }]]) };
  globalThis.game = {
    users: { activeGM: { isSelf: true } },
    time: { worldTime: now },
    combats: new Map([["c1", combat]]),
    actors: [actor],
    scenes: [],
    i18n: { format: (key) => key, localize: (key) => key },
  };
  return { actor, effect, combat };
}

const { registerCastExpiry } = await import("../scripts/magic/cast-expiry.mjs");
registerCastExpiry();
const step = async (worldTime) => {
  game.time.worldTime = worldTime;
  call("updateWorldTime", worldTime, ROUND_SECONDS);
  await settle();
};
const mark = (effect) => effect.flags["acks-extras"].spellEffect;

await test("a party fight's clock steps lift no record whose turn the fight still holds", async () => {
  const { actor } = await world();
  await step(100 + 2 * ROUND_SECONDS);
  assert.deepEqual(actor.deleted, [], "the one-round clock passed before the bearer's turn began");
});

await test("a fight deleted after the clock passed a record's round lifts it at once, where nothing steps the clock", async () => {
  const { actor, combat } = await world({ now: 100 + 3 * ROUND_SECONDS });
  game.combats.delete("c1");
  call("deleteCombat", combat);
  await settle();
  assert.deepEqual(actor.deleted, ["e1"], "the written clock end is the sooner");
});

await test("a fight deleted with the clock unmoved writes the turns left as the clock, and the clock then lifts the record on time", async () => {
  const now = 5000;
  const { actor, effect, combat } = await world({ rounds: 4, startTime: now, edge: "start", count: 4, seen: 3, now });
  game.combats.delete("c1");
  call("deleteCombat", combat);
  await settle();
  assert.deepEqual(mark(effect).duration, { value: 1, units: "rounds" }, "four rounds of clock, one turn left");
  assert.equal(mark(effect).startTime, now);
  assert.deepEqual(actor.deleted, []);
  await step(now + ROUND_SECONDS);
  assert.deepEqual(actor.deleted, ["e1"], "the turns left have run");
});

await test("a combatant that leaves a live fight converts its own records, and one with no turns left is lifted at once", async () => {
  const now = 5000;
  const { actor, effect } = await world({ rounds: 3, startTime: now, edge: "start", count: 1, seen: 1, now });
  game.combats.get("c1").combatants.delete("k1");
  call("deleteCombatant", { id: "k1", parent: { id: "c1" } });
  await settle();
  assert.deepEqual(mark(effect).duration, { value: 0, units: "rounds" });
  assert.deepEqual(actor.deleted, ["e1"], "its turn was the one counted");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
