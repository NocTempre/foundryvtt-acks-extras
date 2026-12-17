/**
 * The Trapbreaking dialog (scripts/formation/trapbreak-app.mjs): what its
 * context says before anything is rolled, for the cases a real seat cannot
 * reach. Foundry's globals are stand-ins, and every figure is invented. The
 * window itself (its ids, its hand-over between characters, its redraws, the
 * press, the refusals, Re-arm, the needs figure and its hovers, and the seats'
 * views of the target list) is walked by `tools/e2e/formation/trapbreak.spec.mjs`.
 *
 * What stays here: a character whose throw is not read (a real character always
 * has the sheet's stored target); a failed hasty try recorded on the trap and
 * a hasty column, which need a held skill; the needs figure with nothing
 * imported, and a skilled thrower's target, automatic-success face and parts
 * with the page each cites; the reach shown blank with the page alone until
 * imported; a trap thing listed by its place's name and a wall by its kind.
 *
 * Run: node tools/test-trapbreak-app.mjs
 */
import assert from "node:assert/strict";
import { mockRegion, rect, standOnRegions } from "./region-fixture.mjs";

let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log(`ok   ${name}`); };

/* --- stand-ins -------------------------------------------------------------- */
class Stub {
  constructor(options = {}) { this.options = options; }
}
globalThis.foundry = {
  abstract: { DataModel: class {}, TypeDataModel: class { static defineSchema() { return {}; } } },
  data: {
    regionBehaviors: { RegionBehaviorType: class { static defineSchema() { return {}; } } },
    fields: new Proxy({}, { get: () => class { constructor(options = {}) { this.options = options; } } }),
    operators: { ForcedReplacement: { create: (value) => value }, ForcedDeletion: class {} },
  },
  utils: {
    deepClone: (v) => JSON.parse(JSON.stringify(v)),
    randomID: () => "id",
    escapeHTML: (s) => String(s),
    debounce: (fn) => fn,
    expandObject: (o) => o,
  },
  applications: {
    api: { ApplicationV2: Stub, HandlebarsApplicationMixin: (B) => B, DialogV2: { wait: async () => false } },
    sheets: { ItemSheetV2: class {} },
    handlebars: {},
  },
};
const judge = { id: "judge", isGM: true, active: true, hasPermission: () => true };
const player = { id: "player", name: "Pat", isGM: false, active: true, query: async () => false };
globalThis.game = {
  i18n: { localize: (key) => key, format: (key, data = {}) => (Object.keys(data).length ? `${key} ${JSON.stringify(data)}` : key), has: () => true },
  user: judge,
  users: Object.assign([judge], { get: (id) => ({ judge, player })[id], activeGM: judge }),
  scenes: new Map(),
  settings: { get: (module, key) => (key === "exploding20s" ? false : { F: formation }) },
};
globalThis.ui = { notifications: { warn() {}, info() {} } };
globalThis.CONFIG = { RegionBehavior: { dataModels: {}, typeIcons: {} } };
globalThis.Hooks = { on: () => 1, once() {}, off() {}, call() {}, callAll() {} };
globalThis.Roll = class {
  constructor(formula) { this.formula = formula; }
  async evaluate() { this.total = 20; this.dice = [{ results: [{ result: 15 }] }]; return this; }
  async render() { return ""; }
};
globalThis.ChatMessage = { create: async () => ({}) };
globalThis.fromUuid = async (uuid) => (uuid === "Item.trap" ? { type: "acks-extras.trap", name: "Probe trap", system: { crude: false } } : null);

const T = await import("../scripts/lib/tables.mjs");
const { THROWS_DOC, THROW_TABLE } = await import("../scripts/lib/throws.mjs");
const { default: TrapbreakApp } = await import("../scripts/formation/trapbreak-app.mjs");

