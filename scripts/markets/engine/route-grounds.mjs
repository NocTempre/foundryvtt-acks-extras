// @ts-check
/**
 * The way of a trade route on its map: the line it takes, the ground or water
 * it crosses piece by piece, and what the Judge wrote over that on the route.
 */
import { countryAt } from "../../battlemap/country.mjs";
import { COUNTRY_DEFAULTS } from "../../formation/travel-state.mjs";
import { pointSegmentDistance } from "../../lib/wall-geometry.mjs";
import { stretchesOf, tenth, WATER } from "../rules/caravan-trip.mjs";
import { lineLength, pointAt } from "../rules/route-line.mjs";
import { laidWay, milesOnce, turned, wayRows } from "../rules/route-way.mjs";
import { mapsOf, straightWay } from "./route-ways.mjs";
import { changeTradeRoute } from "./trade-routes.mjs";

/**
 * @typedef {import("../rules/caravan-trip.mjs").Ground} Ground
 * @typedef {import("../rules/caravan-trip.mjs").Stretch} Stretch
 * @typedef {import("../rules/route-way.mjs").StretchEdit} StretchEdit
 * @typedef {import("../rules/route-way.mjs").WayRow} WayRow
 * @typedef {import("../rules/route-line.mjs").Point} Point
 * @typedef {import("./trade-routes.mjs").Route} Route
 * @typedef {import("./route-ways.mjs").WaterLine} WaterLine
 * @typedef {{scene: Scene | null, points: Point[], miles: number | null, drawn: boolean, lines: WaterLine[]}} RouteWay `miles` are the map's, `lines` the water it follows
 */

const HALF = 0.5;
/** How finely the ground under a way is read, in parts of a cell, and the most readings of one way. */
const READING = Object.freeze({ perCell: 4, most: 400 });

/** @type {(way: {points: Point[]}, share: number) => Point | null} the point a share of the way along */
export const pointOn = ({ points }, share) => (points.length ? pointAt(points, lineLength(points) * Math.min(1, Math.max(0, share))) : null);

/** @type {(route: Route) => RouteWay} the way from the market that holds a route to its other */
export function wayOf({ owner, other, water }) {
  const maps = other ? mapsOf(owner, other, { legs: false }) : [];
  const map = maps.find(({ ways }) => ways.some((way) => way.water === water)) ?? maps[0];
  if (!map) return { scene: null, points: [], miles: null, drawn: false, lines: [] };
  const { points, miles, drawn, lines = [] } = map.ways.find((way) => way.water === water) ?? straightWay(map.scene, map.ends, water);
  return { scene: map.scene, points, miles, drawn, lines };
}

/** @type {(lines: WaterLine[], at: Point, next: Point) => Ground} the water at a point of a way, and how it runs for one going on to the next */
function waterAt(lines, at, next) {
  const { road } = COUNTRY_DEFAULTS;
  const [first, ...rest] = lines.map((line) => ({ ...line, off: pointSegmentDistance(at.x, at.y, line.c) }));
  if (!first) return { ground: WATER, road };
  const { c: [x1, y1, x2, y2], water: { name, depth, current, flow } } = rest.reduce((near, line) => (line.off < near.off ? line : near), first);
  const along = (next.x - at.x) * (x2 - x1) + (next.y - at.y) * (y2 - y1) >= 0;
  return { ground: WATER, road, name, depth, current, flow: flow && ((flow === "along") === along ? "on" : "back") };
}

/** The ground a way crosses, piece by piece, from the map alone, its pieces whole on the miles given; open ground where no map says. */
function readWay(/** @type {Route} */ { miles, water }, /** @type {RouteWay} */ way) {
  const { ground, road } = COUNTRY_DEFAULTS;
  const { scene, lines } = way;
  if (!scene || (water && !lines.length)) return stretchesOf([{ ground: water ? WATER : ground, road }], miles);
  const { size } = /** @type {{size: number}} */ (/** @type {unknown} */ (scene.grid));
  const count = Math.min(READING.most, Math.max(1, Math.ceil((lineLength(way.points) / size) * READING.perCell)));
  const at = (/** @type {number} */ step) => /** @type {Point} */ (pointOn(way, step / count));
  return stretchesOf(Array.from({ length: count }, (_, step) => {
    if (water) return waterAt(lines, at(step + HALF), at(step + 1));
    const read = countryAt(scene, at(step + HALF));
    return { ground: read.ground ?? ground, road: read.road ?? road };
  }), miles);
}

/**
 * A route's way as it stands, with the Judge's figures over the map's.
 * @param {Route} route
 * @returns {{way: RouteWay, rows: WayRow[], stretches: Stretch[]}} `rows` one for each kind of ground, `stretches` the pieces in their order
 */
export function groundsOf(route) {
  const way = wayOf(route);
  // Typed miles are shared out over the map's own pieces: pieces rounded on another length would shift with each figure typed.
  const typed = route.stretches.some(({ miles }) => miles !== null);
  const read = readWay(typed && way.miles !== null && way.miles > 0 ? { ...route, miles: way.miles } : route, way);
  const rows = wayRows(read, route.miles, route.stretches);
  return { way, rows, stretches: laidWay(read, rows) };
}

/** @type {(route: Route, from: string) => ReturnType<typeof groundsOf>} the same as one meets it who sets out from a market of the route */
export function groundsFrom(route, from) {
  const held = groundsOf(route);
  if (route.other?.uuid !== from) return held;
  return { ...held, way: { ...held.way, points: held.way.points.toReversed() }, stretches: held.stretches.toReversed().map((piece) => ({ ...piece, flow: turned(piece.flow) })) };
}

const BLANK = /** @type {const} */ ({ ground: null, road: null, miles: null, depth: null, current: null, flow: null });
const FIGURES = /** @type {(keyof typeof BLANK)[]} */ (Object.keys(BLANK));

/**
 * Write a figure over what the map says of one kind of ground on a route's way, null for the map's again.
 * @param {Route} route
 * @param {StretchEdit} said
 * @returns {ReturnType<typeof changeTradeRoute>}
 */
export const setStretch = (route, said) => changeTradeRoute(route.id, (held) => stretched(held, said));

/** @type {(route: Route, said: StretchEdit) => import("./trade-routes.mjs").RouteChange} what a typed figure changes on a route */
function stretched(route, said) {
  const { way, rows } = groundsOf(route);
  const held = route.stretches.find(({ key }) => key === said.key);
  const row = { ...BLANK, ...held, ...said };
  const stretches = [...route.stretches.filter(({ key }) => key !== said.key), ...(FIGURES.some((figure) => row[figure] !== null) ? [row] : [])];
  if (said.miles === undefined) return { stretches };
  const miles = tenth(milesOnce(rows, { key: said.key, miles: said.miles, whole: route.miles, mapped: way.miles ?? route.miles }));
  // The map's own miles are nobody's once no kind of ground is typed.
  const typed = !way.drawn || miles !== way.miles || stretches.some((one) => one.miles !== null);
  return { stretches, miles, typed };
}
