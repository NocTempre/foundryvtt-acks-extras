/**
 * What the Skill audit window's spec (tools/e2e/formation/skill-audit.spec.mjs)
 * cannot show from a seat: an id of each party's own (`auditWindowId`), the
 * window's declaration (no drag corner declared, a module class named, no scroll
 * class on the frame), the opening size at the seat's type size, an explicit id
 * winning over the party's, the watch's gates (every hook the window registers
 * and removes on close; a record write that leaves the roster alone, another
 * setting's key, an unrelated actor's item, a member's item of another type and a
 * null parent draw nothing; a summon member watches the world actor it stands
 * for). The figures and names the window and the Skill tab draw, the redraw a
 * member's ability item or a joining member causes, and keyboard focus after a
 * press or a select change are the spec's.
 *
 * Stand-ins for the application base and the hook table; every id is invented.
 */
import assert from "node:assert/strict";

let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log(`ok   ${name}`); };

/* --- stand-ins -------------------------------------------------------------- */
const hooks = new Map();
let hookSerial = 0;
globalThis.Hooks = {
  on(name, fn) { const id = ++hookSerial; (hooks.get(name) ?? hooks.set(name, new Map()).get(name)).set(id, fn); return id; },
  off(name, id) { hooks.get(name)?.delete(id); },
  once() {}, call() {}, callAll() {},
};
const fire = (name, ...args) => { for (const fn of [...(hooks.get(name)?.values() ?? [])]) fn(...args); };
const hooked = () => [...hooks.values()].reduce((n, m) => n + m.size, 0);

const formations = {};
const settings = { formations };
let rootPx = 16;
globalThis.game = {
  user: { id: "gm1", isGM: true, can: () => true },
  i18n: { localize: (k) => k, format: (k) => k, has: () => true },
  settings: { get: (_scope, key) => settings[key] },
  actors: new Map(),
  items: [],
};
globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
globalThis.fromUuidSync = () => null;
globalThis.document = { documentElement: {} };
globalThis.getComputedStyle = () => ({ fontSize: `${rootPx}px` });
globalThis.CONFIG = {};
class Stub {}

/** A minimal ApplicationV2: options from the class's defaults, an id, a render count. */
class AppBase {
  constructor(options = {}) {
    const defaults = this.constructor.DEFAULT_OPTIONS;
    this.options = this._initializeApplicationOptions({ ...defaults, ...options, position: { ...defaults.position, ...options.position } });
    this.id = this.options.id ?? "app";
    this.rendered = true;
    this.renders = 0;
    this.element = null;
  }

  _initializeApplicationOptions(options) { return options; }
  async _onFirstRender() {}
  async _onClose() {}
  _attachFrameListeners() {}
  async _postRender() {}
  async _onRender() {}
  async _prepareContext() { return {}; }
  render() { this.renders += 1; }
}

globalThis.foundry = {
  abstract: { DataModel: class {}, TypeDataModel: class {} },
  data: { regionBehaviors: { RegionBehaviorType: Stub }, fields: {} },
  utils: {
    debounce: (fn) => fn,
    deepClone: (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v))),
    escapeHTML: (s) => String(s),
  },
  applications: { api: { ApplicationV2: AppBase, HandlebarsApplicationMixin: (B) => B, DialogV2: Stub }, handlebars: { renderTemplate: async () => "" } },
};

const { default: SkillAuditApp, auditWindowId } = await import("../scripts/formation/skill-audit.mjs");
const { isModuleWindow } = await import("../scripts/lib/window-resize.mjs");

/* --- fixtures ---------------------------------------------------------------- */
const actor = (id) => { const a = { id, name: id, items: [] }; game.actors.set(id, a); return a; };
const roster = (...ids) => ({ members: ids.map((id) => ({ actorId: id })) });
const ability = (parent, type = "ability") => ({ type, parent });
const setFormation = (id, record) => { formations[id] = record; };

actor("alpha1");
actor("alpha2");
actor("beta1");
actor("stray");
setFormation("fA", roster("alpha1", "alpha2"));
setFormation("fB", roster("beta1"));

/** An app opened as a party's Judge opens it, past its first render. */
async function open(formationId) {
  const app = new SkillAuditApp({ formationId });
  await app._onFirstRender({}, {});
  return app;
}

