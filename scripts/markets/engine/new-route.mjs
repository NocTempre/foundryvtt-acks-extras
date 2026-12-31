// @ts-check
/* global game, foundry */
/**
 * How a trade route comes to stand: every one, drawn by a Judge, printed in a
 * book or split off a longer one, is held against those there (`overlapOf`)
 * before its row is written. A route joins two neighbours; one that passes
 * another market is the routes between them, and `trade-routes.mjs` reads the
 * whole way off those.
 */
import { liesAlong } from "../rules/route-line.mjs";
import { reachedFrom } from "../rules/through-routes.mjs";
import { drawnWay, mapsOf, markersOn } from "./route-ways.mjs";
import { enteredRoutes, markets, NO_BUILD, routesTurn, tradeRoutes, writeRoutes, writeThrough } from "./trade-routes.mjs";

/**
 * @typedef {import("./trade-routes.mjs").Place} Place
 * @typedef {import("./trade-routes.mjs").Route} Route
 * @typedef {import("./trade-routes.mjs").RouteRow} RouteRow
 * @typedef {import("./route-ways.mjs").Leg} Leg
 * @typedef {{marketUuid: string, miles: number, water: boolean, typed?: boolean, kept?: boolean, counted?: boolean | null}} NewRoute
 * @typedef {Leg & {key: string, water: boolean}} FoundLeg a stretch between two neighbours that has no route
 * @typedef {{kind: "same" | "passes" | "under", names: string[], id: string, legs: Leg[]}} Overlap why a route would lie on others: `same` two markets are joined that way already, it `passes` the markets named, or the route `id` between those named runs `under` it
 */

/** @type {(ends: (Place | null)[], one: {uuid: string}, two: {uuid: string}) => boolean} */
const joins = (ends, one, two) => [one, two].every(({ uuid }) => ends.some((place) => place?.uuid === uuid));

/** @type {(one: {uuid: string}, two: {uuid: string}, water: boolean) => import("./route-ways.mjs").Way | undefined} the way drawn between two markets, parted at each it passes */
const wayOf = (one, two, water) => mapsOf(one, two).flatMap(({ ways }) => ways).find((way) => way.water === water);

/**
 * The two shorter routes a way lies on from end to end, where the road forks at no market: both meet at one the way itself does not pass.
 * Each is drawn shorter than the way, so that parting a way comes to an end.
 * @type {(ends: [Place, Place], way: import("./route-ways.mjs").Way, routes: Route[]) => Leg[]}
 */
function forkOf([from, to], way, routes) {
  const shorter = routes.filter(({ miles }) => miles > 0 && miles < way.miles);
  const past = (/** @type {Place} */ end) => shorter.flatMap(({ owner, other }) => (other && joins([owner, other], end, end) ? [owner.uuid === end.uuid ? other : owner] : []));
  const beyond = new Set(past(to).map(({ uuid }) => uuid));
  for (const middle of past(from).filter(({ uuid }) => beyond.has(uuid))) {
    const legs = [wayOf(from, middle, way.water), wayOf(middle, to, way.water)].flatMap((found) => (found?.legs.length === 1 && found.miles < way.miles ? found.legs : []));
    if (legs.length === 2 && liesAlong(way.points, legs.map(({ points }) => points))) return legs;
  }
  return [];
}

/** @type {(leg: Leg, water: boolean) => number} how long a leg is as a route of its own, so that it reads the same wherever it is shown */
export function legMiles({ from, to, miles }, water) {
  const alone = wayOf(from, to, water);
  return alone?.legs.length === 1 ? alone.miles : miles;
}

/** @type {(water: boolean, but: string, extra?: import("./trade-routes.mjs").Held[]) => Route[]} the routes entered for one way, but one, and any not made yet */
const entered = (water, but, extra = []) => enteredRoutes(extra).filter((route) => route.water === water && route.id !== but);

