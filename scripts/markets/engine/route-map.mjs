// @ts-check
/**
 * Every trade route as it lies on one map: a line along the drawn road or
 * water, a straight one where none is drawn, and beside each stretch the
 * traders whose steady routes run over it. The trade routes window and the
 * map mode draw the same answer.
 */
import { classNumeral } from "../../lib/figure-text.mjs";
import { lineLength, pointAt } from "../rules/route-line.mjs";
import { routeItems } from "./steady-routes.mjs";
import { markets } from "./trade-routes.mjs";
import { drawnWay, mapsOf, markerOf, markersOn, straightWay, worldScenes } from "./route-ways.mjs";

/**
 * @typedef {import("../rules/route-line.mjs").Point} Point
 * @typedef {import("./trade-routes.mjs").Place} Place
 * @typedef {import("./trade-routes.mjs").Route} Route
 * @typedef {import("./route-ways.mjs").Marker} Marker
 * @typedef {import("./steady-routes.mjs").RouteItem} RouteItem
 * @typedef {{uuid: string, name: string, img: string, items: Iterable<unknown>}} Trader
 * @typedef {{key: string, item: RouteItem, trader: Trader, ends: [Place, Place]}} Steady
 * @typedef {{key: string, ends: [Place, Place], water: boolean, miles: number, far: boolean, kept: boolean}} Drawn a route to lay on the map
 * @typedef {{key: string, points: Point[], water: boolean, drawn: boolean, far: boolean, kept: boolean, miles: number, picked: boolean, steady: boolean, middle: Point, unsaid?: boolean}} Line `unsaid` leaves its miles off the map
 * @typedef {{key: string, middle: Point, beside: Point, traders: Trader[], picked: boolean}} Stretch the traders on one stretch, `beside` a unit step square to the line
 * @typedef {{uuid: string, name: string, cls: string, point: Point, picked: boolean}} Mark
 */

/**
 * Every steady route of the world with a market at both ends.
 * @returns {Steady[]}
 */
export function steadyRoutes() {
  const places = new Map(markets().map((place) => [place.uuid, place]));
  return [...game.actors].flatMap((actor) => routeItems(/** @type {never} */ (actor)).flatMap((item) => {
    const [one, two] = [0, 1].map((at) => places.get(item.system.markets[at] ?? ""));
    return one && two && one !== two ? [{ key: `${actor.uuid}.Item.${item.id}`, item, trader: /** @type {Trader} */ (/** @type {unknown} */ (actor)), ends: /** @type {[Place, Place]} */ ([one, two]) }] : [];
  }));
}

/**
 * The steady routes that name a market no longer there, or lack one: on no map, and still held.
 * @returns {Omit<Steady, "ends">[]}
 */
export function strandedRoutes() {
  const whole = new Set(steadyRoutes().map(({ key }) => key));
  return [...game.actors].flatMap((actor) => routeItems(/** @type {never} */ (actor)).map((item) => ({ key: `${actor.uuid}.Item.${item.id}`, item, trader: /** @type {Trader} */ (/** @type {unknown} */ (actor)) }))).filter(({ key }) => !whole.has(key));
}

/** @type {(routes: Route[]) => Drawn[]} the market routes that still have both ends */
export const drawable = (routes) => routes.flatMap(({ id, owner, other, water, miles, state, kept }) => (other ? [{ key: id, ends: /** @type {[Place, Place]} */ ([owner, other]), water, miles, far: state === "far", kept }] : []));

/** Where along a line its middle and the way it runs there are read. */
const AROUND_MIDDLE = Object.freeze({ before: 0.45, middle: 0.5, after: 0.55 });

/** @type {(ends: readonly {uuid: string}[]) => string} one key for two markets, whichever is named first */
export const pairKey = (ends) => ends.map(({ uuid }) => uuid).toSorted((a, b) => a.localeCompare(b)).join(" ");

/** @type {(points: Point[]) => {middle: Point, beside: Point}} */
function middleOf(points) {
  const whole = lineLength(points);
  const [before, middle, after] = Object.values(AROUND_MIDDLE).map((share) => pointAt(points, whole * share));
  const [x, y] = [(after?.x ?? 0) - (before?.x ?? 0), (after?.y ?? 0) - (before?.y ?? 0)];
  const long = Math.hypot(x, y) || 1;
  // Always the lower side, so the miles stand clear on the upper.
  const down = x < 0 ? -1 : 1;
  return { middle: middle ?? { x: 0, y: 0 }, beside: { x: -y * down / long, y: x * down / long } };
}

/**
 * Lay routes on a map.
 * @param {Scene} scene
 * @param {{routes: Drawn[], steadies: Steady[], picked?: string, known?: (place: Place) => boolean}} o `known` leaves out the markets a seat may not see
 * @returns {{lines: Line[], stretches: Stretch[], marks: Mark[]}} the picked line last, over the rest
 */
