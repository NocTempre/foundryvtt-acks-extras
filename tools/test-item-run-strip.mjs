/**
 * The strip's refresh on a token's move and a Region's change
 * (`installItemRunStrip`), offline: a scene with no reach renders no sheet, a
 * scene with one renders only the sheets that carry the strip or a gear row
 * and whose body has a token on that scene, a burst of events costs one render
 * per sheet, the last reach's removal still clears the strip, and a Region that
 * is no reach renders nothing. Foundry-free with stand-ins; every name below is
 * invented.
 *
 * Usage: node tools/test-item-run-strip.mjs
 */
import assert from "node:assert/strict";

const hooked = {};
globalThis.Hooks = { once() {}, on: (name, fn) => { hooked[name] = fn; }, callAll() {} };
globalThis.foundry = {
  utils: { getProperty: (obj, path) => path.split(".").reduce((o, k) => o?.[k], obj), randomID: () => "rid", escapeHTML: (text) => String(text) },
  applications: { api: { HandlebarsApplicationMixin: (Base) => class extends Base {}, ApplicationV2: class { render() {} async _prepareContext() { return {}; } close() {} } }, instances: new Map() },
};
globalThis.game = { i18n: { format: (key) => key, localize: (key) => key }, users: [], user: { isGM: false } };
globalThis.ui = { notifications: { warn() {}, error() {} } };
globalThis.CONST = { TOKEN_DISPLAY_MODES: {} };

const { AURA_BEHAVIOR_TYPE } = await import("../scripts/lib/constants.mjs");
const { installItemRunStrip } = await import("../scripts/lib/item-run-strip.mjs");
installItemRunStrip();

/** More than the strip's wait, so a queued refresh has run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 300));

let passed = 0;
const t = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
};

const reachRegion = (parent) => ({ id: "reach", parent, behaviors: [{ type: AURA_BEHAVIOR_TYPE }] });
const plainRegion = (parent) => ({ id: "plain", parent, behaviors: [{ type: "other" }] });
const sceneOf = (id, regions = []) => ({ id, regions });
const CHARACTER = ["acks-ui", "acks-extras-character-sheet"];
const MONSTER = ["acks-ui", "acks-extras-monster"];

/** An open sheet whose body has the given tokens on the canvas scene; `renders` counts its renders. */
function sheet(classes, tokens, documentName = "Actor") {
  const app = { rendered: true, renders: 0, options: { classes }, document: { documentName, isToken: false, getActiveTokens: () => tokens }, render() { this.renders += 1; } };
  return app;
}

/** Open these sheets, and the Region's or token's events run against them. */
const open = (...apps) => {
  globalThis.foundry.applications.instances = new Map(apps.map((app, i) => [String(i), app]));
};

await t("a token's move on a scene with no reach renders no sheet", async () => {
  const scene = sceneOf("S1");
  const token = { uuid: "T1", parent: scene };
  const mine = sheet(CHARACTER, [token]);
  open(mine, sheet(MONSTER, [token]));
  hooked.updateToken(token, { x: 100 });
  await settle();
  assert.equal(mine.renders, 0);
  assert.equal(globalThis.foundry.applications.instances.get("1").renders, 0);
});

await t("with a reach on the scene, a move renders the sheets that carry the strip and whose body is on that scene, once for a burst, and no other", async () => {
  const scene = sceneOf("S1");
  const reach = reachRegion(scene);
  scene.regions = [reach];
  const elsewhere = sceneOf("S2", [reachRegion(sceneOf("S2"))]);
  const token = { uuid: "T1", parent: scene };
  const character = sheet(CHARACTER, [token]);
  const monster = sheet(MONSTER, [{ uuid: "T2", parent: scene }]);
  const notReader = sheet(["acks-ui", "acks-extras-group-sheet"], [token]);
  const otherScene = sheet(CHARACTER, [{ uuid: "T3", parent: elsewhere }]);
  const notActor = sheet(CHARACTER, [token], "Item");
  const closed = Object.assign(sheet(CHARACTER, [token]), { rendered: false });
  open(character, monster, notReader, otherScene, notActor, closed);
  hooked.updateToken(token, { x: 100 });
  hooked.updateToken(token, { y: 100 });
  hooked.updateRegion(reach, { shape: [] });
  await settle();
  assert.deepEqual([character.renders, monster.renders], [1, 1], "a reader with a token on the scene is rendered once for three events");
  assert.deepEqual([notReader.renders, otherScene.renders, notActor.renders, closed.renders], [0, 0, 0, 0], "a sheet that reads no reach, a body on another scene, a window that is no Actor's and a closed one are not");
  hooked.updateToken(token, { name: "renamed" });
  await settle();
  assert.equal(character.renders, 1, "a change that moves nothing renders nothing");
});

await t("the last reach's removal still clears the strip, and a Region that is no reach renders nothing", async () => {
  const scene = sceneOf("S1");
  const token = { uuid: "T1", parent: scene };
  const character = sheet(CHARACTER, [token]);
  open(character);
  hooked.deleteRegion(reachRegion(scene));
  await settle();
  assert.equal(character.renders, 1, "the scene holds no reach after the delete and the sheet is rendered once");
  for (const name of ["createRegion", "updateRegion", "deleteRegion"]) hooked[name](plainRegion(scene));
  await settle();
  assert.equal(character.renders, 1, "a Region with no aura behavior is no reach");
});

