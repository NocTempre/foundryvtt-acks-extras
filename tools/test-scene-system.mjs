// @ts-check
/**
 * What a map nobody has declared calls for, and what a city's tally does as a
 * party goes in and out of its buildings (`systemCalledFor`, `adoptSceneSystem`).
 * Every place, scene and party is invented.
 *
 * Run: node tools/test-scene-system.mjs
 */
import assert from "node:assert/strict";
import { marchWorld, partyFoundry, seatParty, stage } from "./foundry-mock.mjs";
import { passed, testRound } from "./suite.mjs";

/** @typedef {{uuid: string, type: string, documentName: string, system: {hasMarket: boolean, parentUuid?: string}}} Place */
/** @typedef {{mode: string, settlement: {blocks: number}}} Travel */

/** @type {string[]} */
const reached = [];
const heard = (/** @type {string} */ name, /** @type {{sceneId: string}} */ told) => {
  if (name === "acksExtras.cityReached") reached.push(told.sceneId);
};
/** @type {{formations: Record<string, {travel: Travel, sceneId?: string}>}} */
const settings = { formations: {} };
/** @type {Map<string, unknown>} */
const scenes = new Map();
marchWorld({ settings: Object.assign(settings, { travelEncounters: true, advanceWorldTime: true, dawnHour: 6, duskHour: 18 }), actors: new Map(), scenes, users: [{ id: "gm1", isGM: true }] });
const { game } = /** @type {{game: {scenes: object}}} */ (/** @type {unknown} */ (globalThis));
Object.assign(game.scenes, { filter: (/** @type {(scene: unknown) => boolean} */ fn) => [...scenes.values()].filter(fn) });

const SQUARE = 1;
/** @type {Map<unknown, Place | null>} */
const placeOfScene = new Map();
/**
 * A scene in squares of a few feet unless told otherwise, drawn of a place.
 * @param {string} id
 * @param {{place?: Place | null, grid?: object}} [of]
 */
function map(id, { place = null, grid = {} } = {}) {
  const scene = { id, uuid: `Scene.${id}`, regions: [], tokens: new Map(), grid: { type: SQUARE, distance: 5, units: "ft", ...grid }, flags: {}, getFlag: () => undefined };
  scenes.set(id, scene);
  placeOfScene.set(scene, place);
  return scene;
}
/** @type {(name: string, system: Place["system"]) => Place} */
const placed = (name, system) => ({ uuid: `Actor.${name}`, type: "acks-extras.location", documentName: "Actor", system });
const town = placed("town", { hasMarket: true });
const inn = placed("inn", { hasMarket: false, parentUuid: town.uuid });
const cave = placed("cave", { hasMarket: false });
const places = new Map([town, inn, cave].map((place) => [place.uuid, place]));
stage({ Hooks: { callAll: heard }, foundry: partyFoundry(), fromUuidSync: (/** @type {string} */ uuid) => places.get(uuid) ?? null });
Object.assign(globalThis, { acksExtras: { location: { scenes: { locationOfScene: (/** @type {unknown} */ scene) => placeOfScene.get(scene) ?? null, sceneOfLocation: () => null } } } });

const { systemCalledFor } = await import("../scripts/battlemap/scene-setup.mjs");
const { adoptSceneSystem, inferredTravelSystem, sceneEncounterLine } = await import("../scripts/formation/travel.mjs");

const streets = map("streets000000000", { place: town });
const taproom = map("taproom000000000", { place: inn });
const cavern = Object.assign(map("cavern0000000000", { place: cave }), { regions: [{ behaviors: [{ type: "acks-extras.encounterZone", system: { dungeonLevel: 1 } }] }] });
const [field, picture] = [map("field00000000000"), map("picture000000000", { grid: { type: 0 } })];
const region = map("region0000000000", { place: town, grid: { distance: 6, units: "mi" } });
const band = () => {
  const { band: party } = settings.formations;
  assert.ok(party);
  return party;
};
const settlement = () => band().travel.settlement;
/** @type {(scene: object) => Promise<string | undefined>} */
const lands = async (scene) => {
  const took = /** @type {{mode: string} | null} */ (await adoptSceneSystem("band", scene));
  return took?.mode;
};
const t = testRound(() => {
  reached.length = 0;
  seatParty(settings, "band", [], {});
});

await t("the declaration outranks the scale, the scale the market, the market and a district a dungeon level, and that the squares", () => {
  const all = Object.entries({ declared: "delve", expedition: true, market: true, districts: true, dungeon: true, squares: true });
  const said = [0, 1, 2, 3, 4, 5, 6].map((dropped) => systemCalledFor(Object.fromEntries(all.slice(dropped))));
  assert.deepEqual(said.map(({ system, source }) => `${system} by ${source}`), ["delve by declared", "journey by scale", "settlement by market", "settlement by districts", "delve by level", "together by squares", "null by null"]);
});

await t("a town's map is a city, its inn keeps the party together, a map with a dungeon level is delved, a region is journeyed and a picture says nothing", () => {
  assert.deepEqual([streets, taproom, cavern, region, picture].map((scene) => inferredTravelSystem(scene).system), ["settlement", "together", "delve", "journey", null]);
});

await t("a building keeps the city's tally and is no arrival when it is left", async () => {
  await lands(streets);
  settlement().blocks = 4;
  assert.equal(await lands(taproom), "together");
  assert.equal(await lands(streets), "settlement");
  assert.deepEqual([settlement().blocks, reached], [4, [streets.id]]);
});

await t("a delve away from the city makes the return an arrival with a fresh tally, reached from the streets or from a building", async () => {
  for (const by of [[], [taproom]]) {
    await lands(streets);
    settlement().blocks = 4;
    reached.length = 0;
    for (const scene of [...by, cavern, streets]) await lands(scene);
    assert.deepEqual([settlement().blocks, reached], [0, [streets.id]]);
  }
});

await t("a picture that says nothing ends a delve and leaves a journey and a city alone", async () => {
  assert.deepEqual([await lands(cavern), await lands(picture)], ["delve", "together"]);
  for (const scene of [region, streets]) assert.deepEqual([Boolean(await lands(scene)), await lands(picture)], [true, undefined]);
});

await t("a journey ends the tally though the board still names the city", async () => {
  await lands(streets);
  settlement().blocks = 4;
  await lands(region);
  await lands(streets);
  assert.deepEqual([settlement().blocks, reached.length], [0, 2]);
});

await t("squares alone do not outvote the mode a party there was put in", () => {
  assert.deepEqual([sceneEncounterLine(cavern), sceneEncounterLine(field)], ["dungeon", null]);
  band().sceneId = field.id;
  assert.equal(sceneEncounterLine(field), "wilderness");
});

console.log(`test-scene-system: ${passed} checks passed.`);
