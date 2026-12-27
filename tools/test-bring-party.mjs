// @ts-check
/**
 * The party a macro acts for when nobody names one, and its token stood on the
 * scene in view (`scripts/formation/bring-party.mjs`). Every party and scene is
 * invented.
 *
 * Run: node tools/test-bring-party.mjs
 */
import assert from "node:assert/strict";
import { marchWorld, partyFoundry, seatParty, stage } from "./foundry-mock.mjs";
import { passed, testRound } from "./suite.mjs";

/** @typedef {{x: number, y: number}} Point */
/** @typedef {Point & {width?: number, height?: number, level?: string, elevation?: number, flags: Record<string, {formationId?: string} | undefined>}} Row */
/** @typedef {Row & {id: string, uuid: string}} Token */
/** @typedef {{id: string, tokens: Map<string, Token>, createEmbeddedDocuments: (type: string, rows: Row[]) => Promise<Token[]>}} Map_ */

/** @type {{formations: Record<string, object>}} */
const settings = { formations: {} };
/** @type {Map<string, Map_>} */
const scenes = new Map();
marchWorld({ settings, actors: new Map(), scenes, users: [{ id: "gm1", isGM: true }] });
stage({ foundry: partyFoundry() });

const CELL = 100;
/** @type {unknown[]} */
const log = [];
const middle = (/** @type {number} */ at) => (Math.floor(at / CELL) + 0.5) * CELL;

/**
 * A scene in cells of a hundred pixels, whose tokens keep what they were made with.
 * @param {string} id
 */
function map(id) {
  /** @type {Map_ & {grid: object}} */
  const scene = {
    id,
    tokens: new Map(),
    grid: { type: 1, size: CELL, sizeX: CELL, sizeY: CELL, getCenterPoint: (/** @type {Point} */ { x, y }) => ({ x: middle(x), y: middle(y) }) },
    createEmbeddedDocuments: (_type, rows) => Promise.resolve(rows.map((row) => token(scene, `${id}-made`, row))),
  };
  scenes.set(id, scene);
  return scene;
}

/**
 * A party's token; its going is logged with what replaces it.
 * @param {Map_} scene
 * @param {string} id
 * @param {Row} row
 */
function token(scene, id, row) {
  const doc = {
    ...row,
    id,
    parent: scene,
    uuid: `Scene.${scene.id}.Token.${id}`,
    getFlag: (/** @type {string} */ scope, /** @type {"formationId"} */ key) => row.flags[scope]?.[key],
    toObject: () => ({ _id: id, ...row }),
    delete: (/** @type {{replacements: object}} */ told) => {
      log.push(["gone", id, told.replacements]);
      return Promise.resolve(scene.tokens.delete(id));
    },
    object: { center: { x: row.x + CELL / 2, y: row.y + CELL / 2 }, control: () => log.push(["selected", id]) },
  };
  scene.tokens.set(id, doc);
  return doc;
}
const { bringPartyHere, partyMeant } = await import("../scripts/formation/bring-party.mjs");

const cave = map("cave");
const road = map("road");
/** @type {(id: string, scene: Map_) => Token} */
const seat = (id, scene) => {
  seatParty(settings, id, [], {});
  Object.assign(settings.formations[id] ?? {}, { sceneId: scene.id, tokenId: `${id}-token` });
  return token(scene, `${id}-token`, { x: 0, y: 0, width: 1, height: 1, elevation: 30, level: "upstairs", flags: { "acks-extras": { formationId: id } } });
};
/**
 * The Judge looks at a scene's point, with these tokens selected.
 * @param {Map_} scene
 * @param {Partial<Point> & {selected?: Token[]}} [at]
 */
const look = (scene, { x = 0, y = 0, selected = [] } = {}) => {
  const canvas = {
    scene,
    stage: { pivot: { x, y } },
    dimensions: { sceneRect: { x: 0, y: 0, width: 1000, height: 800 } },
    tokens: { controlled: selected.map((document) => ({ document })) },
    animatePan: (/** @type {Point} */ to) => Promise.resolve(log.push(["shown", to])),
  };
  Object.assign(globalThis, { canvas });
};
const onTheRoad = (/** @type {{sceneId?: string | null}} */ { sceneId }) => sceneId === road.id;
const t = testRound(() => {
  settings.formations = {};
  log.length = 0;
  for (const scene of scenes.values()) scene.tokens.clear();
});

await t("the selected token's party is meant before the only one that fits, and that one before asking", async () => {
  const wolves = seat("wolves", cave);
  seat("ravens", road);
  look(road, { selected: [wolves] });
  assert.equal(await partyMeant(onTheRoad), "wolves");
  look(road);
  assert.equal(await partyMeant(onTheRoad), "ravens");
});

await t("the token is made in the middle of the view before the old one goes in its favour, and leaves its floor behind", async () => {
  seat("wolves", cave);
  look(road, { x: 430, y: 250 });
  assert.equal(await bringPartyHere(), true);
  const made = road.tokens.get("road-made");
  assert.ok(made);
  assert.deepEqual([made.x, made.y, made.level, made.elevation, made.flags["acks-extras"]?.formationId], [400, 200, undefined, undefined, "wolves"]);
  assert.deepEqual(log, [["gone", "wolves-token", { "wolves-token": made.uuid }]]);
});

await t("a view off the map's edge stands the party in the nearest cell", async () => {
  seat("wolves", cave);
  look(road, { x: 5000, y: -40 });
  await bringPartyHere("wolves");
  const made = road.tokens.get("road-made");
  assert.deepEqual([made?.x, made?.y], [900, 0]);
});

await t("a party already on the scene is shown and not made twice", async () => {
  seat("wolves", road);
  look(road, { x: 500, y: 500 });
  assert.equal(await bringPartyHere("wolves"), true);
  assert.deepEqual([log, road.tokens.size], [[["selected", "wolves-token"], ["shown", { x: 50, y: 50 }]], 1]);
});

await t("a scene that refuses the token keeps the party where it was", async () => {
  seat("wolves", cave);
  look({ ...road, createEmbeddedDocuments: () => Promise.resolve([]) });
  assert.deepEqual([await bringPartyHere("wolves"), log, cave.tokens.size], [false, [], 1]);
});

console.log(`test-bring-party: ${passed} checks passed.`);