await t("a reach Region's making renders the readers of its scene", async () => {
  const scene = sceneOf("S1");
  const character = sheet(CHARACTER, [{ uuid: "T1", parent: scene }]);
  open(character);
  hooked.createRegion(reachRegion(scene));
  await settle();
  assert.equal(character.renders, 1);
});

await t("a timed record's window reads in rounds in a fight that is live, by the turns left or by the world clock, and in turns on the world clock otherwise", async () => {
  const { reachStripFor } = await import("../scripts/lib/item-run-strip.mjs");
  const { lastsRecordId } = await import("../scripts/lib/item-run-logic.mjs");
  const item = { uuid: "I.1", name: "Gear", type: "item", flags: { "acks-extras": { itemRun: { rows: [{ key: "t", reach: { pulse: "turnStart+moveIn", radius: { value: "30" }, filter: {} } }] } } } };
  const scene = { id: "sc", regions: [], tokens: { get: (id) => (id === "bear" ? bearer : null) } };
  const bearer = { id: "bear", uuid: "S.bear", name: "Bearer", displayName: 50, parent: scene, regions: new Set(), testUserPermission: () => true };
  const records = [];
  records.get = (id) => records.find((e) => e._id === id);
  const actor = { testUserPermission: () => true, effects: records };
  const subject = { id: "a", uuid: "S.a", name: "Alpha", parent: scene, actor, testUserPermission: () => true };
  actor.getActiveTokens = () => [subject];
  const regionFor = (activationId) => ({ hidden: false, parent: scene, attachment: { token: bearer }, behaviors: [{ type: AURA_BEHAVIOR_TYPE, disabled: false, system: { sourceUuid: "I.1", bearerUuid: "A.bear", activationId, rowKey: "t" } }] });
  const place = (activationId) => {
    const region = regionFor(activationId);
    scene.regions = [region];
    subject.regions = new Set([region]);
  };
  const priorFetch = globalThis.fromUuidSync;
  const priorFormat = globalThis.game.i18n.format;
  Object.assign(globalThis, { fromUuidSync: (uuid) => (uuid === "I.1" ? item : null), CONST: { TOKEN_DISPLAY_MODES: { NONE: 0, OWNER_HOVER: 20, OWNER: 40, ALWAYS: 50 } } });
  Object.assign(globalThis.game, { time: { worldTime: 0 }, messages: [], user: { isGM: true }, combats: new Map([["c1", { started: true }]]) });
  globalThis.game.i18n.format = (key, data) => `${key}${data && Object.keys(data).length ? JSON.stringify(data) : ""}`;
  const life = { combatId: "c1", combatantId: "m1", edge: "start", count: 4, seen: 1 };
  const immune = (dueAt, turnLife) => ({ _id: "imm", disabled: false, flags: { "acks-extras": { rollMods: { parts: [{ on: "immune", spells: ["t"] }] }, itemRun: { dueAt }, ...(turnLife ? { turnLife } : {}) } } });
  const rowOf = () => reachStripFor(actor).rows[0];
  try {
    place("act");
    records.push(immune(1200, life));
    let row = rowOf();
    assert.equal(row.leftLabel, 'ACKS-LIB.itemRun.strip.leftRounds{"rounds":3}', "the rounds still to count in a live fight");
    assert.ok(row.leftTip.includes('ACKS-LIB.itemRun.strip.tip.windowTurns{"rounds":3,"name":"Alpha","count":4,"seen":1}'), "the tip names the body's turns counted and gone");
    records[0] = immune(120, life);
    row = rowOf();
    assert.equal(row.leftLabel, 'ACKS-LIB.itemRun.strip.leftRounds{"rounds":2}', "the world clock ends it first");
    assert.ok(row.leftTip.includes('ACKS-LIB.itemRun.strip.tip.windowClock{"rounds":2,"name":"Alpha"}'));
    globalThis.game.combats.set("c1", { started: false });
    records[0] = immune(1200, life);
    row = rowOf();
    assert.equal(row.leftLabel, 'ACKS-LIB.itemRun.strip.left{"turns":2}', "a fight not started reads in turns on the world clock");
    assert.ok(row.leftTip.includes('ACKS-LIB.itemRun.strip.tip.window{"turns":2}'));
    globalThis.game.combats.set("c1", { started: true });
    records[0] = immune(1200, null);
    assert.equal(rowOf().leftLabel, 'ACKS-LIB.itemRun.strip.left{"turns":2}', "a record with no turn-life reads in turns");
    // A failed save's `lasts` record on an engaged reach reads the same flag.
    place("engaged:x");
    records.length = 0;
    records.push({ _id: lastsRecordId("t"), flags: { "acks-extras": { itemRun: { dueAt: 1200 }, turnLife: life } } });
    row = rowOf();
    assert.deepEqual([row.tag, row.leftLabel], ["failed", 'ACKS-LIB.itemRun.strip.leftRounds{"rounds":3}'], "a failed timed record counts in rounds too");
  } finally {
    globalThis.fromUuidSync = priorFetch;
    globalThis.game.i18n.format = priorFormat;
  }
});

console.log(`\ntest-item-run-strip: ${passed} checks passed.`);
