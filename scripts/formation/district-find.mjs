/**
 * Finding a district — the readers that need no Foundry class at load.
 *
 * The district behaviour itself (`district-zone.mjs`) extends a core class
 * and so can only be loaded inside Foundry; the two questions everything
 * else asks about districts — which one the party stands in, which one is
 * drawn over a point — are geometry over `lib/regions.mjs` and are kept here, so
 * the travel engine and the hunt feed can import them without dragging the
 * class along.
 */
import { MODULE_ID } from "./constants.mjs";
import { findZone } from "./zones.mjs";
import { regionsAt } from "../lib/regions.mjs";
import { SCENE_PART_FLAG } from "../location/constants.mjs";

/** The district behaviour's sub-type id. */
export const DISTRICT_TYPE = `${MODULE_ID}.district`;

/**
 * The district the party token currently stands in, if any.
 * @returns {{region: RegionDocument, behavior: RegionBehavior}|null}
 */
export function findDistrict(formation) {
  return findZone(formation, DISTRICT_TYPE);
}

/**
 * The district drawn over a point of a scene, if any — the far end of a walk
 * to a point of interest is asked this way.
 * @returns {{region: RegionDocument, behavior: RegionBehavior}|null}
 */
export function districtAt(scene, point, elevation = 0, level) {
  return regionsAt(scene, point, { elevation, level }, DISTRICT_TYPE)[0] ?? null;
}

/**
 * Whether any shown region of a scene carries an enabled district behaviour — the
 * map itself says it is a settlement, wherever the party stands on it.
 */
export function sceneHasDistrict(scene) {
  for (const region of scene?.regions ?? []) {
    if (!region.hidden && region.behaviors?.some((b) => b.type === DISTRICT_TYPE && !b.disabled)) return true;
  }
  return false;
}

/**
 * Whether the place a scene is a map of has a market of its own. A building
 * inside a city is a place with none, whatever city stands round it, and a
 * scene that is one part of its place (`SCENE_PART_FLAG`) is not its map.
 * @param {unknown} drawn
 */
export function sceneHasMarket(drawn) {
  const scene = /** @type {{getFlag?: (scope: string, key: string) => unknown} | null | undefined} */ (drawn);
  if (!scene || scene.getFlag?.(MODULE_ID, SCENE_PART_FLAG)) return false;
  const { acksExtras } = /** @type {{acksExtras?: {location?: {scenes?: {locationOfScene?: (scene: object) => {system?: {hasMarket?: boolean}} | null}}}}} */ (/** @type {unknown} */ (globalThis));
  return Boolean(acksExtras?.location?.scenes?.locationOfScene?.(scene)?.system?.hasMarket);
}
