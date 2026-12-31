/**
 * A record that ends when its bearer is hurt or attacks (`lib/ends-on.mjs`, and
 * the loss hooks of `lib/status-effects.mjs`).
 *
 * The pure half is checked on its own: which causes a flag names and which
 * effect ids a cause ends. The tracker's half runs the installed hooks over
 * mock actors: damage and an attack each delete only the records whose flag
 * names them, by id; a hit point loss that does not lower them, another
 * client's update and an actor with nothing to lose do nothing; the slumbering
 * state is lost to damage and to a move; a record and a state that damage
 * costs together are taken in order, once each; and a failed saving throw ends
 * the records that name one, by each way a save is made.
 */
import assert from "node:assert/strict";
import { conditionWorld, deleteLogged, sevens } from "./foundry-mock.mjs";
import { holding, passed, putBack, tally as ok } from "./suite.mjs";
import { MODULE_ID, FLAG_ENDS_ON } from "../scripts/lib/constants.mjs";
import { ENDS_ON_CAUSES, readEndsOn, endedBy } from "../scripts/lib/ends-on.mjs";
import { CONDITIONS, lostTo, spentBy } from "../scripts/lib/conditions.mjs";
import { POST_ATTACK_HOOK } from "../scripts/lib/patches/attack-throw.mjs";

/** An effect stand-in carrying an `endsOn` flag, or none. */
const effect = (id, causes) => ({ id, name: `record ${id}`, flags: causes === undefined ? {} : { [MODULE_ID]: { [FLAG_ENDS_ON]: causes } } });

/* --- the pure half ------------------------------------------------------------- */

{
  assert.deepEqual([...ENDS_ON_CAUSES], ["damage", "attack", "cast", "save"]);
  assert.deepEqual(readEndsOn(["damage", "attack"]), ["damage", "attack"]);
  assert.deepEqual(readEndsOn(["attack", "attack", "sleep", 3, null]), ["attack"], "a word that is no cause is dropped, a cause is kept once");
  assert.deepEqual(readEndsOn("damage"), [], "a flag that is not a list names nothing");
  assert.deepEqual(readEndsOn(undefined), []);
  const all = [effect("d", ["damage"]), effect("a", ["attack"]), effect("b", ["damage", "attack"]), effect("n", []), effect("x"), { flags: { [MODULE_ID]: { [FLAG_ENDS_ON]: ["damage"] } } }];
  assert.deepEqual(endedBy(all, "damage"), ["d", "b"], "by id, only the records naming the cause; an effect with no id is left out");
  assert.deepEqual(endedBy(all, "attack"), ["a", "b"]);
  assert.deepEqual(endedBy(all, "moved"), [], "a word that is no cause ends nothing");
  assert.deepEqual(endedBy(null, "damage"), []);
  ok("readEndsOn keeps the known causes and endedBy names the ids a cause ends");
}

/* --- the catalogue ------------------------------------------------------------- */

{
  assert.deepEqual(CONDITIONS.slumbering.lost, ["attacked", "damage", "moved"]);
  assert.deepEqual(lostTo(["slumbering", "cover-waist-high"], "damage"), ["slumbering"]);
  assert.deepEqual([lostTo(["slumbering"], "moved"), spentBy(["hidden", "sneaking"], "moved"), spentBy(["hidden", "sneaking"], "attack")], [["slumbering"], ["hidden"], ["hidden", "sneaking"]]);
  assert.deepEqual(lostTo(["slumbering"], "save"), [], "a failed save does not wake it");
  ok("slumbering is lost to damage and to a move; a move spends hiding, an attack hiding and sneaking");
}

/* --- the tracker's half -------------------------------------------------------- */

const { installConditionRolls, loseRecords } = await import("../scripts/lib/status-effects.mjs");

const log = [];
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const seen = () => log.splice(0);

class FakeActor {
  constructor(name, { hp = 10, statuses = [] } = {}) {
    this.name = name;
    this.uuid = `Actor.${name}`;
    this.statuses = new Set(statuses);
    this.effects = [];
    this.system = { hp: { value: hp } };
  }

  async toggleStatusEffect(id, { active }) {
    assert.equal(active, false);
    this.statuses.delete(id);
    log.push(`lift ${id}`);
  }

  rollSave(_save, total = 0) { return { total, dice: [{ results: [{ result: total }] }] }; }
  _calculateMovement() {}
  deleteEmbeddedDocuments(type, ids) { return deleteLogged(this, log, type, ids); }
}

