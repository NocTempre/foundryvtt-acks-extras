// @ts-check
/**
 * The module starts: its entry, and every other file under `scripts/`, loads
 * where Foundry has not yet made `game.i18n`, `game.settings` or a world.
 * Language is read when something is drawn, never while a file loads: a read
 * that throws there stops the whole module, and each one found is named here.
 *
 * The entry alone also names every table an import stores: a reload runs only
 * that, and a table it cannot name reads as never imported.
 *
 * Foundry's classes answer to any name, so of what a hook does this says one
 * thing: a skirmish's listeners let an ordinary item, actor and token pass.
 *
 * Usage: node tools/test-module-starts.mjs
 */
import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { registerHooks } from "node:module";
import { passed, testAsync } from "./suite.mjs";

const ROOT = new URL("../", import.meta.url);

/** @type {Set<string>} */
const loaded = new Set();
registerHooks({
  load(url, context, next) {
    loaded.add(url);
    return next(url, context);
  },
});

/**
 * Something that is whatever a loading file takes it for: a class, a call or a bag of either.
 * @returns {object}
 */
function anything() {
  /** @type {Map<string | symbol, unknown>} */
  const held = new Map();
  held.set("then", undefined).set(Symbol.toPrimitive, () => "").set(Symbol.iterator, () => [].values());
  /** A class to extend. */
  function Made() { /* holds nothing */ }
  held.set("prototype", Made.prototype);
  return new Proxy(Made, {
    get(_made, key) {
      if (!held.has(key)) held.set(key, anything());
      return held.get(key);
    },
    set: (_made, key, value) => Boolean(held.set(key, value)),
    apply: anything,
  });
}

/**
 * `<docId>.<tableId>` of every table the extractions read that an import stores.
 * @returns {Promise<string[]>}
 */
async function storedIds() {
  const { EXTRACTION_BOOKS } = await import("../scripts/importer/table-extractions.mjs");
  const { RAW_TABLES } = await import("../scripts/importer/raw-tables.mjs");
  return Object.entries(EXTRACTION_BOOKS).flatMap(([docId, tables]) => Object.keys(tables).map((id) => `${docId}.${id}`)).filter((id) => !RAW_TABLES.has(id));
}

/** @type {Set<string>} */
const early = new Set();
const game = {
  /** Answers, so that one early read does not hide the next. */
  get i18n() {
    const lines = (new Error("read").stack ?? "").split("\n").filter((line) => line.includes("/scripts/"));
    early.add(lines.map((line) => line.slice(line.indexOf("/scripts/") + 1).replace(")", "")).join(" < "));
    return { localize: String, format: String, has: () => false, lang: "en" };
  },
};
const world = Object.fromEntries(["foundry", "CONFIG", "CONST", "ui"].map((name) => [name, anything()]));
Object.assign(globalThis, world, { game, canvas: {}, Hooks: { on: () => 0, once: () => 0, off: () => true, call: () => true, callAll: () => true } });

await testAsync("the entry loads before Foundry has a language, a setting or a world", async () => {
  await import("../scripts/module.mjs");
});