export function layRoutes(scene, { routes, steadies, picked = "", known = () => true }) {
  const markers = markersOn(scene).filter(({ place }) => known(place));
  // A route keeps its line though one of its places holds no market any more.
  const endsOn = (/** @type {[Place, Place]} */ ends) => {
    const [from, to] = ends.map((place) => (known(place) ? markerOf(scene, place) : null));
    return from && to ? /** @type {[Marker, Marker]} */ ([from, to]) : null;
  };
  /** @type {Set<string>} */
  const chosen = new Set();
  /** @type {Map<string, Stretch>} */
  const stretches = new Map();
  /** @type {Line[]} */
  const lines = [];
  const lay = (/** @type {Pick<Line, "key" | "far" | "kept" | "steady">} */ line, /** @type {import("./route-ways.mjs").Way} */ { points, water, drawn, miles }, /** @type {[Place, Place]} */ ends) => {
    if (line.key === picked) for (const { uuid } of ends) chosen.add(uuid);
    lines.push({ ...line, points, water, drawn, miles, picked: line.key === picked, middle: middleOf(points).middle });
  };
  for (const { key, trader, ends } of steadies) {
    const on = endsOn(ends);
    if (!on) continue;
    const way = drawnWay(scene, on, { water: false, markers }) ?? drawnWay(scene, on, { water: true, markers }) ?? straightWay(scene, on, false);
    lay({ key, far: false, kept: false, steady: true }, way, ends);
    for (const leg of way.legs) {
      const name = pairKey([leg.from, leg.to]);
      const held = stretches.get(name) ?? { key: name, ...middleOf(leg.points), traders: [], picked: false };
      if (!held.traders.includes(trader)) held.traders.push(trader);
      held.picked ||= key === picked;
      stretches.set(name, held);
    }
  }
  for (const { key, ends, water, miles, far, kept } of routes) {
    const on = endsOn(ends);
    if (on) lay({ key, far, kept, steady: false }, { ...drawnWay(scene, on, { water, markers }) ?? straightWay(scene, on, water), miles }, ends);
  }
  return { lines: lines.toSorted((a, b) => Number(a.picked) - Number(b.picked)), stretches: [...stretches.values()], marks: marksOf(markers, chosen) };
}

/** @type {(markers: Marker[], chosen: Set<string>) => Mark[]} */
const marksOf = (markers, chosen) => markers.map(({ place, point }) => ({ uuid: place.uuid, name: place.name, cls: classNumeral(place.system.marketClass), point, picked: chosen.has(place.uuid) }));

/**
 * Lay the ways a new route may take on a map, a line for each stretch, the picked way last.
 * @param {Scene} scene
 * @param {{key: string, water: boolean, drawn: boolean, picked: boolean, stretches: {ends: [Place, Place], miles: number, points: Point[], far: boolean}[]}[]} choices
 * @returns {{lines: Line[], stretches: Stretch[], marks: Mark[]}}
 */
export function layWays(scene, choices) {
  // Two ways by one road lie on each other, so only the picked one says its miles.
  const said = choices.find(({ picked }) => picked)?.water;
  const lines = choices.flatMap(({ key, water, drawn, picked, stretches }) => stretches.map(({ miles, points, far }) => ({ key, water, drawn, picked, miles, points, far, kept: false, steady: false, unsaid: !picked && water === said, middle: middleOf(points).middle })));
  const ends = new Set(choices.filter(({ picked }) => picked).flatMap(({ stretches }) => stretches.flatMap((stretch) => stretch.ends.map(({ uuid }) => uuid))));
  return { lines: lines.toSorted((a, b) => Number(a.picked) - Number(b.picked)), stretches: [], marks: marksOf(markersOn(scene), ends) };
}

/** @type {(ends: [Place, Place], part: [Place, Place]) => boolean} whether a steady route joins two markets, or passes from one to the other on its way */
export function uses(ends, part) {
  if (pairKey(ends) === pairKey(part)) return true;
  const way = mapsOf(...ends)[0]?.ways[0];
  const passed = way ? way.legs.flatMap(({ from, to }) => [from.uuid, to.uuid]) : [];
  return part.every(({ uuid }) => passed.includes(uuid));
}

/** @type {(route: Pick<Route, "owner" | "other" | "water">) => boolean} whether two markets share a map on which no road, or no water, joins them */
export function undrawn({ owner, other, water }) {
  const [map] = other ? mapsOf(owner, other, { legs: false }) : [];
  return Boolean(map) && !map?.ways.some((way) => way.water === water);
}

/**
 * The map to show: the one two markets share, else the one on view, else the one most markets stand on.
 * @param {[Place, Place] | null} ends
 * @returns {Scene | null}
 */
export function sceneFor(ends) {
  const viewed = /** @type {{canvas?: {scene?: {id?: string | null} | null}}} */ (/** @type {unknown} */ (globalThis)).canvas?.scene?.id;
  const shown = (/** @type {Scene} */ scene) => Number(scene.id === viewed);
  if (ends) return mapsOf(...ends, { legs: false })[0]?.scene ?? null;
  const [best] = worldScenes().map((scene) => ({ scene, count: markersOn(scene).length })).filter(({ count }) => count > 1).sort((a, b) => shown(b.scene) - shown(a.scene) || b.count - a.count);
  return best?.scene ?? null;
}
