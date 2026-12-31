// @ts-check
/**
 * Whether a scene holds a district, a market or a dungeon level.
 */
import { MODULE_ID } from "./constants.mjs";
import { SCENE_PART_FLAG } from "./place-kind.mjs";

/** The district behaviour's sub-type id. */
export const DISTRICT_TYPE = `${MODULE_ID}.district`;

/**
 * Whether any shown region of a scene carries an enabled district behaviour — the
 * map itself says it is a settlement, wherever the party stands on it.
 * @param {*} scene
 */
export function sceneHasDistrict(scene) {
  for (const region of scene?.regions ?? []) {
    if (!region.hidden && region.behaviors?.some((/** @type {*} */ b) => b.type === DISTRICT_TYPE && !b.disabled)) return true;
  }
  return false;
}

/**
 * Whether an enabled Encounter Zone of a scene states which dungeon level it is.
 * @param {unknown} drawn
 */
export function sceneHasDungeonLevel(drawn) {
  const { regions = [] } = /** @type {{regions?: Iterable<{behaviors?: Iterable<{type: string, disabled?: boolean, system?: {dungeonLevel?: number}}>}>}} */ (drawn ?? {});
  return [...regions].some(({ behaviors = [] }) => [...behaviors].some(({ type, disabled, system }) => type === `${MODULE_ID}.encounterZone` && !disabled && (system?.dungeonLevel ?? 0) > 0));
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
