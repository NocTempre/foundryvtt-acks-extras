// @ts-check
/**
 * Whether a spot or a place is in somebody's lair, read off the maps: the smallest
 * encounter zone over it that states it; one drawn over the whole map speaks for the
 * map, and with none nothing is stated. A place is where its own region is, then its
 * own map as a whole, then the zones around it, else its token, else the place it lies in.
 */
import { actorTokens, docOf } from "../lib/util.mjs";
import { lairSays, readLairGround } from "../lib/lair-ground.mjs";
import { parentUuidOf } from "../lib/place.mjs";
import { regionArea, regionRings, regionsAt } from "../lib/regions.mjs";
import { regionOfLocation, sceneOfLocation } from "../location/scene-link.mjs";
import { ENCOUNTER_ZONE_TYPE } from "./encounter-zone.mjs";
import { insidePoint } from "./zone-layers.mjs";
import { tokenPoint } from "./zones.mjs";

/** @typedef {import("../lib/lair-ground.mjs").LairSays} LairSays */
/** @typedef {import("../lib/lair-ground.mjs").Spot} Spot */

/** How much of a room or a map a zone covers to speak for the whole of it: an outline follows the drawing, not the pixel. */
const WHOLE = 0.9;

/** @typedef {{type: string, disabled: boolean, system: {lair?: unknown}}} Zone */

/**
 * What a region's own zones state, the first that states it.
 * @param {unknown} region
 * @returns {LairSays}
 */
function ownSays(region) {
  const { behaviors } = /** @type {{behaviors: Iterable<Zone>}} */ (region);
  for (const { type, disabled, system } of behaviors) {
    const says = type === ENCOUNTER_ZONE_TYPE && !disabled ? lairSays(system.lair) : "";
    if (says) return says;
  }
  return "";
}

/** The area of a region, whichever type names it. */
const areaOf = (/** @type {unknown} */ region) => regionArea(/** @type {never} */ (region));

/**
 * What the zones over a spot state, smallest first.
 * @param {Spot} spot
 * @param {number} [least] zones smaller than this are passed over
 * @returns {LairSays}
 */
function groundAt({ scene, point, elevation = 0, level }, least = 0) {
  const [zone] = regionsAt(/** @type {never} */ (scene), point, { elevation, level }, ENCOUNTER_ZONE_TYPE)
    .map(({ region }) => ({ area: areaOf(region), says: ownSays(region) }))
    .filter(({ area, says }) => says && area >= least)
    .toSorted((a, b) => a.area - b.area);
  return zone ? zone.says : "";
}

/**
 * What the zones drawn over a whole map state.
 * @param {Scene} scene
 * @returns {LairSays}
 */
function sceneSays(scene) {
  const { sceneX, sceneY, sceneWidth, sceneHeight } = scene.dimensions;
  return groundAt({ scene, point: { x: sceneX + sceneWidth / 2, y: sceneY + sceneHeight / 2 } }, sceneWidth * sceneHeight * WHOLE);
}

/**
 * What the zones around a place's own region state.
 * @param {RegionDocument} region
 * @returns {LairSays}
 */
function aroundSays(region) {
  const { parent: scene, elevation } = region;
  const [ring] = regionRings(/** @type {never} */ (region));
  const point = ring ? insidePoint(ring) : null;
  if (!scene || !point) return "";
  const [level] = /** @type {{levels: Iterable<string>}} */ (/** @type {unknown} */ (region)).levels;
  return groundAt({ scene, point, elevation: elevation.bottom ?? 0, level }, areaOf(region) * WHOLE);
}

/**
 * What the token a place stands on a map by states. The entry of a place in a compendium that is not loaded has none.
 * @param {Actor} place
 * @returns {LairSays}
 */
function tokenSays(place) {
  const [token] = actorTokens(place);
  const at = token ? tokenPoint(token) : null;
  return at ? groundAt(/** @type {Spot} */ (/** @type {unknown} */ (at))) : "";
}

/**
 * What a place's own ground states: its region, then its own map, then the zones around the region, else around its token.
 * @param {Actor} place
 * @returns {LairSays}
 */
function groundOfPlace(place) {
  const region = /** @type {RegionDocument | null} */ (regionOfLocation(place));
  const scene = /** @type {Scene | null} */ (sceneOfLocation(place));
  for (const says of [() => region && ownSays(region), () => scene && sceneSays(scene), () => region && aroundSays(region), () => tokenSays(place)]) {
    const said = says();
    if (said) return said;
  }
  return "";
}

/**
 * What the ground a place lies on states, asked of the places around it where its own is silent.
 * @param {unknown} given
 * @returns {LairSays}
 */
function placeSays(given) {
  const asked = new Set();
  let place = /** @type {Actor | null} */ (given);
  while (place && !asked.has(place)) {
    asked.add(place);
    const says = groundOfPlace(place);
    if (says) return says;
    place = /** @type {Actor | null} */ (docOf(/** @type {string | null} */ (parentUuidOf(place)) ?? ""));
  }
  return "";
}

/** Give the library its readers of the maps. Called once, at `ready`. */
export function installLairGround() {
  readLairGround({ at: (spot) => groundAt(spot), ofPlace: placeSays });
}
