/**
 * The record-holder walk (`scripts/lib/record-holders.mjs`): which actors hold
 * an effect a clock listener wants, found without building the synthetic actor
 * of an unlinked token that holds none.
 *
 * A token here is a plain object whose `actor` is a getter that counts its
 * reads, standing for core's lazy build: the walk is right when a token with no
 * wanted effect is never read, a hit is read and answered, a delta's tombstone
 * is not a record, and an inherited record is answered only on request. Every
 * flag key and id below is INVENTED.
 */
import assert from "node:assert/strict";
import { actorsHolding } from "../scripts/lib/record-holders.mjs";

let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log("ok   " + name); };

const KEY = "acks-extras";
const wants = (effect) => effect?.flags?.[KEY]?.marker !== undefined;
const marked = (id) => ({ _id: id, id, flags: { [KEY]: { marker: true } } });
const plain = (id) => ({ _id: id, id, flags: {} });
const tomb = (id) => ({ _id: id, _tombstone: true });

/** A world actor holding `effects`. */
const worldActor = (id, effects = []) => ({ id, effects });

/** An unlinked token whose delta holds `effects`; `reads` counts how often its actor was built. */
function token({ id = "T", actorId = "A", effects = [], lazy = true, actorLink = false, nullActor = false } = {}) {
  const t = { id, actorId, actorLink, reads: 0, isLazyDelta: lazy };
  const own = { effects };
  if (lazy) t._source = { delta: own };
  else t.delta = { _source: own };
  const synthetic = { id: `syn-${id}`, effects };
  Object.defineProperty(t, "actor", { get() { t.reads++; return nullActor ? null : synthetic; } });
  t.synthetic = synthetic;
  return t;
}

const sceneOf = (...tokens) => ({ tokens });
const world = (...actors) => new Map(actors.map((a) => [a.id, a]));

/** An iterable of actors with `get`, as `game.actors` is. */
const collection = (...actors) => {
  const map = world(...actors);
  return { get: (id) => map.get(id), [Symbol.iterator]: () => map.values() };
};

await ok("world actors are filtered by the predicate", () => {
  const a = worldActor("A", [marked("e1")]);
  const b = worldActor("B", [plain("e2")]);
  const c = worldActor("C", []);
  assert.deepEqual(actorsHolding(wants, { actors: [a, b, c], scenes: [] }), [a]);
});

await ok("a lazy token with no wanted effect is never materialized", () => {
  const t = token({ effects: [plain("e1")] });
  assert.deepEqual(actorsHolding(wants, { actors: [], scenes: [sceneOf(t)] }), []);
  assert.equal(t.reads, 0, "token.actor was never read");
});

await ok("a lazy token that holds a wanted effect is read once and answered", () => {
  const t = token({ effects: [plain("e1"), marked("e2")] });
  assert.deepEqual(actorsHolding(wants, { actors: [], scenes: [sceneOf(t)] }), [t.synthetic]);
  assert.equal(t.reads, 1, "read only on the hit");
});

await ok("a lazy token's delta is read from the token's source, so the delta property is never touched", () => {
  const t = token({ effects: [marked("e1")] });
  Object.defineProperty(t, "delta", { get() { throw new Error("the lazy delta was built"); } });
  assert.deepEqual(actorsHolding(wants, { actors: [], scenes: [sceneOf(t)] }), [t.synthetic]);
});

await ok("a lazy token with no source delta holds nothing", () => {
  const t = token({});
  t._source = { delta: null };
  assert.deepEqual(actorsHolding(wants, { actors: [], scenes: [sceneOf(t)] }), []);
  assert.equal(t.reads, 0);
});

await ok("a tombstone does not count, even where it carries the wanted flag", () => {
  const t = token({ effects: [tomb("e1"), { ...tomb("e2"), flags: { [KEY]: { marker: true } } }] });
  assert.deepEqual(actorsHolding(wants, { actors: [], scenes: [sceneOf(t)] }), []);
  assert.equal(t.reads, 0);
});