await testAsync("no join loads the importer, its data's readers or the PDF library", () => {
  assert.deepEqual([...loaded].map((url) => url.replace(ROOT.href, "")).filter((file) => /^(?:scripts\/importer|vendor\/pdfjs)\//u.test(file)), [], "scripts/importer-stub/loader.mjs loads these when they are asked for");
  return Promise.resolve();
});

const { codecIds, parseTableId } = await import("../scripts/lib/table-codecs.mjs");
const readable = new Set(codecIds());

await testAsync("a reload reads every table an import stores, before anything loads the importer", async () => {
  const claimed = new Map((await storedIds()).map((id) => [id, readable.has(id) ? parseTableId(`table.${id}`)?.key : null]));
  assert.ok(claimed.size > readable.size / 2);
  assert.deepEqual([...claimed].filter(([id, key]) => key !== id).map(([id]) => id), [], "run node tools/importer/derived-tables.mjs");
  assert.deepEqual(new Set(codecIds()), readable, "the importer registers a table play cannot read");
  assert.deepEqual((await import("../scripts/lib/rules/catalog/derived.mjs")).default, (await import("./importer/derived-catalog.mjs")).derivedTables(), "run node tools/importer/derived-tables.mjs");
});

await testAsync("so does every file it leaves for later", async () => {
  await Promise.all([
    import("../scripts/henchmen/apps/train-dialog.mjs"), import("../scripts/importer/module.mjs"), import("../scripts/importer/marks-repair.mjs"),
    import("../scripts/importer/condition-labels.mjs"), import("../scripts/importer/ocr.mjs"), import("../scripts/importer/picture-text.mjs"),
    import("../scripts/lib/board-tables.mjs"), import("../scripts/lib/data/gear-extras.mjs"), import("../scripts/lib/door-pick.mjs"),
    import("../scripts/magic/cast-control.mjs"), import("../scripts/magic/apps/cast-dialog.mjs"), import("../scripts/magic/apps/devotion-window.mjs"),
    import("../scripts/magic/apps/item-design-window.mjs"), import("../scripts/magic/apps/sacrifice-window.mjs"), import("../scripts/markets/engine/till.mjs"),
    import("../scripts/monsters/kits-app.mjs"), import("../scripts/monsters/recipe-editor.mjs"), import("../scripts/monsters/troop-body.mjs"),
  ]);
  const files = globSync("scripts/**/*.mjs", { cwd: ROOT }).map((file) => file.replaceAll("\\", "/"));
  assert.ok(files.length > 0);
  assert.deepEqual(files.filter((file) => !loaded.has(new URL(file, ROOT).href)), [], "import these here too");
});

await testAsync("no file reads language while it loads", () => {
  assert.deepEqual([...early], [], "read these when something is drawn, not at the top of the file");
  return Promise.resolve();
});

await testAsync("asked for, the importer starts with every name its stand-in holds, and a book's Adventure waits for it", async () => {
  const { acksExtras } = await import("../scripts/namespace.mjs");
  const { importerHere, loadImporter } = await import("../scripts/importer-stub/loader.mjs");
  const { standIn } = await import("../scripts/importer-stub/api.mjs");
  const { guardAdventures } = await import("../scripts/importer-stub/adventures.mjs");
  /** @type {string[]} */
  const order = [];
  const proto = { prepareImport: () => Promise.resolve(order.push(importerHere() ? "after" : "before")) };
  const say = { localize: String, format: String, has: () => false, lang: "en" };
  const [store, page] = [{ getItem: () => null, setItem: () => null, removeItem: () => null }, { addEventListener: () => null }];
  Object.assign(globalThis, { CONFIG: { Adventure: { documentClass: { prototype: proto } } }, localStorage: store, window: page, document: page, setInterval: () => 0 });
  Object.defineProperty(game, "i18n", { value: say, configurable: true });
  Object.assign(game, { user: { isGM: true }, settings: { get: () => null }, journal: [], packs: [], items: [], actors: [], tables: [], scenes: [] });
  guardAdventures();
  let steered = 0;
  Object.assign(Hooks, { on: (/** @type {string} */ name) => (steered += name === "preImportAdventure" ? 1 : 0) });
  const lost = new Set(["powers"]);
  const fetchJsonWithTimeout = (/** @type {string} */ url) => (url.endsWith("/powers.json") && lost.delete("powers") ? Promise.reject(new Error("offline")) : Promise.resolve({ books: [], content: ["powers"] }));
  Object.assign(world["foundry"] ?? {}, { utils: { fetchJsonWithTimeout } });
  await assert.rejects(loadImporter(), /powers/u, "a file of its data that did not arrive fails the load");
  assert.equal(importerHere(), null);
  await proto.prepareImport.call({ name: "Reed ford", flags: {}, getFlag: () => null });
  assert.deepEqual(order, ["before"], "another's Adventure waits for nothing");
  await proto.prepareImport.call({ name: "Reed ford", flags: { "acks-extras": { cookbook: { kind: "kind.bookAdventure" } } }, getFlag: () => null });
  assert.deepEqual(order, ["before", "after"]);
  assert.equal(steered, 1, "the next ask loads it whole, and steers an import once");
  assert.deepEqual(new Set(Object.keys(/** @type {{importer: object}} */ (acksExtras).importer)), new Set(Object.keys(standIn).filter((name) => name !== "load")));
});

await testAsync("a skirmish's listeners let what is no fight pass", async () => {
  const installers = [
    (await import("../scripts/formation/fight-open.mjs")).installFights, (await import("../scripts/formation/skirmish-run.mjs")).installSkirmish,
    (await import("../scripts/formation/skirmish-marks.mjs")).installMarks, (await import("../scripts/formation/skirmish-orders.mjs")).installOrders,
    (await import("../scripts/formation/skirmish-tracker.mjs")).installTracker,
  ];
  /** @type {[string, (...args: unknown[]) => unknown][]} */
  const heard = [];
  const scene = { id: "scene" };
  const item = { id: "item", type: "weapon", name: "Ford sword", flags: {}, system: {} };
  const actor = { id: "actor", type: "monster", name: "Reed raider", flags: {}, system: {} };
  const token = { id: "token", actor, flags: {}, parent: scene, x: 0, y: 0 };
  const combat = { id: "combat", flags: {}, round: 1 };
  Object.assign(game, { user: { isGM: true, isActiveGM: true }, settings: { get: () => true, register: () => null }, items: new Map([["item", item]]), scenes: new Map([["scene", scene]]), combats: new Map([["combat", combat]]) });
  /** @type {Record<string, unknown[]>} */
  const told = {
    "createItem": [item, {}, "user"], "updateItem": [item, {}, {}, "user"], "deleteItem": [item, {}, "user"],
    "updateActor": [actor, {}, {}, "user"], "deleteActor": [actor, {}, "user"], "updateToken": [token, { x: 5 }, {}, "user"],
    "refreshToken": [{ document: token, children: [], isPreview: false }, { redraw: true }],
    "combatTurnChange": [combat, { round: 1 }, { round: 2 }], "deleteCombat": [combat, {}, "user"],
    "acksExtras.influenceModifiers": [{ targetActor: actor, mode: "morale", modifiers: [] }], "acksExtras.influenceRollComplete": [{ target: actor, mode: "morale", outcome: "steadfast" }],
    "renderCombatTracker": [{ viewed: combat }, {}], "renderChatMessageHTML": [{ id: "message", flags: {} }, { querySelectorAll: () => [] }],
  };
  Object.assign(globalThis, {
    canvas: { ready: true, scene, tokens: { placeables: [] } },
    foundry: { utils: { debounce: (/** @type {unknown} */ run) => run }, applications: { instances: new Map() } },
    Hooks: { on: (/** @type {string} */ name, /** @type {(...args: unknown[]) => unknown} */ run) => heard.push([name, run]), once: () => 0 },
  });
  for (const install of installers) install();
  assert.deepEqual([...new Set(heard.map(([name]) => name))].filter((name) => !(name in told)), [], "say here what these are given");
  assert.ok(heard.some(([name]) => name === "updateItem"));
  for (const [name, run] of heard) assert.doesNotThrow(() => run(...(told[name] ?? [])), name);
});

await testAsync("a platoon stands on the map with tokens of no actor, which the system by itself refuses", async () => {
  const { installActorlessTokenPatch } = await import("../scripts/lib/patches/actorless-token.mjs");
  const { drawUp } = await import("../scripts/formation/skirmish-ground.mjs");
  /** @typedef {{actorId?: string, thrown?: boolean, flags?: Record<string, {skirmish: {role: string}}>}} Row */
  /** @typedef {Row & {actor: {type: string} | null, _preCreate: () => Promise<void>}} Token */
  /** Foundry's own token, and over it the system's, which throws a creature's hit points and reads its type unasked. */
  const core = { _preCreate: () => Promise.resolve() };
  const own = {
    __proto__: core,
    /** @this {Token} */
    async _preCreate() {
      await core._preCreate();
      if (/** @type {{type: string}} */ (this.actor).type === "monster") this.thrown = true;
    },
  };
  const place = async (/** @type {string} */ _kind, /** @type {Row[]} */ rows) => Promise.all(rows.map(async (row) => {
    const token = /** @type {Token} */ (/** @type {unknown} */ ({ __proto__: own, ...row, actor: row.actorId ? { type: row.actorId } : null }));
    await token._preCreate();
    return token;
  }));
  const scene = { id: "scene", grid: { size: 100, distance: 5, units: "ft" }, dimensions: { rect: { center: { x: 0, y: 0 } } }, tokens: [], createEmbeddedDocuments: place };
  const mergeObject = (/** @type {object} */ a, /** @type {object} */ b) => ({ ...a, ...b });
  Object.assign(globalThis, { foundry: { documents: { TokenDocument: { prototype: core } }, utils: { mergeObject } }, CONFIG: { Token: { documentClass: { prototype: own } } }, fromUuidSync: () => null });
  const side = { commander: "", points: null, reach: null, strategic: null, spent: 0, against: "" };
  const unit = { id: "guard", name: "River guard", uuid: "", groupUuid: "gone", men: 2, whole: 30, size: "man", formation: "", lieutenant: "", heroes: [] };
  const fight = /** @type {never} */ ({ id: "fight", system: { units: [unit], bands: [], skirmish: { ours: side, theirs: side } } });
  await assert.rejects(() => drawUp(fight, /** @type {never} */ (scene), []), TypeError);
  installActorlessTokenPatch();
  assert.deepEqual(Object.keys((await drawUp(fight, /** @type {never} */ (scene), [])).standards), ["guard"]);
  assert.equal((await place("Token", [{ actorId: "monster" }]))[0]?.thrown, true, "a creature's are thrown as before");
});

await testAsync("a platoon's bodies keep their ranks whatever order the map holds them in, and a map being deleted is written to no more", async () => {
  const { clearGround, platoonTokens } = await import("../scripts/formation/skirmish-ground.mjs");
  const { markLeaving } = await import("../scripts/lib/leaving.mjs");
  const body = (/** @type {number} */ at) => ({ id: `body${at}`, actor: { system: { hp: { value: 4 } } }, flags: { "acks-extras": { skirmish: { fight: "fight", platoon: "guard", role: "body", made: true, at } } } });
  /** @type {string[][]} */
  const gone = [];
  const scene = { id: "ford", tokens: [2, 0, 10, 1].map(body), deleteEmbeddedDocuments: (/** @type {string} */ _kind, /** @type {string[]} */ ids) => Promise.resolve(gone.push(ids)) };
  Object.assign(game, { scenes: new Map([["ford", scene]]) });
  const fight = /** @type {never} */ ({ id: "fight", system: { skirmish: { sceneId: "ford" } } });
  assert.deepEqual(platoonTokens(fight, "guard").up.map(({ id }) => id), ["body0", "body1", "body2", "body10"]);
  await clearGround(fight);
  assert.equal(gone.length, 1);
  markLeaving(scene);
  await clearGround(fight);
  assert.equal(gone.length, 1, "its own delete takes them");
});

await testAsync("of several tokens of one creature the nearest takes the field, whatever order the map holds them in", async () => {
  const { joinGround } = await import("../scripts/formation/skirmish-ground.mjs");
  const actor = { id: "wolf", uuid: "Actor.wolf", documentName: "Actor" };
  const side = { commander: "", points: null, reach: null, strategic: null, spent: 0, against: "" };
  for (const order of [[900, 100, 500], [500, 100, 900], [100, 900, 500]]) {
    /** @type {string[]} */
    const taken = [];
    const grid = { size: 100, distance: 5, units: "ft" };
    const parent = { id: "ford", grid, dimensions: { rect: { center: { x: 0, y: 0 } } } };
    const token = (/** @type {number} */ x) => {
      const place = { id: `wolf${x}`, x, y: 0, width: 1, height: 1, rotation: 0 };
      return { ...place, _source: place, parent, flags: {}, actorId: "wolf", actor: { uuid: `Scene.ford.Token.wolf${x}.Actor.wolf` }, baseActor: actor, update: () => Promise.resolve(taken.push(place.id)) };
    };
    Object.assign(globalThis, { fromUuidSync: () => actor, canvas: {}, CONST: { TOKEN_DISPOSITIONS: { FRIENDLY: 1, HOSTILE: -1 } } });
    Object.assign(game, { scenes: new Map([["ford", { ...parent, tokens: order.map(token) }]]) });
    await joinGround(/** @type {never} */ ({ id: "fight", system: { units: [], bands: [], skirmish: { sceneId: "ford", ours: side, theirs: side } } }), actor.uuid, "ours");
    assert.deepEqual(taken, ["wolf100"]);
  }
});

console.log(`module starts: ${passed} passed`);