/* --- fixtures --------------------------------------------------------------- */
const thingOf = (over = {}) => ({ id: "thing-1", kind: "trap", ref: "Item.trap", hidden: false, params: {}, state: {}, ...over });
function makePlace() {
  const flags = { things: [thingOf()] };
  return {
    uuid: "Actor.P1",
    name: "Guard room",
    getFlag: (scope, key) => (scope === "acks-extras" ? flags[key] : undefined),
    async update(data) {
      for (const [path, value] of Object.entries(data)) flags[/^flags\.acks-extras\.(.+)$/.exec(path)[1]] = value;
    },
  };
}
const region = mockRegion({ id: "a", rings: [rect(0, 0, 100, 100)] });
const place = makePlace();
const scene = { id: "S1", grid: { size: 100, distance: 5, units: "ft" }, regions: [region], walls: [], tokens: { get: (id) => (id === "T1" ? scene.token : undefined) } };
scene.token = standOnRegions({ id: "T1", parent: scene, x: 0, y: 0, width: 1, height: 1 });
game.scenes.set("S1", scene);
globalThis.acksExtras = { location: { scenes: { locationOfRegion: (r) => (r === region ? place : null) } } };
const formation = { id: "F", name: "The Delvers", sceneId: "S1", tokenId: "T1", members: [] };

const base = { type: "character", statuses: new Set(), appliedEffects: [], getFlag: () => undefined };
const sheet = (adventuring) => ({ details: { level: 3 }, adventuring, hp: { value: 8 }, saves: {} });
const tools = [{ name: "Thieves' Tools" }];
const alder = { ...base, id: "Alder", name: "Alder", items: tools, system: sheet({ trapbreaking: 17 }) };
const bare = { ...base, id: "Bare", name: "Bare", items: [], system: sheet({ trapbreaking: 17 }) };
const nothing = { ...base, id: "Nothing", name: "Nothing", items: tools, system: sheet({}) };
/** A thief: a skill that answers both columns, and a second ability that adds to it and cites its page. */
const skill = { id: "s1", type: "ability", name: "Probe Traps", system: {}, flags: { "acks-extras": { extras: { provides: ["kw:trapbreaking"], effects: [], rolls: [
  { key: "methodical", label: "methodical", formula: "1d20", rollType: "above", target: { kind: "flat", flat: 15 } },
  { key: "hasty", label: "hasty", formula: "1d20", rollType: "above", target: { kind: "flat", flat: 15 } },
] } } } };
const lockwork = { id: "m1", type: "ability", name: "Lockwork", system: {}, flags: { "acks-extras": { extras: { effects: [{ type: "modifier", target: "proficiencyThrow", value: { flat: 2 }, forWhat: "Probe Traps" }] }, cookbook: { cite: "ZZ p. 31" } } } };
for (const item of [skill, lockwork]) item.getFlag = (scope, key) => item.flags[scope]?.[key];
const thief = { ...base, id: "Thief", name: "Thief", system: sheet({}), items: Object.assign([...tools, skill, lockwork], { get: (id) => ({ s1: skill, m1: lockwork })[id] }) };
skill.actor = thief;
lockwork.actor = thief;
const actors = [alder, bare, nothing, thief];
for (const a of actors) Object.defineProperty(a, "isOwner", { get: () => Boolean(game.user?.isGM) || game.user?.id === "player" });
game.actors = new Map(actors.map((a) => [a.id, a]));
formation.members = actors.map((a) => ({ actorId: a.id, roles: [] }));

const setThing = (over) => place.update({ "flags.acks-extras.things": [thingOf(over)] });
const reset = () => {
  setThing();
  game.user = judge;
  T.unregisterTable(THROWS_DOC);
  T.unregisterTable("formation");
};
const ctxOf = async (actorId, choice = {}) => {
  const app = new TrapbreakApp({ formationId: "F", actorId, choice });
  return { app, ctx: await app._prepareRulesPart("body", {}) };
};

