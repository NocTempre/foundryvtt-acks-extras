// @ts-check
/**
 * The ways between two markets on a map they share: along the drawn roads,
 * along the water a boat can follow, and the markets a way passes through.
 */
import { DISTANCE_UNITS, sceneFeetPerPixel } from "../../lib/distance-units.mjs";
import { pathLengthAlong } from "../../lib/wall-geometry.mjs";
import { journeyMilesBetween } from "../../formation/journey.mjs";
import { tokenCentre } from "../../lib/token-centre.mjs";
import { roadGraph } from "../../battlemap/roads.mjs";
import { waterGraph } from "../../battlemap/water.mjs";
import { lineLength, pieceOf, placesOn } from "../rules/route-line.mjs";
import { markets } from "./trade-routes.mjs";

/**
 * @typedef {import("./trade-routes.mjs").Place} Place
 * @typedef {import("../rules/route-line.mjs").Point} Point
 * @typedef {{place: Place, point: Point}} Marker a market where it stands on one map
 * @typedef {{from: Place, to: Place, points: Point[], miles: number}} Leg
 * @typedef {{c: [number, number, number, number], water: {name: string, depth: number | null, current: string, flow: string}}} WaterLine a drawn piece of water
 * @typedef {{water: boolean, drawn: boolean, points: Point[], miles: number, surfaces: string[], legs: Leg[], lines?: WaterLine[]}} Way `legs` part at each market the way passes; a way not drawn is the straight line; `lines` are the water a boat follows on it
 */

/** @typedef {{actorId: string | null}} Token */

/** @type {(scene: Scene) => Token[]} */
const tokensOf = (scene) => /** @type {Token[]} */ (/** @type {unknown} */ ([...scene.tokens]));

/** @type {(token: Token, scene: Scene) => Point} */
const centreOf = (token, scene) => tokenCentre(/** @type {never} */ (token), scene);

/**
 * Every market with a token on a map, each at its first.
 * @param {Scene} scene
 * @returns {Marker[]}
 */
export function markersOn(scene) {
  const tokens = new Map(tokensOf(scene).toReversed().map((token) => [token.actorId, token]));
  return markets().flatMap((place) => {
    const token = tokens.get(/** @type {{id?: string}} */ (place).id ?? "");
    return token ? [{ place, point: centreOf(token, scene) }] : [];
  });
}

/** @type {(scene: Scene) => number} how far off a line a market still stands at its end: a cell, as a party does */
const reachOn = (scene) => /** @type {{size: number}} */ (/** @type {unknown} */ (scene.grid)).size;

/** @typedef {ReturnType<typeof pathLengthAlong>} Walk */

/**
 * The walks already measured on a network, by where they start and end; a network is built anew when a line on it changes.
 * @type {WeakMap<object, Map<string, Walk>>}
 */
const walks = new WeakMap();

/** @type {(graph: ReturnType<typeof waterGraph>, from: Point, to: Point, reach: number) => Walk} */
function walkOn(graph, from, to, reach) {
  /** @type {Map<string, Walk>} */
  const held = walks.get(graph) ?? new Map();
  walks.set(graph, held);
  const key = [from.x, from.y, to.x, to.y].join(" ");
  if (!held.has(key)) held.set(key, graph.edges.length ? pathLengthAlong(graph, { from, to, reach }) : null);
  return held.get(key) ?? null;
}

/**
 * One way between two markets on a map, or null where none is drawn.
 * @param {Scene} scene
 * @param {[Marker, Marker]} ends
 * @param {{water: boolean, markers?: Marker[]}} o
 * @returns {Way | null}
 */
export function drawnWay(scene, [from, to], { water, markers = markersOn(scene) }) {
  const reach = reachOn(scene);
  const graph = water ? waterGraph(scene) : roadGraph(scene);
  const walk = walkOn(graph, from.point, to.point, reach);
  const milesPerPixel = /** @type {number} */ (sceneFeetPerPixel(scene)) / DISTANCE_UNITS.mi.feet;
  if (!walk || !milesPerPixel || Math.max(walk.offRoadFrom, walk.offRoadTo) > reach) return null;
  const points = [from.point, ...walk.points, to.point];
  const others = markers.filter(({ place }) => place.uuid !== from.place.uuid && place.uuid !== to.place.uuid);
  const stops = [{ place: from, at: 0 }, ...placesOn(points, others, reach / 2), { place: to, at: lineLength(points) }];
  return {
    water, drawn: true, points, miles: Math.round(lineLength(points) * milesPerPixel),
    surfaces: [...new Set(walk.edges.map((edge) => /** @type {{road?: {surface?: string}} | undefined} */ (graph.edges[edge]?.meta)?.road?.surface ?? "").filter(Boolean))],
    lines: water ? /** @type {WaterLine[]} */ (/** @type {unknown} */ (walk.edges.flatMap((edge) => [graph.edges[edge]?.meta ?? []].flat()))) : [],
    legs: stops.slice(1).map((stop, i) => {
      const before = stops[i] ?? stop;
      return { from: before.place.place, to: stop.place.place, points: pieceOf(points, before.at, stop.at), miles: Math.round(stop.at * milesPerPixel) - Math.round(before.at * milesPerPixel) };
    }),
  };
}

/**
 * The straight line between two markets, for a pair no way is drawn between.
 * @param {Scene} scene
 * @param {[Marker, Marker]} ends
 * @param {boolean} water
 * @returns {Way}
 */
export function straightWay(scene, [from, to], water) {
  const points = [from.point, to.point];
  const miles = Math.round(journeyMilesBetween(scene, from.point, to.point));
  return { water, drawn: false, points, miles, surfaces: [], legs: [{ from: from.place, to: to.place, points, miles }] };
}

/** @type {() => Scene[]} every scene of the world */
export const worldScenes = () => /** @type {Scene[]} */ (/** @type {unknown} */ ([...game.scenes]));

/**
 * The maps two markets both stand on, one with a way drawn between them first.
 * @param {{uuid: string}} from
 * @param {{uuid: string}} to
 * @param {{legs?: boolean}} [options] `legs` false leaves out which markets a way passes
 * @returns {{scene: Scene, ends: [Marker, Marker], ways: Way[]}[]}
 */
export function mapsOf(from, to, { legs = true } = {}) {
  const places = markets().filter(({ uuid }) => uuid === from.uuid || uuid === to.uuid);
  return worldScenes().flatMap((scene) => {
    const tokens = tokensOf(scene);
    const [one, two] = [from, to].map(({ uuid }) => {
      const place = /** @type {(Place & {id?: string | null}) | undefined} */ (places.find((held) => held.uuid === uuid));
      const token = tokens.find(({ actorId }) => actorId === place?.id);
      return place && token ? { place, point: centreOf(token, scene) } : null;
    });
    if (!one || !two) return [];
    const ends = /** @type {[Marker, Marker]} */ ([one, two]);
    return [{ scene, ends, ways: [false, true].flatMap((water) => drawnWay(scene, ends, { water, ...(legs ? {} : { markers: [] }) }) ?? []) }];
  }).sort((a, b) => Number(b.ways.length > 0) - Number(a.ways.length > 0));
}
