// @ts-check
/**
 * Which place a map region or a scene is, and the region or scene a place is drawn on.
 */
import { MODULE_ID } from "./constants.mjs";
import { LOCATION_TYPE, SCENE_LINK_FLAG } from "./place-kind.mjs";
import { docOf } from "./util.mjs";

/**
 * The place a scene is, or null.
 * @param {*} scene
 */
export function locationOfScene(scene) {
  const uuid = scene?.getFlag?.(MODULE_ID, SCENE_LINK_FLAG);
  if (!uuid) return null;
  const actor = game.actors?.get(/** @type {*} */ (String(uuid).split(".", 2)[1])) ?? null;
  return /** @type {*} */ (actor?.type) === LOCATION_TYPE ? actor : null;
}

/**
 * The scene a place is, or null. Reads the mirror, verifies against the flag.
 * @param {*} location
 */
export function sceneOfLocation(location) {
  const uuid = location?.system?.sceneUuid;
  if (!uuid) return null;
  const scene = docOf(uuid);
  if (scene?.documentName !== "Scene") return null;
  // A mirror that the scene no longer agrees with is stale — trust the flag.
  return /** @type {*} */ (scene.getFlag)(MODULE_ID, SCENE_LINK_FLAG) === location.uuid ? scene : null;
}

/**
 * The place a scene Region is, or null.
 *
 * The same flag the scene carries, at the Region's grain: the place mirrors it
 * in `system.regionUuid`. The Region's flag is authoritative; the mirror is
 * repaired from it whenever the two disagree.
 * @param {*} region
 */
export function locationOfRegion(region) {
  const uuid = region?.getFlag?.(MODULE_ID, SCENE_LINK_FLAG);
  if (!uuid) return null;
  const actor = game.actors?.get(/** @type {*} */ (String(uuid).split(".", 2)[1])) ?? null;
  return /** @type {*} */ (actor?.type) === LOCATION_TYPE ? actor : null;
}

/** @typedef {{id: string, uuid: string, parent: Scene.Implementation | null, levels: Set<string>, polygonTree?: never, testPoint: (point: {x: number, y: number, elevation: number}) => boolean}} PlaceRegion a Region a place is drawn as */

/**
 * The Region a place is on one scene, or null: the one it points at, else the one that names it where a second map draws it too.
 * @param {unknown} location
 * @param {unknown} scene
 * @returns {PlaceRegion | null}
 */
export function regionOnScene(location, scene) {
  const region = /** @type {PlaceRegion | null} */ (/** @type {unknown} */ (regionOfLocation(location)));
  if (!region || !scene) return null;
  const { regions } = /** @type {{regions: Iterable<PlaceRegion>}} */ (scene);
  const { uuid } = /** @type {{uuid: string}} */ (location);
  const mine = [...regions].filter((r) => locationOfRegion(r)?.uuid === uuid);
  return mine.find((r) => r === region) ?? mine[0] ?? null;
}

/**
 * The Region a place is, or null. Reads the mirror, verifies against the flag.
 * @param {*} location
 */
export function regionOfLocation(location) {
  const uuid = location?.system?.regionUuid;
  if (!uuid) return null;
  const region = docOf(uuid);
  if (region?.documentName !== "Region") return null;
  return /** @type {*} */ (region.getFlag)(MODULE_ID, SCENE_LINK_FLAG) === location.uuid ? region : null;
}
