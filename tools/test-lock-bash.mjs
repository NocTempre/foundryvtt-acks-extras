/**
 * Who may pass a locked container (`equipment/containers.mjs` `lockBypass`,
 * `holdsKey`, `sameKey`, and `equipment/locks.mjs` `passLock`), offline: a key
 * is told by the item's own uuid, its compendium source or its name, a Player
 * without one is blocked and a Judge goes ahead warned. Actors, containers and
 * keys are invented.
 *
 * Usage: node tools/test-lock-bash.mjs
 */
import assert from "node:assert/strict";

let passed = 0;
const ok = async (name, fn) => {
  await fn();
  passed++;
  console.log(`ok   ${name}`);
};

class Stub {}
globalThis.game = {
  user: { id: "u1", isGM: true },
  i18n: { localize: (k) => k, format: (k) => k, has: () => false },
  settings: { get: () => ({}) },
};
globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
globalThis.Hooks = { on() {}, once() {}, off() {}, call() {}, callAll() {} };
globalThis.foundry = {
  abstract: { DataModel: class {}, TypeDataModel: class {} },
  data: { regionBehaviors: { RegionBehaviorType: Stub }, fields: {} },
  utils: { escapeHTML: (s) => String(s), deepClone: (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v))) },
  applications: { api: { ApplicationV2: Stub, HandlebarsApplicationMixin: (B) => B, DialogV2: Stub }, handlebars: { renderTemplate: async () => "" } },
};

const containers = await import("../scripts/equipment/containers.mjs");
const locksMod = await import("../scripts/equipment/locks.mjs");

/** A locked container whose record lists `keys`, answering `getFlag` the way a document does. */
const lockedBox = (keys = [{ uuid: "Item.key1", name: "Brass Key" }]) => {
  const record = { locked: true, keys };
  return { id: "box1", name: "Strongbox", getFlag: (scope, key) => (scope === "acks-extras" && key === "container" ? record : undefined) };
};
/** A character carrying `items`; an item is `{id, name, uuid?, source?}`. */
const carrier = (items = []) => ({
  id: "ch1",
  name: "Tester",
  items: items.map((i) => ({ uuid: `Actor.ch1.Item.${i.id}`, ...i, _stats: { compendiumSource: i.source ?? null }, flags: {} })),
});
const asSeat = (isGM) => {
  globalThis.game.user = { id: "u1", isGM };
};
/** What `ui.notifications.warn` was handed, with the data each message was formatted with. */
const warned = [];
globalThis.ui.notifications.warn = (m) => warned.push(m);
globalThis.game.i18n.format = (k, d = {}) => `${k}|${JSON.stringify(d)}`;

await ok("a held key is told by the item's own uuid, the uuid it was made from, or its name", async () => {
  const box = lockedBox();
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: "Other", uuid: "Item.key1" }]), box), true, "the listed document itself");
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: "Other", source: "Item.key1" }]), box), true, "a copy made from a compendium key");
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: " brass KEY " }]), box), true, "a world copy keeps only its name");
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: "Iron Key" }]), box), false, "another key is not this one");
  assert.equal(containers.holdsKey(carrier([{ id: "box1", name: "Brass Key" }]), box), false, "the container is never its own key");
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: "Brass Key" }]), lockedBox([])), false, "a lock listing no key has none to hold");
});

await ok("a key listed from a compendium is told by its link, never by a shared name", async () => {
  const COMP = "Compendium.world.keys.Item.k1";
  const box = lockedBox([{ uuid: COMP, name: "Brass Key", source: COMP }]);
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: "Brass Key" }]), box), false, "an unrelated item sharing only the name");
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: "Renamed", source: COMP }]), box), true, "a copy whose compendiumSource is the key");
  const oldBox = lockedBox([{ uuid: COMP, name: "Brass Key" }]);
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: "Brass Key" }]), oldBox), false, "a key listed with no source is a compendium key by its uuid");
  const world = lockedBox([{ uuid: "Item.abc", name: "Brass Key", source: null }]);
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: "brass key" }]), world), true, "a world key is still held by a same-named unlinked copy");
  const viaWorldSource = lockedBox([{ uuid: "Item.abc", name: "Brass Key", source: COMP }]);
  assert.equal(containers.holdsKey(carrier([{ id: "k", name: "Brass Key" }]), viaWorldSource), false, "a key whose own origin is a compendium is not told by name");
});

