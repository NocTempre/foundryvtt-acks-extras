// @ts-check
/* global game, Hooks */
/**
 * What a Region on a hex map shows is what it counts for. A Region that says a
 * country is written, when it is made, reshaped or told what it is, as core's
 * own hex shape of the hexes it holds, and takes them out of the other Regions
 * that say the same layer and nothing else.
 */
import { SCENE_LINK_FLAG } from "../lib/place-kind.mjs";
import { automated } from "../lib/automations.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { makeLoc } from "../lib/util.mjs";
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { OWN_WRITE, hexKeyOf, isHexScene, isPlainCells, keysOf, layerFields, layerRegionsOf, sendRegionWrites, serialized, withCellsAdded } from "./terrain-paint.mjs";

/** @typedef {{x: number, y: number}} Point */
/** @typedef {{x: number, y: number, width: number, height: number}} Box */
/** @typedef {{grid: {getOffset: (point: Point) => {i: number, j: number}}, dimensions?: {sceneRect?: Box}}} HexScene */
/**
 * @typedef {{id: string, name: string, parent: HexScene | null, locked: boolean, bounds: Box, shapes: Iterable<object>, behaviors: Iterable<object>,
 *   attachment?: {token?: unknown}, restriction?: {enabled: boolean}, getFlag: (scope: string, key: string) => unknown}} Region
 */
/** @typedef {{id: string, shapes: object[]}} Fitted a Region and the shapes it is to have */

const loc = makeLoc(LANG_PREFIX);

/** @type {(keys: string[]) => object[]} */
const hexShapes = (keys) => (keys.length ? withCellsAdded([], keys).shapes : []);

/** The flags of the layers a Region says a value on. */
const saidBy = (/** @type {Region} */ region) => layerFields().filter(({ flag }) => Boolean(region.getFlag(MODULE_ID, flag)));

/** Whether a Region is there for one layer alone: it says no other, is no place and carries no behavior. */
const saysOnlyThat = (/** @type {Region} */ region) => saidBy(region).length === 1 && [...region.behaviors].length === 0 && !region.getFlag(MODULE_ID, SCENE_LINK_FLAG);

/**
 * The hexes a Region is fitted to: those it holds, or where it is too small to hold a centre the one under its middle.
 * @param {HexScene} scene
 * @param {Region} region
 * @returns {string[]}
 */
function hexesFor(scene, region) {
  const held = [...keysOf(region, scene)];
  const map = scene.dimensions?.sceneRect;
  if (held.length || isPlainCells(region) || !map) return held;
  const { x, y, width, height } = region.bounds;
  const middle = { x: x + width / 2, y: y + height / 2 };
  const onMap = middle.x >= map.x && middle.x < map.x + map.width && middle.y >= map.y && middle.y < map.y + map.height;
  return onMap ? [hexKeyOf(scene.grid.getOffset(middle))] : [];
}

/**
 * What a Region just written does to the shapes on its scene: its own as the
 * hexes it counts for, and those hexes out of the Regions beneath it. A locked
 * Region, as an import draws, takes none from another.
 * @param {HexScene} scene
 * @param {Region} region
 * @returns {{fitted: Fitted[], cut: Array<{name: string, count: number, left: number}>, shared: string[]}} `shared` names the Regions it overlaps and cannot cut
 */
function fitPlan(scene, region) {
  /** @type {ReturnType<typeof fitPlan>} */
  const plan = { fitted: [], cut: [], shared: [] };
  const said = saidBy(region);
  const mine = new Set(said.length ? hexesFor(scene, region) : []);
  if (!mine.size) return plan;
  if (!isPlainCells(region)) plan.fitted.push({ id: region.id, shapes: hexShapes([...mine]) });
  if (region.locked) return plan;
  /** @type {Set<Region>} */
  const others = new Set();
  for (const { key } of said) for (const other of /** @type {Region[]} */ (layerRegionsOf(scene, key))) if (other.id !== region.id) others.add(other);
  for (const other of others) {
    const theirs = [...keysOf(other, scene)];
    const kept = theirs.filter((key) => !mine.has(key));
    if (kept.length === theirs.length) continue;
    if (saysOnlyThat(other)) {
      plan.fitted.push({ id: other.id, shapes: hexShapes(kept) });
      plan.cut.push({ name: other.name, count: theirs.length - kept.length, left: kept.length });
    } else plan.shared.push(other.name);
  }
  return plan;
}

/** Say which Regions lost hexes to this one, and which it could not take them from. */
function tell(/** @type {string} */ name, /** @type {ReturnType<typeof fitPlan>} */ { cut, shared }) {
  const lines = cut.map(({ name: from, count, left }) => loc(left ? "terrain.tookFrom" : "terrain.tookAll", { name, from, count }));
  if (shared.length) lines.push(loc("terrain.overlaps", { name, others: shared.join(", ") }));
  if (lines.length) notifyGuidance("info", lines.join(" "));
}

/** Fit a Region its own seat has just written. One clipped by walls or carried by a token keeps its shape. */
async function fit(/** @type {Region} */ region) {
  const scene = region.parent;
  if (!scene || !isHexScene(scene) || region.restriction?.enabled || region.attachment?.token) return;
  await serialized(scene, async () => {
    const plan = fitPlan(scene, region);
    if (plan.fitted.length) await sendRegionWrites(scene, { updates: plan.fitted.map(({ id, shapes }) => ({ _id: id, shapes })) });
    tell(region.name, plan);
  });
}

/** Whether a change to a Region touches its shape or a country it says. */
const concerns = (/** @type {{shapes?: unknown, flags?: Record<string, object>}} */ changes) =>
  "shapes" in changes || layerFields().some(({ flag }) => Object.hasOwn(changes.flags?.[MODULE_ID] ?? {}, flag));

/** Keep every country Region the shape it counts for. Call once, at init. */
export function installRegionFit() {
  const heard = (/** @type {unknown} */ region, /** @type {object} */ changes, /** @type {object} */ options, /** @type {string} */ userId) => {
    if (userId !== game.user.id || OWN_WRITE in options || !concerns(changes)) return;
    fit(/** @type {Region} */ (region)).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a Region was not fitted to its hexes`, error);
    });
  };
  Hooks.on("updateRegion", automated("automateRegionFit", heard));
  Hooks.on("createRegion", automated("automateRegionFit", (/** @type {unknown} */ region, /** @type {object} */ options, /** @type {string} */ userId) => {
    heard(region, { shapes: true }, options, userId);
  }));
}
