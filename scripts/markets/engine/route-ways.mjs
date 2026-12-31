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
import { markets, openMarkets } from "./trade-routes.mjs";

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
 * Where a place stands on a map, at its first token there.
 * @param {Scene} scene
 * @param {Place} place
 * @returns {Marker | null}
 */
export function markerOf(scene, place) {
  const token = tokensOf(scene).find(({ actorId }) => actorId === /** @type {{id?: string | null}} */ (place).id);
  return token ? { place, point: centreOf(token, scene) } : null;
}

/**
 * Every market with a token on a map. A place that holds none, a lair or a ruin, parts no route.
 * @param {Scene} scene
 * @returns {Marker[]}
 */
export const markersOn = (scene) => openMarkets().flatMap((place) => markerOf(scene, place) ?? []);

/** @type {(scene: Scene) => number} how far off a line a market still stands at its end: a cell, as a party does */
const reachOn = (scene) => /** @type {{size: number}} */ (/** @type {unknown} */ (scene.grid)).size;

/** How many cells off the water a port may stand: its shore can be drawn in the next cell. */
const PORT = 1.5;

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

/** @type {(graph: ReturnType<typeof waterGraph>, from: Marker, to: Marker, reach: number) => {walk: NonNullable<Walk>, points: Point[]} | null} the line between two places on a network, each close enough to it */
function lineOn(graph, from, to, reach) {
  const walk = walkOn(graph, from.point, to.point, reach);
  return walk && Math.max(walk.offRoadFrom, walk.offRoadTo) <= reach ? { walk, points: [from.point, ...walk.points, to.point] } : null;
}

/** How much shorter, in pixels, the way to a market passed is than the whole: more than rounding makes of one line read from both ends. */
const SHORTER = 0.5;

/**
 * One way between two markets on a map, or null where none is drawn.
 * Two markets side by side can each stand on the line to the other's, so one is passed only where the ways to it from both
 * ends are shorter than the whole: a way's legs, their legs and so on always come to an end.
 * @param {Scene} scene
 * @param {[Marker, Marker]} ends
 * @param {{water: boolean, markers?: Marker[]}} o
 * @returns {Way | null}
 */
export function drawnWay(scene, [from, to], { water, markers = markersOn(scene) }) {
  const reach = reachOn(scene) * (water ? PORT : 1);
  const graph = water ? waterGraph(scene) : roadGraph(scene);
  const line = lineOn(graph, from, to, reach);
  const milesPerPixel = /** @type {number} */ (sceneFeetPerPixel(scene)) / DISTANCE_UNITS.mi.feet;
  if (!line || !milesPerPixel) return null;
  const { walk, points } = line;
  const whole = lineLength(points);
  const shorter = (/** @type {Marker} */ passed) => [from, to].every((end) => lineLength(lineOn(graph, end, passed, reach)?.points ?? points) < whole - SHORTER);
  const others = markers.filter(({ place }) => place.uuid !== from.place.uuid && place.uuid !== to.place.uuid);
  const stops = [{ place: from, at: 0, off: 0 }, ...placesOn(points, others, { off: reach, end: reachOn(scene) / 2 }).filter(({ place }) => shorter(place)), { place: to, at: whole, off: 0 }];
  return {
    water, drawn: true, points, miles: Math.round(whole * milesPerPixel),
    surfaces: [...new Set(walk.edges.map((edge) => /** @type {{road?: {surface?: string}} | undefined} */ (graph.edges[edge]?.meta)?.road?.surface ?? "").filter(Boolean))],
    lines: water ? /** @type {WaterLine[]} */ (/** @type {unknown} */ (walk.edges.flatMap((edge) => [graph.edges[edge]?.meta ?? []].flat()))) : [],
    legs: stops.slice(1).map((stop, i) => {
      const before = stops[i] ?? stop;
      // A market beside the line is reached from it, as on the way that ends there.
      const beside = Math.round((before.off + stop.off) * milesPerPixel);
      return { from: before.place.place, to: stop.place.place, points: pieceOf(points, before.at, stop.at), miles: Math.round(stop.at * milesPerPixel) - Math.round(before.at * milesPerPixel) + beside };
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
    const [one, two] = [from, to].map(({ uuid }) => {
      const place = places.find((held) => held.uuid === uuid);
      return place ? markerOf(scene, place) : null;
    });
    if (!one || !two) return [];
    const ends = /** @type {[Marker, Marker]} */ ([one, two]);
    return [{ scene, ends, ways: [false, true].flatMap((water) => drawnWay(scene, ends, { water, ...(legs ? {} : { markers: [] }) }) ?? []) }];
  }).sort((a, b) => Number(b.ways.length > 0) - Number(a.ways.length > 0));
}
