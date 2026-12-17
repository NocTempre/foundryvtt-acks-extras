/**
 * The influence dialog follows the user's current target.
 *
 * What is pinned. An open dialog listens for the seat's own `targetToken`
 * changes and, when the first targeted token's actor is another actor, takes
 * it: the modifier hook fires again for that pairing and its rows replace the
 * previous target's, the caller's own rows stay, and the target kind is
 * re-detected. A target cleared to none, a self-target and another user's
 * change leave the dialog as it is. Reset defaults fires the hook for the
 * target it re-reads. The listener is gone once the window closes.
 *
 * Runs the real `InfluenceApp` and `collectModifiers` against a small
 * application mock, so what is proven is the dialog's wiring (the hook, the
 * close, the rows it hands the page), never Foundry's own rendering. Every name
 * and figure here is this file's own invention.
 *
 * Run: node tools/test-influence-retarget.mjs
 */
import assert from "node:assert/strict";

/* -------------------------------------------- */
/*  Foundry mock                                */
/* -------------------------------------------- */

const hooks = new Map();
let hookId = 0;
const fire = (name, ...args) => {
  for (const h of [...hooks.values()].filter((entry) => entry.name === name)) h.fn(...args);
};
const modifierPayloads = [];
let serial = 0;
let targets = [];

const setProperty = (obj, path, value) => {
  const parts = path.split(".");
  let node = obj;
  for (const key of parts.slice(0, -1)) node = node[key] ??= {};
  node[parts.at(-1)] = value;
  return true;
};

class MockApplication {
  constructor(options = {}) {
    this.options = { ...this.constructor.DEFAULT_OPTIONS, ...options };
    this.rendered = 0;
    this.closed = false;
  }

  async render() {
    this.parts = {};
    const options = { parts: ["app"] };
    if (!this.rendered) await this._onFirstRender({}, options);
    this.rendered++;
    this.last = await this._prepareContext({});
    await this._onRender({}, options);
    return this;
  }

  async close() {
    if (this.closed) return;
    this.closed = true;
    await this._onClose({});
  }

  _prepareContext() { return Promise.resolve({}); }
  _onRender() { return Promise.resolve(); }
  _onClose() { return Promise.resolve(); }
}

globalThis.acksExtras ??= {};
globalThis.Hooks = {
  on: (name, fn) => (hooks.set(++hookId, { name, fn }), hookId),
  off: (name, id) => void hooks.delete(id),
  once() { return 0; },
  // What a listener of the modifier hook does is the test's own: it is the one
  // registered through `on`, called with the same payload object.
  callAll: (name, payload) => {
    if (name === "acksExtras.influenceModifiers") modifierPayloads.push({ ...payload, modifiers: payload.modifiers });
    fire(name, payload);
  },
};
const noNote = () => undefined;
globalThis.ui = { notifications: { warn: noNote, info: noNote, error: noNote } };
globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 }, CHAT_MESSAGE_STYLES: { OTHER: 0 } };
globalThis.foundry = {
  utils: {
    setProperty,
    randomID: () => `r${++serial}`,
    deepClone: (v) => structuredClone(v),
    expandObject: (o) => {
      const out = {};
      for (const [key, value] of Object.entries(o)) setProperty(out, key, value);
      return out;
    },
    mergeObject: (a, b) => ({ ...a, ...b }),
  },
  data: { regionBehaviors: { RegionBehaviorType: class {} }, fields: new Proxy({}, { get: () => class {} }) },
  applications: {
    api: { ApplicationV2: MockApplication, HandlebarsApplicationMixin: (Base) => Base },
    ux: { DragDrop: { implementation: class { bind() { return this; } } } },
    handlebars: { renderTemplate: () => Promise.resolve("") },
  },
};
const me = { isGM: true, id: "gm", get targets() { return targets; } };
globalThis.game = {
  items: new Map(),
  actors: new Map(),
  scenes: [],
  packs: [],
  user: me,
  users: { get: () => null, filter: () => [], find: () => null, activeGM: null },
  i18n: { localize: (k) => k, format: (k) => k },
  settings: { get: () => true },
};
globalThis.acksExtras.lib = { resolveLevelValue: () => 0 };

const makeActor = (id) => {
  const actor = { id, name: id, type: "character", documentName: "Actor", uuid: `Actor.${id}`, isToken: false, system: {}, flags: {}, items: new Map(), testUserPermission: () => true };
  actor.items.contents = [];
  actor.items.filter = () => [];
  actor.items.find = () => undefined;
  actor.getFlag = () => undefined;
  return actor;
};
const token = (actor) => ({ actor });