/* --- the id ------------------------------------------------------------------ */
await ok("each party's audit takes an id of its own, and a bare one has the root id", async () => {
  assert.notEqual(auditWindowId("fA"), auditWindowId("fB"));
  assert.ok(auditWindowId("fA").includes("fA") && !auditWindowId("fA").includes("fB"));
  assert.equal(auditWindowId("fA"), auditWindowId("fA"), "the same party names the same id");
  assert.ok(auditWindowId("fA").startsWith(auditWindowId()));
});

await ok("an audit opened with no party falls back to the bare root id, and an explicit id wins", async () => {
  assert.equal(new SkillAuditApp().id, auditWindowId());
  assert.equal(new SkillAuditApp({ formationId: "fA", id: "custom" }).id, "custom");
});

/* --- the window's declaration ------------------------------------------------- */
await ok("the opening size follows the seat's type size", async () => {
  rootPx = 16;
  const base = new SkillAuditApp({ formationId: "fA" });
  const { width, height } = SkillAuditApp.DEFAULT_OPTIONS.position;
  assert.deepEqual([base.options.position.width, base.options.position.height], [width, height]);
  rootPx = 32;
  const big = new SkillAuditApp({ formationId: "fA" });
  assert.deepEqual([big.options.position.width, big.options.position.height], [width * 2, height * 2]);
  rootPx = 16;
});

await ok("the drag corner is the lib hook's: no resizable declared, a module class named", async () => {
  const opts = SkillAuditApp.DEFAULT_OPTIONS;
  assert.equal("resizable" in opts.window, false);
  assert.equal(isModuleWindow({ options: opts }), true);
  assert.equal(opts.classes.includes("acks-extras-scroll"), false, "the scroller is the body part's root, not the content box");
});

/* --- the watch ---------------------------------------------------------------- */
await ok("opening registers the watch and closing removes every hook", async () => {
  const before = hooked();
  const app = await open("fA");
  assert.equal(hooked() - before, 5);
  await app._onClose({});
  assert.equal(hooked(), before);
});

await ok("a roster change draws the window again; a write that leaves the roster alone does not", async () => {
  const app = await open("fA");
  const setting = { key: "acks-extras.formations" };
  fire("updateSetting", setting);
  assert.equal(app.renders, 0, "an unchanged roster draws nothing");
  setFormation("fA", { members: [{ actorId: "alpha1" }, { actorId: "alpha2" }], clock: { turns: 3 } });
  fire("updateSetting", setting);
  assert.equal(app.renders, 0, "a clock tick draws nothing");
  setFormation("fA", roster("alpha1", "alpha2", "stray"));
  fire("updateSetting", setting);
  assert.equal(app.renders, 1, "a member joined");
  fire("updateSetting", setting);
  assert.equal(app.renders, 1, "the roster is read once per change");
  setFormation("fA", roster("alpha1", "stray"));
  fire("createSetting", setting);
  assert.equal(app.renders, 2, "a member left");
  fire("updateSetting", { key: "acks-extras.somethingElse" });
  setFormation("fA", roster("stray"));
  fire("updateSetting", { key: "acks-extras.somethingElse" });
  assert.equal(app.renders, 2, "another setting's key is not the record");
  setFormation("fA", roster("alpha1", "alpha2"));
  await app._onClose({});
});

await ok("an unrelated actor's item, or a member's item of another type, draws nothing", async () => {
  const app = await open("fA");
  fire("createItem", ability(game.actors.get("stray")));
  fire("updateItem", ability(game.actors.get("beta1")));
  fire("deleteItem", ability(game.actors.get("alpha1"), "weapon"));
  fire("createItem", { type: "ability", parent: null });
  fire("createItem", undefined);
  assert.equal(app.renders, 0);
  await app._onClose({});
});

await ok("a roster with a summon member watches the world actor it stands for", async () => {
  actor("wolf");
  setFormation("fC", { members: [{ actorId: "minted1", baseActorId: "wolf" }, { blank: true }] });
  const app = await open("fC");
  fire("createItem", ability(game.actors.get("wolf")));
  assert.equal(app.renders, 1);
  await app._onClose({});
});

console.log(`\n${passed} checks passed`);