await ok("one key dropped from its compendium and from an inventory is the same key", async () => {
  const COMP = "Compendium.world.keys.Item.k1";
  const entry = { uuid: COMP, name: "Brass Key", source: COMP };
  const imported = { uuid: "Actor.ch1.Item.x", name: "Brass Key", _stats: { compendiumSource: COMP }, flags: {} };
  assert.equal(containers.sameKey(entry, imported), true, "an imported copy carries the compendium uuid");
  assert.equal(containers.sameKey(entry, { uuid: COMP, name: "Brass Key", _stats: {}, flags: {} }), true, "the compendium document again");
  assert.equal(containers.sameKey(entry, { uuid: "Actor.ch1.Item.y", name: "Brass Key", _stats: {}, flags: {} }), false, "a same-named item with no link is another item");
  const fromActor = { uuid: "Actor.ch1.Item.x", name: "Brass Key", source: COMP };
  const twin = { uuid: "Actor.ch2.Item.z", name: "Brass Key", _stats: { duplicateSource: "Actor.ch1.Item.x" }, flags: {} };
  assert.equal(containers.sameKey(fromActor, twin), true, "a duplicate of a listed copy");
  const viaFlag = { uuid: "Actor.ch3.Item.q", name: "Brass Key", _stats: {}, flags: { core: { sourceId: COMP } } };
  assert.equal(containers.sameKey(entry, viaFlag), true, "a copy linked by core's sourceId flag");
});

await ok("an owner holding the key unlocks; with none a Player is blocked and a Judge goes ahead warned", async () => {
  const keyHolder = carrier([{ id: "k", name: "Brass Key" }]);
  const bare = carrier();
  const box = lockedBox();
  asSeat(false);
  assert.deepEqual(containers.lockBypass(keyHolder, box), { allowed: true, warn: false }, "a Player with the key");
  assert.deepEqual(containers.lockBypass(bare, box), { allowed: false, warn: false }, "a Player without it is blocked");
  assert.deepEqual(containers.lockBypass(bare, { ...box, getFlag: () => ({}) }), { allowed: true, warn: false }, "a container that is not locked needs no key");
  asSeat(true);
  assert.deepEqual(containers.lockBypass(bare, box), { allowed: true, warn: true }, "a Judge without it goes ahead, with a warning");
  assert.deepEqual(containers.lockBypass(keyHolder, box), { allowed: true, warn: false }, "a Judge with it has nothing to be warned of");
});

await ok("passLock says what was refused: the Player's block, the Judge's warning, and nothing for a key or an open lock", async () => {
  const box = lockedBox();
  warned.length = 0;
  asSeat(false);
  assert.equal(await locksMod.passLock(carrier(), box, "unlock"), false, "a Player with no key is blocked");
  assert.equal(warned.length, 1, "and told so");
  assert.ok(warned[0].includes("bypassBlocked") && warned[0].includes('"name":"Strongbox"'), "naming the container");
  assert.ok(warned[0].includes("bypassAction.unlock"), "and the action refused");
  warned.length = 0;
  asSeat(true);
  assert.equal(await locksMod.passLock(carrier(), box, "empty"), true, "a Judge goes ahead");
  assert.equal(warned.length, 1, "with one warning");
  assert.ok(warned[0].includes("bypassWarn") && warned[0].includes("bypassAction.empty"), "that names what a Player would have been refused");
  warned.length = 0;
  asSeat(false);
  assert.equal(await locksMod.passLock(carrier([{ id: "k", name: "Brass Key" }]), box, "unlock"), true, "a Player holding the key passes");
  assert.equal(await locksMod.passLock(carrier(), { ...box, getFlag: () => ({}) }, "unlock"), true, "an open container passes");
  assert.equal(warned.length, 0, "neither says anything");
});

console.log(`\ntest-lock-bash: ${passed} passed`);