/**
 * What a route between two markets would lie on, or null. The map says which markets a way passes; with no way drawn, the routes there do.
 * @param {[Place, Place]} ends
 * @param {{water: boolean, miles: number, but?: string, extra?: import("./trade-routes.mjs").Held[]}} way `but` the route itself, where it stands already, `extra` routes not made yet
 * @returns {Overlap | null}
 */
export function overlapOf([from, to], { water, miles, but = "", extra = [] }) {
  const routes = entered(water, but, extra);
  const same = routes.find(({ owner, other }) => joins([owner, other], from, to));
  if (same) return { kind: "same", names: [], id: same.id, legs: [] };
  const way = wayOf(from, to, water);
  if (way && way.legs.length > 1) return { kind: "passes", names: way.legs.slice(0, -1).map((leg) => leg.to.name), id: "", legs: way.legs };
  const fork = way ? forkOf([from, to], way, routes) : [];
  if (fork[0]) return { kind: "passes", names: [fork[0].to.name], id: "", legs: fork };
  if (!way) {
    const links = routes.flatMap((route) => (route.other ? [{ id: route.id, ends: /** @type {[string, string]} */ ([route.owner.uuid, route.other.uuid]), miles: route.miles, water }] : []));
    const past = reachedFrom(from.uuid, links, water).find((reached) => reached.to === to.uuid);
    const nameOf = (/** @type {string} */ uuid) => routes.flatMap(({ owner, other }) => [owner, other]).find((place) => place?.uuid === uuid)?.name ?? "";
    if (past && past.miles <= miles) return { kind: "passes", names: past.via.map(nameOf), id: "", legs: [] };
  }
  const under = routes.find(({ owner, other }) => other && wayOf(owner, other, water)?.legs.some((leg, _at, legs) => legs.length > 1 && joins([leg.from, leg.to], from, to)));
  return under ? { kind: "under", names: [under.owner.name, under.other?.name ?? ""], id: under.id, legs: [] } : null;
}

/** @type {(route: Route) => Overlap | null} what a route that stands lies on: only the longer of two is at fault */
export function overlapHeld({ id, owner, other, water, miles, through }) {
  if (through || !other || miles === 0) return null;
  const overlap = overlapOf([owner, other], { water, miles, but: id });
  return overlap?.kind === "under" ? null : overlap;
}

/** @type {(route: NewRoute) => RouteRow} */
export const rowOf = ({ marketUuid, miles, water, typed = false, kept = false, counted = null }) => ({ id: foundry.utils.randomID(), marketUuid, miles, water, typed, kept, counted, through: false, loads: [], stretches: [], build: { ...NO_BUILD } });

/** @type {(legs: Leg[], water: boolean) => boolean} whether routes already lead all along a way */
export const led = (legs, water) => legs.length > 0 && legs.every(({ from, to }) => entered(water, "").some(({ owner, other }) => joins([owner, other], from, to)));

/** What refuses a route that would lie on others. */
const REFUSALS = Object.freeze({ same: "routeSame", passes: "routePasses", under: "routeUnder" });

/**
 * Add a route from one market to another. One that would lie on others is refused, unless the Judge goes past it (`passes`):
 * where routes lead all along its way already, the whole way is then kept as those give it.
 * @param {Place} place
 * @param {NewRoute & {passes?: boolean}} route
 * @returns {Promise<import("./trade-routes.mjs").Answer & {id?: string, names?: string}>}
 */
export async function addTradeRoute(place, route) {
  return game.user.isGM ? routesTurn(enter, place, route) : { error: "gmOnly" };
}