const { default: InfluenceApp } = await import("../scripts/influence/influence-app.mjs");
const { collectModifiers } = await import("../scripts/influence/modifier-hook.mjs");

// A listener the way a consumer's is: the rows are the target's standing, named
// for the target so a row can be told from another target's.
const standing = (name) => ({ label: `standing of ${name}`, value: 1 });
Hooks.on("acksExtras.influenceModifiers", ({ targetActor, modifiers }) => {
  if (targetActor) modifiers.push(standing(targetActor.name));
});

const labelsOf = (app) => app.last.externalModifiers.map((m) => m.label);

let passed = 0;
const test = async (name, fn) => {
  serial = 0;
  targets = [];
  modifierPayloads.length = 0;
  for (const [id, h] of [...hooks]) if (h.name === "targetToken") hooks.delete(id);
  await fn();
  passed++;
  console.log(`  ok - ${name}`);
};

/** What `openInfluenceApp` does, built from the same `collectModifiers`. */
const open = async (actor, { target = null, caller = [], mode = null, named = false } = {}) => {
  const targetActor = target;
  const modifiers = collectModifiers({ actor, targetActor, mode, callerModifiers: caller });
  const app = new InfluenceApp({ actor, targetActor, mode: mode ?? undefined, modifiers, callerModifiers: caller, followTarget: !named });
  await app.render(true);
  return app;
};

/* -------------------------------------------- */
/*  The shared firing                           */
/* -------------------------------------------- */

console.log("influence: one function fires the modifier hook");

await test("collectModifiers gives the caller's rows first, then the listeners', and never writes through", () => {
  const caller = [{ label: "the caller's", value: 2 }];
  const a = makeActor("a");
  const rows = collectModifiers({ actor: null, targetActor: a, callerModifiers: caller });
  assert.deepEqual(rows.map((r) => r.label), ["the caller's", "standing of a"]);
  assert.equal(caller.length, 1, "the caller's array is untouched");
  const b = makeActor("b");
  assert.deepEqual(collectModifiers({ actor: null, targetActor: b, callerModifiers: caller }).map((r) => r.label), ["the caller's", "standing of b"], "a second call starts from the caller's rows alone");
});

/* -------------------------------------------- */
/*  Following the target                        */
/* -------------------------------------------- */

console.log("influence: the open dialog follows the user's current target");