/* --- the seats -------------------------------------------------------------- */
await ok("a failed hasty try is stated as the character's own state, at the level it failed", async () => {
  reset();
  setThing({ state: { repeatLock: { Thief: 4 } } });
  let { ctx } = await ctxOf("Thief", { mode: "hasty" });
  assert.equal(ctx.canAttempt, true, "a Judge goes on");
  assert.match(ctx.warnings[0].text, /stateFailedHasty.*"level":4/);
  assert.equal(ctx.note, null, "the warning already says it");
  game.user = player;
  ({ ctx } = await ctxOf("Thief", { mode: "hasty" }));
  assert.equal(ctx.canAttempt, false);
  assert.match(ctx.refusal.text, /stateFailedHasty.*"level":4/);
  assert.equal(ctx.refusal.tip, "ACKS-FORMATION.traps.pageTrapbreak");
});

/* --- the figures ------------------------------------------------------------ */
const importThrows = (cells) => T.registerTable({ id: THROWS_DOC, source: { pages: "ZZ p. 4" }, tables: { [THROW_TABLE]: cells } }, { priority: T.PRIORITY.WORLD });

await ok("with nothing imported the target alone decides what the die must show, and a skilled thrower's target is lowered by the part", async () => {
  reset();
  let { ctx } = await ctxOf("Alder", { extra: 30 });
  assert.equal(ctx.needs, 1, "no floor imported: nothing below the die's own lowest face");
  assert.ok(!ctx.needsTip.includes("tipFloor"), ctx.needsTip);
  ({ ctx } = await ctxOf("Thief"));
  assert.equal(ctx.needs, 13, "a skilled thrower's own target, lowered by the part");
});

await ok("a skilled thrower's automatic-success face lowers what the die must show, and the tooltip says so", async () => {
  reset();
  importThrows({ autoFailMax: 3, autoSucceedMin: 12 });
  const { ctx } = await ctxOf("Thief");
  assert.equal(ctx.needs, 12);
  assert.match(ctx.needsTip, /tipSucceeds.*"face":12/);
});

await ok("needs is blank with the page alone where the character's throw is not read, and nothing more is said", async () => {
  reset();
  const { ctx } = await ctxOf("Nothing");
  assert.equal(ctx.canAttempt, false);
  assert.equal(ctx.refusal, null);
  assert.equal(ctx.hasThrow, false);
  assert.equal(ctx.needs, null);
  assert.equal(ctx.needsTip, "ACKS-FORMATION.traps.pageThrow");
  assert.equal(ctx.parts.length, 0);
});

await ok("needs and each part hover where the figure came from: the throw's page, and the page each part cites", async () => {
  reset();
  const { ctx } = await ctxOf("Thief");
  assert.equal(ctx.hasThrow, true);
  assert.equal(ctx.parts.length, 1, JSON.stringify(ctx.parts));
  assert.match(ctx.parts[0].tip, /Lockwork.*\(ZZ p\. 31\)/, "the part keeps its page");
  assert.match(ctx.needsTip, /tipNeeds.*pageThrow/);
  assert.match(ctx.needsTip, /Lockwork \+2 \(ZZ p\. 31\)/);
  assert.match(ctx.throwLine.tip, /tipNeeds/);
});

await ok("the reach is blank with the page alone until imported", async () => {
  reset();
  const { ctx } = await ctxOf("Alder");
  assert.equal(ctx.reachText, "—");
  assert.equal(ctx.reachTip, "ACKS-FORMATION.traps.pageTrapbreak");
  assert.equal(ctx.targets[0].distance, "ACKS-FORMATION.traps.breakTouching");
});

await ok("a trap thing lists by its place's name, a wall by its kind", async () => {
  reset();
  scene.walls = [{ uuid: "Scene.S1.Wall.w1", id: "w1", parent: scene, c: [50, 50, 50, 60], flags: { "acks-extras": { trap: { trapUuid: "Item.trap", state: "armed", known: false } } } }];
  try {
    const { ctx } = await ctxOf("Alder");
    assert.equal(ctx.targets.length, 2);
    const wall = ctx.targets.find((t) => t.label.includes("targetWall"));
    assert.ok(wall, JSON.stringify(ctx.targets));
    assert.match(ctx.targets.find((t) => !t.label.includes("targetWall")).label, /targetThing.*Guard room/);
  } finally {
    scene.walls = [];
  }
});

console.log(`\n${passed} passed`);