/** @type {typeof addTradeRoute} `addTradeRoute`, inside a turn */
async function enter(place, { passes = false, ...route }) {
  const { marketUuid, miles, water } = route;
  const other = markets().find(({ uuid }) => uuid === marketUuid);
  if (!marketUuid || marketUuid === place.uuid || Number.isNaN(miles) || miles <= 0) return { error: "routeIncomplete" };
  const overlap = other ? overlapOf([place, other], { water, miles }) : null;
  if (overlap && !passes) return { error: REFUSALS[overlap.kind], names: overlap.names.join(", ") };
  if (other && overlap?.kind === "passes" && led(overlap.legs, water)) return writeThrough([place, other], water, { miles, typed: route.typed ?? false, kept: route.kept ?? false, counted: route.counted ?? null });
  const row = rowOf(route);
  return { ...await writeRoutes(place, (rows) => [...rows, row]), id: row.id };
}

/**
 * Enter a route for every leg of a way that has none. Runs inside a turn.
 * @param {Leg[]} legs
 * @param {boolean} water
 */
export async function layLegs(legs, water) {
  for (const leg of legs) {
    const { from, to } = leg;
    const miles = legMiles(leg, water);
    const overlap = overlapOf([from, to], { water, miles });
    if (overlap?.kind === "passes" && overlap.legs.length > 1) await layLegs(overlap.legs, water);
    else if (overlap?.kind !== "same") await enter(from, { marketUuid: to.uuid, miles, water, passes: true });
  }
}

/**
 * Part a route that passes other markets into the routes between them. What was written on it stands for the whole way.
 * @param {string} id
 * @returns {Promise<import("./trade-routes.mjs").Answer>}
 */
export async function splitRoute(id) {
  return game.user.isGM ? routesTurn(part, id) : { error: "gmOnly" };
}

/** @type {typeof splitRoute} `splitRoute`, inside a turn */
async function part(id) {
  const route = tradeRoutes().find((held) => held.id === id);
  const overlap = route && overlapHeld(route);
  if (!route || overlap?.kind !== "passes") return { ok: true };
  await writeRoutes(route.owner, (rows) => rows.map((row) => (row.id === id ? { ...row, through: true } : row)));
  await layLegs(overlap.legs, route.water);
  return { ok: true };
}

/**
 * The stretches of road and river between two neighbours on a map that have no route, by name. The shortest is looked at first, so
 * that a way over a fork is told by the two that meet beside it.
 * @param {Scene} scene
 * @returns {FoundLeg[]}
 */
export function legsWithout(scene) {
  const markers = markersOn(scene);
  const pairs = markers.flatMap((one, at) => markers.slice(at + 1).map((two) => /** @type {[typeof one, typeof two]} */ ([one, two])));
  const alone = pairs.flatMap((ends) => [false, true].flatMap((water) => {
    const legs = drawnWay(scene, ends, { water, markers })?.legs ?? [];
    return legs.length === 1 ? legs.map((leg) => ({ ...leg, water, key: `${water ? "water" : "road"} ${leg.from.uuid} ${leg.to.uuid}` })) : [];
  })).filter(({ miles }) => miles > 0).sort((a, b) => a.miles - b.miles);
  /** @type {FoundLeg[]} */
  const found = [];
  /** @type {import("./trade-routes.mjs").Held[]} */
  const extra = [];
  for (const leg of alone) {
    const { from, to, miles, water } = leg;
    if (overlapOf([from, to], { water, miles, extra })) continue;
    found.push(leg);
    extra.push({ owner: from, row: rowOf({ marketUuid: to.uuid, miles, water }) });
  }
  return found.sort((a, b) => a.from.name.localeCompare(b.from.name) || a.to.name.localeCompare(b.to.name) || Number(a.water) - Number(b.water));
}

/**
 * Enter the stretches a search found, in one turn.
 * @param {FoundLeg[]} legs
 * @returns {Promise<import("./trade-routes.mjs").Answer>}
 */
export async function addFound(legs) {
  if (!game.user.isGM) return { error: "gmOnly" };
  return routesTurn(async () => {
    for (const water of [false, true]) await layLegs(legs.filter((leg) => leg.water === water), water);
    return { ok: true };
  });
}
