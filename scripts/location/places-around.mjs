/* global game */
/**
 * "Which places hold this point": the places whose AREA the point is in. A
 * place's area is the first of these that exists for it on the scene asked
 * about: its linked Region, its own token's footprint (`here.mjs`), or its
 * linked map. A place with a Region is therefore held by that Region and by
 * nothing else of its, even when a token of it also stands on the scene. A
 * place that is only a pin inside another's Region is a part of that room, so
 * within reach of the pin it is the closer of the two; a party's camp is no part
 * of the room it stands in. Of two Regions that both hold the point, the smaller is the closer.
 *
 * Reads only through the location feature's own readers (`scene-link.mjs`,
 * `here.mjs`), so what "the place's Region" or "the place's token" means is
 * decided once, there.
 */
import { MODULE_ID, PARTY_CAMP_FLAG } from "../formation/constants.mjs";
import { regionArea } from "../lib/regions.mjs";
import { tokenCentre } from "../lib/token-centre.mjs";
import { LOCATION_TYPE } from "./constants.mjs";
import { placeReachesSpot, placeStandsOn, placeStandsWithin } from "./here.mjs";
import { regionOfLocation, regionOnScene, sceneOfLocation } from "./scene-link.mjs";

/** The areas, most specific first. */
const SPECIFICITY = ["region", "token", "map"];

/** `{scene, point, elevation, level?}` for a token document or a bare `{x, y, elevation?}` point; null for anything else. */
function spotOf(subject, scene) {
  if (!scene || !subject) return null;
  if (typeof subject.parent === "object" && subject.parent !== null && "width" in subject) {
    return { scene, point: tokenCentre(subject, scene, subject._source ?? subject), elevation: subject.elevation ?? 0, level: subject.level ?? "" };
  }
  const x = Number(subject.x);
  const y = Number(subject.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { scene, point: { x, y }, elevation: Number(subject.elevation) || 0 } : null;
}

/**
 * Which of a place's areas holds the spot (`region`, `token` or `map`), or null.
 * @param {Actor.Implementation} place
 * @param {{scene: Scene.Implementation, point: {x: number, y: number}, elevation: number, level?: string}} spot
 */
function areaHolding(place, spot) {
  if (regionOfLocation(place)) {
    const { scene, point, elevation, level } = spot;
    const region = regionOnScene(place, scene);
    if (!region || (level && region.levels.size && !region.levels.has(level))) return null;
    return region.testPoint({ ...point, elevation }) ? "region" : null;
  }
  // The Judge's seat knows the pins an import leaves hidden from the players; a player's seat names none of them.
  const unseen = game.user.isGM;
  if (placeStandsOn(spot.scene, place, unseen)) return placeReachesSpot(place, spot, unseen) ? "token" : null;
  return sceneOfLocation(place) === spot.scene ? "map" : null;
}

/**
 * The places whose area holds a point of a scene, the most specific area first
 * (a pin standing inside every Region that holds the point, a Region, the smaller first, any other token's footprint, then a whole map) and in the world's actor
 * order within each, so a caller taking the first takes the closest place.
 * @param {TokenDocument|{x: number, y: number, elevation?: number}} subject a token (its centre) or a point in scene pixels
 * @param {Scene} scene
 * @returns {Array<{place: Actor, area: "region"|"token"|"map"}>} each place once, with the area that holds the point
 */
export function placesAround(subject, scene) {
  const spot = spotOf(subject, scene);
  if (!spot) return [];
  const out = [];
  for (const place of game.actors.filter((a) => a.type === LOCATION_TYPE)) {
    const area = areaHolding(place, spot);
    if (area) out.push({ place, area });
  }
  const regions = out.filter((held) => held.area === "region").map((held) => regionOnScene(held.place, scene));
  const inner = new Set(regions.length ? out.filter((held) => held.area === "token" && !held.place.getFlag(MODULE_ID, PARTY_CAMP_FLAG) && placeStandsWithin(held.place, spot, regions, game.user.isGM)) : []);
  const rank = (/** @type {typeof out[number]} */ held) => (inner.has(held) ? -1 : SPECIFICITY.indexOf(held.area));
  const size = (/** @type {typeof out[number]} */ held) => (held.area === "region" ? regionArea(regionOnScene(held.place, scene)) : 0);
  return out.sort((a, b) => rank(a) - rank(b) || size(a) - size(b));
}