/** An actor holding the effects `[id, causes]`, and the hit points it has. */
function bearer(name, records, opts) {
  const actor = new FakeActor(name, opts);
  for (const [id, causes] of records) actor.effects.push(effect(id, causes));
  return actor;
}

/** The hit points fall to `to`: the pre-update marks the operation, the update hands it back. */
async function hurt(actor, to, { user = "me" } = {}) {
  const options = {};
  const changed = { system: { hp: { value: to } } };
  fire("preUpdateActor", actor, changed, options);
  actor.system.hp.value = to;
  fire("updateActor", actor, changed, options, user);
  await tick();
}

const was = { CONFIG: globalThis.CONFIG, Hooks: globalThis.Hooks, ui: globalThis.ui, game: globalThis.game };
const { fire } = conditionWorld({ Actor: FakeActor, info: (message) => log.push(`told ${message}`), format: (k, data) => `${k} ${JSON.stringify(data ?? {})}` });

try {
  CONFIG.queries ??= {};
  installConditionRolls();

  // Damage ends the records that name it, by id, and no others.
  {
    const actor = bearer("hurt", [["d", ["damage"]], ["a", ["attack"]], ["b", ["damage", "attack"]], ["n", undefined]]);
    await hurt(actor, 4);
    const told = seen();
    assert.deepEqual(told.filter((l) => l.startsWith("delete")), ["delete d", "delete b"], "only the records naming damage are deleted");
    assert.deepEqual(actor.effects.map((e) => e.id), ["a", "n"], "an attack-only record and a plain one stay");
    assert.equal(told.filter((l) => l.startsWith("told")).length, 1, "one notice names what ended");
    assert.ok(told.find((l) => l.startsWith("told")).includes("record d, record b"));
    ok("damage deletes by id the records whose flag names it and leaves the rest");
  }

  // An attack ends the attacker's records that name it.
  {
    const actor = bearer("striker", [["d", ["damage"]], ["a", ["attack"]], ["b", ["damage", "attack"]]]);
    const target = Object.assign(bearer("abed", [], { statuses: ["slumbering"] }), { isOwner: true });
    fire(POST_ATTACK_HOOK, actor, { type: "melee", targetActor: target }, { total: 12 });
    await tick();
    assert.deepEqual(seen().filter((l) => !l.startsWith("told")), ["delete a", "delete b", "lift slumbering"], "the attacker's records go, and the attack wakes its target");
    assert.deepEqual(actor.effects.map((e) => e.id), ["d"], "a record that waits on damage outlives the attack");
    ok("a resolved attack deletes the attacker's own records that name an attack");
  }

  // A player's attack on a creature that is not theirs is asked of the Judge's client, which has to answer.
  {
    const target = bearer("abed far", [], { statuses: ["slumbering"] });
    const attacker = Object.assign(bearer("far striker", []), { testUserPermission: (/** @type {{id: string}} */ user) => user.id === "anna" });
    /** @type {{fromUuidSync: unknown}} */
    const world = globalThis;
    const held = { find: world.fromUuidSync, users: /** @type {unknown} */ (game.users) };
    world.fromUuidSync = (/** @type {string} */ uuid) => ({ target, attacker })[uuid] ?? null;
    game.users = { get: (/** @type {string} */ id) => ({ id, isGM: false, viewedScene: null }), activeGM: null };
    await tick();
    const asked = /** @type {[string, (data: object, by: object) => Promise<unknown>][]} */ (Object.entries(/** @type {object} */ (CONFIG.queries)));
    const answer = asked.find(([name]) => name.endsWith("statesAttacked"))?.[1];
    assert.ok(answer, "the Judge's client answers for a target the attacker does not own");
    await answer({ payload: { uuid: "target", attackerUuid: "attacker" } }, { user: { id: "berta" } });
    await tick();
    assert.deepEqual(seen(), [], "an attacker the sender does not own wakes nobody");
    await answer({ payload: { uuid: "target", attackerUuid: "attacker" } }, { user: { id: "anna" } });
    await tick();
    assert.equal(/** @type {string[]} */ (seen())[0], "lift slumbering");
    world.fromUuidSync = held.find;
    Object.assign(game, { users: held.users });
    ok("a player's attack wakes a sleeper that is not theirs, and only for an attacker who is");
  }

  // What is not damage, or not this client's, does nothing.
  {
    const actor = bearer("idle", [["d", ["damage"]]]);
    await hurt(actor, 10);
    await hurt(actor, 12);
    await hurt(actor, 3, { user: "another" });
    assert.deepEqual(seen(), [], "hit points held or raised, and another client's update, end nothing");
    assert.equal(actor.effects.length, 1);
    const bare = bearer("bare", [["n", undefined], ["a", ["attack"]]]);
    await hurt(bare, 1);
    assert.deepEqual(seen(), [], "an actor with no record or state damage costs is not marked");
    ok("a rise, an unchanged figure, another client's update and an actor with nothing to lose end nothing");
  }

  // Slumbering goes to damage and to a move; with a record, the record goes first and each once.
  {
    const sleeper = bearer("sleeper", [], { statuses: ["slumbering"] });
    await hurt(sleeper, 2);
    assert.deepEqual(seen().filter((l) => l.startsWith("lift")), ["lift slumbering"], "damage wakes a slumberer");
    const also = bearer("also", [["rec", ["damage"]]], { statuses: ["slumbering"] });
    await hurt(also, 2);
    assert.deepEqual(seen().filter((l) => !l.startsWith("told")), ["delete rec", "lift slumbering"], "the record, then the state, each once");
    ok("damage lifts slumbering, and a record that ends on damage goes before the state");
  }

  // A failed save ends the records that name it, whether or not a state goes with them: rolled through the system's
  // method, thrown from a sheet's own card, and as a cast's application reads the loss.
  {
    const saves = { death: { value: 12 } };
    const saver = (name) => {
      const actor = bearer(name, [["s", ["save"]], ["d", ["damage"]]]);
      actor.system.saves = structuredClone(saves);
      return /** @type {{ rollSave: (save: string, total: number) => Promise<unknown> }} */ (/** @type {unknown} */ (actor));
    };
    // The throw waits for its card to rewrite, and no card comes here: the wait is cut short.
    Object.assign(globalThis.Hooks, { off: () => undefined });
    const later = globalThis.setTimeout;
    const throwSave = (/** @type {ReturnType<typeof saver>} */ actor, /** @type {number} */ total) => holding(globalThis, { setTimeout: (run) => later(run, 1) }, async () => {
      await actor.rollSave("death", total);
      await tick();
    });
    const passing = saver("passing");
    await throwSave(passing, 15);
    assert.deepEqual(seen(), [], "a save made ends nothing");
    const rolled = saver("rolled");
    await throwSave(rolled, 5);
    assert.deepEqual(seen().filter((l) => !l.startsWith("told")), ["delete s"], "a failed save ends the record that names it, and no other");

    const { pressSave } = await import("../scripts/lib/sheet-throws.mjs");
    const pressed = saver("pressed");
    await holding(globalThis, {
      ChatMessage: { getSpeaker: () => ({}), create: () => Promise.resolve(null) },
      Roll: sevens("5", { total: 5 }),
      game: { ...game, settings: { get: () => "public" } },
    }, () => pressSave(/** @type {never} */ (pressed), "death", {}));
    assert.deepEqual(seen().filter((l) => l.startsWith("delete")), ["delete s"], "so does a save thrown from a sheet");

    const { liveApplyDeps } = await import("../scripts/magic/cast-apply.mjs");
    const { lose } = await liveApplyDeps("m1");
    const caught = saver("caught");
    await lose(/** @type {never} */ (caught));
    assert.deepEqual(seen().filter((l) => l.startsWith("delete")), ["delete s"], "so does a save failed against a cast");
    ok("a failed saving throw ends the records that name one, by every way it is made");
  }

  // The same call, made directly: ids come back and a failed delete ends nothing.
  {
    const actor = bearer("direct", [["d", ["damage"]], ["a", ["attack"]]]);
    assert.deepEqual(await loseRecords(actor, "attack"), ["a"]);
    assert.deepEqual(await loseRecords(actor, "attack"), [], "a second call finds nothing to take");
    assert.deepEqual(await loseRecords(actor, "moved"), [], "a word that is no cause takes nothing");
    assert.deepEqual(await loseRecords(null, "damage"), []);
    seen();
    const failing = bearer("failing", [["d", ["damage"]]]);
    failing.deleteEmbeddedDocuments = async () => { throw new Error("refused"); };
    await holding(console, { error: () => log.push("error") }, async () => {
      assert.deepEqual(await loseRecords(failing, "damage"), [], "a refused delete returns no ids");
    });
    assert.deepEqual(seen(), ["error"], "the failure is logged and no notice says it ended");
    ok("loseRecords answers the ids it deleted and survives a refused delete");
  }
} finally {
  putBack(was);
}

console.log(`${passed} ends-on checks passed.`);