await test("targeting another token switches the target, replaces the hook rows and keeps the caller's", async () => {
  const roller = makeActor("roller");
  const [a, b] = [makeActor("a"), makeActor("b")];
  const app = await open(roller, { target: a, caller: [{ label: "the caller's", value: 2 }] });
  assert.deepEqual(labelsOf(app), ["the caller's", "standing of a"]);
  assert.equal(app.last.parties.target.name, "a");
  const fired = modifierPayloads.length;
  targets = [token(b)];
  fire("targetToken", me, {}, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(modifierPayloads.length, fired + 1, "the hook fires once for the new target");
  assert.equal(modifierPayloads.at(-1).targetActor, b, "and is handed the new target");
  assert.equal(app.rendered, 2, "the dialog redraws");
  assert.equal(app.last.parties.target.name, "b", "the page's target is the new one");
  assert.deepEqual(labelsOf(app), ["the caller's", "standing of b"], "the old target's row is gone, the caller's stays");
});

await test("a dialog opened with no target takes the first one the user sets", async () => {
  const roller = makeActor("roller");
  const a = makeActor("a");
  const app = await open(roller);
  assert.equal(app.last.hasTarget, false);
  targets = [token(a)];
  fire("targetToken", me, {}, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.last.hasTarget, true);
  assert.deepEqual(labelsOf(app), ["standing of a"]);
});

await test("a target cleared to none, a self-target and the same target leave the dialog as it is", async () => {
  const roller = makeActor("roller");
  const a = makeActor("a");
  targets = [token(a)];
  const app = await open(roller, { target: a });
  const fired = modifierPayloads.length;
  for (const next of [[], [token(roller)], [token(a)]]) {
    targets = next;
    fire("targetToken", me, {}, false);
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(app.rendered, 1, "nothing redrew");
  assert.equal(modifierPayloads.length, fired, "the hook did not fire");
  assert.equal(app.last.parties.target.name, "a");
  assert.deepEqual(labelsOf(app), ["standing of a"]);
});

await test("another user's target change is not this dialog's", async () => {
  const roller = makeActor("roller");
  const [a, b] = [makeActor("a"), makeActor("b")];
  const app = await open(roller, { target: a });
  targets = [token(b)];
  fire("targetToken", { id: "other" }, {}, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.rendered, 1);
  assert.equal(app.last.parties.target.name, "a");
});

await test("a switch re-detects the target's kind and drops a manual override", async () => {
  const roller = makeActor("roller");
  const [a, b] = [makeActor("a"), makeActor("b")];
  const app = await open(roller, { target: a });
  const { form } = InfluenceApp.DEFAULT_OPTIONS;
  await form.handler.call(app, null, null, { object: { targetKind: "pirate" } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.last.targetKindOverridden, true, "the Judge typed a kind");
  targets = [token(b)];
  fire("targetToken", me, {}, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.last.targetKindOverridden, false, "a new target invalidates it");
});

await test("the listener is registered while the window is open and gone when it closes", async () => {
  const roller = makeActor("roller");
  const [a, b] = [makeActor("a"), makeActor("b")];
  const app = await open(roller, { target: a });
  assert.deepEqual([...hooks.values()].filter((h) => h.name === "targetToken").length, 1);
  await app.close();
  assert.equal([...hooks.values()].filter((h) => h.name === "targetToken").length, 0, "unhooked");
  const fired = modifierPayloads.length;
  targets = [token(b)];
  fire("targetToken", me, {}, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.rendered, 1, "a closed window draws no more");
  assert.equal(modifierPayloads.length, fired, "and fires nothing");
});

/* -------------------------------------------- */
/*  Reset defaults                              */
/* -------------------------------------------- */

console.log("influence: Reset defaults pairs the target it reads with that target's rows");

await test("Reset fires the hook for the re-read target and replaces the previous target's rows", async () => {
  const roller = makeActor("roller");
  const [a, b] = [makeActor("a"), makeActor("b")];
  const app = await open(roller, { target: a, caller: [{ label: "the caller's", value: 2 }] });
  targets = [token(b)];
  // Reset is pressed with no `targetToken` event heard (a seat that missed it).
  const fired = modifierPayloads.length;
  InfluenceApp.DEFAULT_OPTIONS.actions.resetDefaults.call(app);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(modifierPayloads.length, fired + 1);
  assert.equal(modifierPayloads.at(-1).targetActor, b);
  assert.deepEqual(labelsOf(app), ["the caller's", "standing of b"]);
  assert.equal(app.last.parties.target.name, "b");
});

await test("Reset with no target keeps the target and its rows, and fires the hook for it", async () => {
  const roller = makeActor("roller");
  const a = makeActor("a");
  const app = await open(roller, { target: a });
  targets = [];
  InfluenceApp.DEFAULT_OPTIONS.actions.resetDefaults.call(app);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(modifierPayloads.at(-1).targetActor, a);
  assert.deepEqual(labelsOf(app), ["standing of a"]);
});

await test("a dialog built without callerModifiers keeps its modifiers as the caller's", async () => {
  const roller = makeActor("roller");
  const [a, b] = [makeActor("a"), makeActor("b")];
  const app = new InfluenceApp({ actor: roller, targetActor: a, modifiers: [{ label: "handed in", value: 3 }], followTarget: true });
  await app.render(true);
  targets = [token(b)];
  fire("targetToken", me, {}, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(labelsOf(app), ["handed in", "standing of b"]);
});

await test("a dialog a caller opened for a named target stays on it while the user targets others", async () => {
  const roller = makeActor("roller");
  const [a, b] = [makeActor("a"), makeActor("b")];
  const app = await open(roller, { target: a, named: true });
  const fired = modifierPayloads.length;
  targets = [token(b)];
  fire("targetToken", me, {}, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(modifierPayloads.length, fired, "the hook does not fire");
  assert.equal(app.last.parties.target.name, "a", "the named target stays");
  assert.deepEqual(labelsOf(app), ["standing of a"]);
});

await test("a dialog built with a target and no followTarget treats the target as named", async () => {
  const roller = makeActor("roller");
  const [a, b] = [makeActor("a"), makeActor("b")];
  const app = new InfluenceApp({ actor: roller, targetActor: a, modifiers: [] });
  await app.render(true);
  targets = [token(b)];
  fire("targetToken", me, {}, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(app.last.parties.target.name, "a");
});

console.log(`\ntest-influence-retarget: ${passed} passed`);
