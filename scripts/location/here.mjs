/* global game */
/**
 * "Under" and "on the ground": reaching a place through its own TOKEN rather
 * than through a scene link.
 *
 * `scene-link.mjs` answers "is this whole map a place"; this file answers
 * whether a place's own token stands where a character is, in a scene that is
 * not itself linked.
 *
 * `placeReachesSpot` answers about ONE named place (what a gate asks);
 * `placeUnderParty` answers "which place, if any" (what a display asks). Both
 * walk the same tokens through the same two tests. Every test is of a token's
 * FOOTPRINT in scene pixels, padded by the scene's own square, never a radius.
 *
 * A SPOT is `{scene, point, elevation}`, as `partyPoint` (formation/zones.mjs)
 * returns it.
 * See docs/location/DECISIONS.md, "Deposit reach asks one question of one subject".
 */
import { LOCATION_TYPE } from "./constants.mjs";
import { partyPoint } from "../formation/zones.mjs";
import { isDeployed } from "../lib/place.mjs";
import { isGroundPile } from "../lib/place-kind.mjs";
import { settled, tokenCentre, tokenSize } from "../lib/token-centre.mjs";

/**
 * Does this token's actor stand on the map AS a place: a location, or a
 * provider deployed as one (a circled wagon, a moored ship)? The one question
 * points of interest, the place under the party and the walk to a place ask.
 * A ground pile's token is not one: filed as a place, it would take a deployed
 * wagon in under it and be offered as somewhere to walk to. Reach to the pile
 * itself matches on its token's actor id (`placeTokensOn`) and is unaffected.
 */
export const standsAsPlace = (actor) => !isGroundPile(actor) && (actor?.type === LOCATION_TYPE || isDeployed(actor));

/**
 * Is this point within reach of this token's footprint? The footprint is the
 * token's own pixel size (`tokenSize`, which counts a hex token's cells as the
 * grid lays them), padded by one grid square on every side; rotation is not
 * applied.
 */
function footprintReaches(token, point, scene) {
  const pad = scene.grid.size;
  const { w, h } = tokenSize(token, scene);
  const { x, y } = settled(token);
  const x0 = x - pad;
  const y0 = y - pad;
  const x1 = x + w + pad;
  const y1 = y + h + pad;
  return point.x >= x0 && point.x <= x1 && point.y >= y0 && point.y <= y1;
}

/**
 * Are these two elevations the same floor? The band is the scene's own
 * `grid.distance`; a scene declaring none compares exactly.
 */
function sameFloor(a, b, scene) {
  const band = Number(scene?.grid?.distance) || 0;
  return Math.abs((a ?? 0) - (b ?? 0)) <= band;
}

/**
 * The visible place tokens on a scene: every place's (`standsAsPlace`), or one
 * named place's.
 *
 * A named place is matched by its BASE actor id (`token.actorId`), never
 * through `token.actor`, whose uuid on an unlinked token is never the world
 * actor's. A GM-hidden token is skipped unless `unseen` asks for those too.
 */
function* placeTokensOn(scene, place = null, unseen = false) {
  for (const token of scene?.tokens ?? []) {
    if (token.hidden && !unseen) continue;
    if (place ? token.actorId !== place.id : !standsAsPlace(token.actor)) continue;
    yield token;
  }
}

/** @typedef {{scene: Scene.Implementation, point: {x: number, y: number}, elevation: number}} Spot */

/**
 * The tokens of one place that stand within reach of a spot, on its floor.
 * @param {Actor.Implementation|null} place
 * @param {Spot|null} spot
 * @param {boolean} unseen
 * @returns {TokenDocument.Implementation[]}
 */
function tokensReaching(place, spot, unseen) {
  if (!place || !spot?.scene) return [];
  const { scene, point, elevation } = spot;
  const standing = /** @type {TokenDocument.Implementation[]} */ ([...placeTokensOn(scene, /** @type {never} */ (place), unseen)]);
  return standing.filter((token) => sameFloor(token.elevation, elevation, scene) && footprintReaches(token, point, scene));
}

/**
 * Does a token of THIS place stand within reach of this spot?
 *
 * The predicate a reach gate asks; `placeUnderParty` answers with whichever
 * place it meets first and cannot stand in for it.
 *
 * @param {Actor.Implementation} place the location actor
 * @param {Spot} spot
 * @param {boolean} [unseen] count a GM-hidden token too
 * @returns {boolean}
 */
export function placeReachesSpot(place, spot, unseen = false) {
  return tokensReaching(place, spot, unseen).length > 0;
}

/**
 * Whether a token of this place within reach of the spot stands with its centre in every one of these Regions.
 * @param {Actor.Implementation} place
 * @param {Spot} spot
 * @param {RegionDocument.Implementation[]} regions
 * @param {boolean} [unseen]
 * @returns {boolean}
 */
export function placeStandsWithin(place, spot, regions, unseen = false) {
  return tokensReaching(place, spot, unseen).some((token) => {
    const at = { ...tokenCentre(token, spot.scene, settled(token)), elevation: token.elevation ?? 0 };
    return regions.every((region) => region.testPoint(at));
  });
}

/**
 * The visible place tokens on a scene, as documents — the points of interest
 * a walk can be made to, and the count the settlement board decides by.
 */
export function placesOnScene(scene) {
  return [...placeTokensOn(scene)];
}

/** Does this place have a visible token anywhere on this scene, or a hidden one where `unseen` counts those? */
export function placeStandsOn(scene, place, unseen = false) {
  for (const _token of placeTokensOn(scene, place, unseen)) return true;
  return false;
}

/**
 * The place actor — a location, or a vehicle deployed as a place — whose own
 * token the party is standing at, or null.
 *
 * The WORLD actor, resolved from the token's base id. Where two place tokens
 * both reach the party, the scene's token order decides which is named; a
 * caller asking about one particular place uses `placeReachesSpot`.
 *
 * @returns {Actor|null}
 */
export function placeUnderParty(formation) {
  const at = partyPoint(formation);
  if (!at) return null;
  // A location outranks a deployed vehicle beside it.
  let deployed = null;
  for (const token of placeTokensOn(at.scene)) {
    if (!sameFloor(token.elevation, at.elevation, at.scene)) continue;
    if (!footprintReaches(token, at.point, at.scene)) continue;
    const place = game.actors?.get(token.actorId) ?? null;
    if (place?.type === LOCATION_TYPE) return place;
    deployed ??= place;
  }
  return deployed;
}
