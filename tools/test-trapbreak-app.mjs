/**
 * The Trapbreaking dialog (scripts/formation/trapbreak-app.mjs): what its
 * context says before anything is rolled. Foundry's globals are stand-ins, and
 * every figure is invented. The window itself (its ids, its hand-over between
 * characters, its redraws, the press and the seats' views of it) is walked by
 * `tools/e2e/formation/trapbreak.spec.mjs`.
 *
 * What this pins: a hard refusal disables Work on it for the Judge too; the
 * needs figure reads the die's floor from lib/throws (absent with nothing
 * imported) and is blank, its tooltip the page alone, where the character's
 * throw is not read; each part keeps the page it cites; the reach shows blank
 * with the page alone until it is imported; a trap thing lists by its place's
 * name; the character's own state at the trap is stated; Re-arm is offered to a
 * player and enabled for either seat only on a disarmed trap.
 *
 * Run: node tools/test-trapbreak-app.mjs
 */
import assert from "node:assert/strict";
import { mockRegion, rect, standOnRegions } from "./region-fixture.mjs";

let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log("ok   " + name); };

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
const judge = { id: "judge", isGM: true, active: true };
const player = { id: "player", name: "Pat", isGM: false, active: true };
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
globalThis.socketlib = { registerModule: () => ({ register() {}, executeAsGM: async () => undefined, executeAsUser: async () => false }) };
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
for (const a of actors) Object.defineProperty(a, "isOwner", { get: () => !!game.user?.isGM || game.user?.id === "player" });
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
  return { app, ctx: await app._prepareContext() };
};

/* --- the seats -------------------------------------------------------------- */
await ok("a Judge is blocked by what leaves nothing to roll: a spent trap, an unfound one, and a character with no throw", async () => {
  reset();
  setThing({ state: { state: "disarmed" } });
  let { ctx } = await ctxOf("Alder");
  assert.equal(ctx.canAttempt, false);
  assert.match(ctx.refusal.text, /alreadyDisarmed/);
  setThing({ hidden: true });
  ({ ctx } = await ctxOf("Alder"));
  assert.equal(ctx.canAttempt, false, "the Judge sees the unfound trap and cannot work on it");
  assert.match(ctx.refusal.text, /notFound/);
  assert.equal(ctx.targets[0].known, false);
  setThing();
  ({ ctx } = await ctxOf("Nothing"));
  assert.equal(ctx.canAttempt, false);
  assert.equal(ctx.refusal, null, "a throw nobody read says nothing beyond the blank figure");
  assert.equal(ctx.needs, null);
});

await ok("a failed hasty try is stated as the character's own state, at the level it failed; absent one, the note says none is recorded", async () => {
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
  setThing();
  ({ ctx } = await ctxOf("Thief", { mode: "hasty" }));
  assert.match(ctx.note.text, /stateNoFailedHasty.*"level":3/);
  assert.equal(ctx.note.tip, "ACKS-FORMATION.traps.pageTrapbreak");
});

await ok("Re-arm is offered to a player and enabled for either seat only on a disarmed trap", async () => {
  reset();
  let { ctx } = await ctxOf("Alder");
  assert.deepEqual([ctx.showRearm, ctx.canRearm], [true, false], "the Judge's button is drawn and disabled while the trap is armed");
  game.user = player;
  ({ ctx } = await ctxOf("Alder"));
  assert.deepEqual([ctx.showRearm, ctx.canRearm], [false, false], "a player is not shown it for an armed trap");
  setThing({ state: { state: "disarmed" } });
  ({ ctx } = await ctxOf("Alder"));
  assert.deepEqual([ctx.showRearm, ctx.canRearm], [true, true], "a player is shown it and may press it");
  game.user = judge;
  ({ ctx } = await ctxOf("Alder"));
  assert.deepEqual([ctx.showRearm, ctx.canRearm], [true, true]);
});

/* --- the figures ------------------------------------------------------------ */
const importThrows = (cells) => T.registerTable({ id: THROWS_DOC, source: { pages: "ZZ p. 4" }, tables: { [THROW_TABLE]: cells } }, { priority: T.PRIORITY.WORLD });

await ok("needs reads the die's floor from lib/throws, and with nothing imported the target alone decides", async () => {
  reset();
  let { ctx } = await ctxOf("Alder", { extra: 30 });
  assert.equal(ctx.needs, 1, "no floor imported: nothing below the die's own lowest face");
  assert.ok(!ctx.needsTip.includes("tipFloor"), ctx.needsTip);
  importThrows({ autoFailMax: 3, autoSucceedMin: 18 });
  ({ ctx } = await ctxOf("Alder", { extra: 30 }));
  assert.equal(ctx.needs, 4, "one past the imported failing edge");
  assert.match(ctx.needsTip, /tipFloor.*"floor":4.*ZZ p\. 4/);
  ({ ctx } = await ctxOf("Alder"));
  assert.equal(ctx.needs, 17, "a target above the floor is the target");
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

await ok("needs is blank with the page alone where the character's throw is not read", async () => {
  reset();
  const { ctx } = await ctxOf("Nothing");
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

await ok("the reach is blank with the page alone until imported; imported, it hovers the page it was read from", async () => {
  reset();
  let { ctx } = await ctxOf("Alder");
  assert.equal(ctx.reachText, "—");
  assert.equal(ctx.reachTip, "ACKS-FORMATION.traps.pageTrapbreak");
  assert.equal(ctx.targets[0].distance, "ACKS-FORMATION.traps.breakTouching");
  T.registerTable({ id: "formation", source: { pages: "ZZ p. 9" }, tables: { trapbreakReachFeet: 30 } }, { priority: T.PRIORITY.WORLD });
  ({ ctx } = await ctxOf("Alder"));
  assert.equal(ctx.reachText, `ACKS-FORMATION.traps.feet ${JSON.stringify({ feet: 30 })}`);
  assert.match(ctx.reachTip, /tipReach.*ZZ p\. 9/);
  assert.equal(ctx.targets[0].distance, `ACKS-FORMATION.traps.feet ${JSON.stringify({ feet: 0 })}`);
});

await ok("a trap thing lists by its place's name, a wall by its kind; an unfound target is marked for the Judge and not listed for a player", async () => {
  reset();
  scene.walls = [{ uuid: "Scene.S1.Wall.w1", id: "w1", parent: scene, c: [50, 50, 50, 60], flags: { "acks-extras": { trap: { trapUuid: "Item.trap", state: "armed", known: false } } } }];
  try {
    let { ctx } = await ctxOf("Alder");
    assert.equal(ctx.targets.length, 2);
    const wall = ctx.targets.find((t) => /targetWall/.test(t.label));
    assert.ok(wall, JSON.stringify(ctx.targets));
    assert.equal(wall.known, false, "the Judge sees it, flagged");
    assert.match(ctx.targets.find((t) => !/targetWall/.test(t.label)).label, /targetThing.*Guard room/);
    game.user = player;
    ({ ctx } = await ctxOf("Alder"));
    assert.equal(ctx.targets.length, 1, "a player is offered only what the party has found");
    assert.match(ctx.targets[0].label, /targetThing/);
  } finally {
    scene.walls = [];
  }
});

console.log(`\n${passed} passed`);