await ok("a non-lazy delta is read from the built delta's source", () => {
  const hit = token({ id: "H", effects: [marked("e1")], lazy: false });
  const miss = token({ id: "M", effects: [plain("e2")], lazy: false });
  assert.deepEqual(actorsHolding(wants, { actors: [], scenes: [sceneOf(hit, miss)] }), [hit.synthetic]);
  assert.equal(miss.reads, 0);
});

await ok("linked tokens are skipped", () => {
  const t = token({ effects: [marked("e1")], actorLink: true });
  assert.deepEqual(actorsHolding(wants, { actors: [], scenes: [sceneOf(t)] }), []);
  assert.equal(t.reads, 0);
});

await ok("a token whose actor reads null is skipped", () => {
  const t = token({ effects: [marked("e1")], nullActor: true });
  assert.deepEqual(actorsHolding(wants, { actors: [], scenes: [sceneOf(t)] }), []);
  assert.equal(t.reads, 1);
});

await ok("without `inherited`, a base actor's effect is not carried to its tokens", () => {
  const base = worldActor("A", [marked("e1")]);
  const t = token({ actorId: "A", effects: [] });
  assert.deepEqual(actorsHolding(wants, { actors: collection(base), scenes: [sceneOf(t)] }), [base]);
  assert.equal(t.reads, 0);
});

await ok("`inherited` answers a token whose base holds a wanted effect", () => {
  const base = worldActor("A", [marked("e1")]);
  const t = token({ actorId: "A", effects: [] });
  assert.deepEqual(actorsHolding(wants, { inherited: true, actors: collection(base), scenes: [sceneOf(t)] }), [base, t.synthetic]);
  assert.equal(t.reads, 1);
});

await ok("`inherited` leaves a token whose delta tombstones the base effect, and one whose delta overrides it", () => {
  const base = worldActor("A", [marked("e1")]);
  const deleted = token({ id: "D", actorId: "A", effects: [tomb("e1")] });
  const overridden = token({ id: "O", actorId: "A", effects: [plain("e1")] });
  const out = actorsHolding(wants, { inherited: true, actors: collection(base), scenes: [sceneOf(deleted, overridden)] });
  assert.deepEqual(out, [base]);
  assert.equal(deleted.reads + overridden.reads, 0);
});

await ok("`inherited` answers a token whose base holds an effect beside a tombstone of another", () => {
  const base = worldActor("A", [marked("e1"), marked("e2")]);
  const t = token({ actorId: "A", effects: [tomb("e1")] });
  assert.deepEqual(actorsHolding(wants, { inherited: true, actors: collection(base), scenes: [sceneOf(t)] }), [base, t.synthetic]);
});

await ok("`inherited` finds a base actor in a plain list, and a missing base holds nothing", () => {
  const base = worldActor("A", [marked("e1")]);
  const orphan = token({ id: "X", actorId: "gone", effects: [] });
  const t = token({ id: "T", actorId: "A", effects: [] });
  assert.deepEqual(actorsHolding(wants, { inherited: true, actors: [base], scenes: [sceneOf(orphan, t)] }), [base, t.synthetic]);
  assert.equal(orphan.reads, 0);
});

await ok("the result is deduped: an actor reached twice is answered once", () => {
  const a = worldActor("A", [marked("e1")]);
  const t = token({ effects: [marked("e2")] });
  const out = actorsHolding(wants, { actors: [a, a], scenes: [sceneOf(t), sceneOf(t)] });
  assert.equal(out.length, 2);
  assert.equal(new Set(out).size, 2);
});

await ok("with no options it reads game.actors and game.scenes", () => {
  const a = worldActor("A", [marked("e1")]);
  const t = token({ effects: [marked("e2")] });
  globalThis.game = { actors: [a], scenes: [sceneOf(t)] };
  try {
    assert.deepEqual(actorsHolding(wants), [a, t.synthetic]);
  } finally {
    delete globalThis.game;
  }
});

console.log(`\n${passed} record-holder checks passed.`);
