// @ts-check
/**
 * The Way page of the trade routes window: what one route crosses, by road or
 * by water, what can pass there, how far its markets trade and what a new road
 * along it would cost. The Judge changes every figure; a player reads them.
 */
import { actorSocket } from "../../lib/actor-socket.mjs";
import { socketView } from "../../lib/document-socket.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { actorOfUuid, makeLoc, wholeDoc } from "../../lib/util.mjs";
import { roadSurfaceLabel } from "../../battlemap/roads.mjs";
import { CURRENTS, currentLabel } from "../../battlemap/water.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { canEnter } from "../../vehicles/vehicle-speed.mjs";
import { LANG } from "../constants.mjs";
import { tenth } from "../rules/caravan-trip.mjs";
import { passageOf, roadPrice, RUNS, shallowest, STILL } from "../rules/route-way.mjs";
import { groundsOf, setStretch } from "../engine/route-grounds.mjs";
import { changeTradeRoute, reachOf, setReach } from "../engine/trade-routes.mjs";
import { draftOf, groundFactor, printedDrafts, printedRoads, safeFeet } from "../engine/way-figures.mjs";
import { marketAt, routeHead } from "./routes-view.mjs";
import { field, groundPicks, waterName } from "./trip-pages.mjs";

/**
 * @typedef {import("./routes-view.mjs").Seat} Seat
 * @typedef {import("../engine/trade-routes.mjs").Route} Route
 * @typedef {import("../rules/route-way.mjs").WayRow} WayRow
 * @typedef {import("../rules/route-way.mjs").Passage} Passage
 * @typedef {import("../engine/caravan-party.mjs").Being} Being
 */

const WAY_PREFIX = `${LANG}.way`;
const loc = makeLoc(WAY_PREFIX);
/** @type {readonly Passage[]} */
const PASSAGES = Object.freeze(["safe", "shoals", "blocked"]);

/** @type {(row: {ground: string, road: string}) => string} */
const groundName = ({ ground, road }) => `${game.i18n.localize(`ACKS-VEHICLES.terrain.${ground}`)}${road === "none" ? "" : `, ${roadSurfaceLabel(road)}`}`;

/** @type {(names: string[]) => string} */
const listed = (names) => [...new Set(names)].join(", ");

/** @type {(value: string, label: string, on: boolean) => {value: string, label: string, on: boolean}} */
const option = (value, label, on) => ({ value, label, on });

/** The rows of a way by water: how deep each water is and how it runs. */
const waterRows = (/** @type {WayRow[]} */ rows, /** @type {Route} */ { owner, other }) => rows.map(({ typed, ...row }) => {
  const [current, flow] = [row.current ?? "", row.flow ?? ""];
  return {
    key: row.key, name: waterName(row), miles: field({ typed: typed.miles, worked: row.miles }), depth: field({ typed: typed.depth, worked: row.depth ?? null }),
    byCurrent: typed.current != null, byFlow: typed.flow != null, noFlow: !current || current === STILL,
    currents: [...(current ? [] : [option("", loc("notSet"), true)]), option(STILL, loc("still"), current === STILL), ...CURRENTS.map((one) => option(one, currentLabel(one), one === current))],
    flows: [...(flow ? [] : [option("", loc("notSet"), true)]), ...RUNS.map((run) => option(run, loc("toward", { name: (run === "on" ? other : owner)?.name ?? "" }), run === flow))],
  };
});

/** The rows of a way by road: the ground and the road on it. */
const roadRows = (/** @type {WayRow[]} */ rows) => rows.map(({ key, ground, road, miles, typed }) => ({
  key, miles: field({ typed: typed.miles, worked: miles }), byGround: typed.ground != null, byRoad: typed.road != null, ...groundPicks({ ground, road }),
}));

/** @type {(depth: number | null, unread: boolean) => {key: Passage, label: string, names: string}[]} the page's vessels by whether the shallowest water lets them through; `unread` while a water's depth is not known, which can only bar more of them */
function shipsOver(depth, unread) {
  const margin = safeFeet();
  const ships = depth === null ? [] : printedDrafts();
  return ships.length ? PASSAGES.filter((key) => !unread || key === "blocked").map((key) => ({ key, label: loc(key), names: ships.filter(({ draft }) => passageOf({ depth, draft, safeFeet: margin }) === key).map(({ name }) => name).join("; ") || loc("nobody") })) : [];
}

/** @type {(vehicle: Being | null, rows: WayRow[], water: boolean) => {key: Passage | "unknown", where: string}} how a vehicle fares over the whole way */
function fares(vehicle, rows, water) {
  const [draft, margin] = [water && vehicle ? draftOf(vehicle) : null, safeFeet()];
  const read = rows.map((row) => {
    if (!water) return { row, passage: /** @type {Passage} */ (canEnter(vehicle?.system ?? { kind: "land" }, row.ground, { road: row.road !== "none" }).ok ? "safe" : "blocked") };
    return { row, passage: passageOf({ depth: row.depth ?? null, draft, safeFeet: margin }) };
  });
  const worst = PASSAGES.findLast((key) => read.some(({ passage }) => passage === key));
  const unread = read.some(({ passage }) => passage === null);
  if (!worst || (unread && worst !== "blocked")) return { key: "unknown", where: "" };
  return { key: worst, where: listed(read.filter(({ passage }) => passage === worst).map(({ row }) => (water ? waterName(row) : groundName(row)))) };
}

/** What a new road along the way costs, by the page's kinds of road. */
function newRoad(/** @type {WayRow[]} */ rows, /** @type {Route["build"]} */ build) {
  const roads = printedRoads();
  const picked = roads.find(({ key }) => key === build.road) ?? roads[0];
  return {
    kinds: roads.map(({ key, label }) => option(key, label.replaceAll("*", "").trim(), key === picked?.key)),
    price: field({ typed: build.gp, worked: picked ? roadPrice(rows, { mile: picked.mile, factorOf: groundFactor }) : null }),
  };
}

/** @type {(route: Route, held: string) => Being | null} the ship or wagon tried on a route's way */
const triedOn = ({ water }, held) => {
  const actor = /** @type {Being | null} */ (/** @type {unknown} */ (wholeDoc(held)));
  return actor?.system.kind === (water ? "sea" : "land") ? actor : null;
};

/** What passes a way by road: on foot, and on wheels. */
function roadPasses(/** @type {WayRow[]} */ rows) {
  const { key, where } = fares(null, rows, false);
  return [{ label: loc("feet"), text: loc("allTheWay"), key: "safe" }, { label: loc("wheels"), key, text: key === "blocked" ? loc("notOver", { where }) : loc("allTheWay") }];
}

/** How far each end of the route trades by its way, for the Judge. */
const rangesOf = (/** @type {Route} */ { water, owner, other }) => [owner, other].flatMap((place) => (place ? [{
  uuid: place.uuid, name: place.name, range: field({ typed: place.system.market?.goods?.reach?.[water ? "water" : "road"], worked: reachOf(place, water) }),
}] : []));

/** The ship or the wagon tried on the way, and how it fares there. */
function triedPart(/** @type {Being | null} */ vehicle, /** @type {WayRow[]} */ rows, /** @type {boolean} */ water) {
  const { key, where } = fares(vehicle, rows, water);
  const [legend, hint] = water ? ["ship", "dropShip"] : ["vehicle", "dropVehicle"];
  return {
    tried: socketView({ key: "vehicle", legend: loc(legend), uuid: vehicle?.uuid ?? "", caption: vehicle ? loc(`is.${key}`, { where }) : "", hint: loc(hint), listed: true }),
    draft: water && vehicle ? { uuid: vehicle.uuid, value: draftOf(vehicle) ?? "", may: vehicle.isOwner } : null,
  };
}

/** What a way by water shows and a way by road does not. */
const byWater = (/** @type {Route} */ route, /** @type {WayRow[]} */ rows, /** @type {number | null} */ depth, /** @type {boolean} */ unread) => ({
  rows: waterRows(rows, route), ships: shipsOver(depth, unread), noDepth: unread, rangeLabel: loc("rangeByWater"), pass: loc("cite.ships"),
});

/** What a way by road shows and a way by water does not. */
const byRoad = (/** @type {Route} */ { build }, /** @type {WayRow[]} */ rows, /** @type {WayRow[]} */ crossed, /** @type {boolean} */ judge) => ({
  rows: roadRows(rows), passes: roadPasses(crossed), road: judge ? newRoad(crossed, build) : null, rangeLabel: loc("rangeByRoad"), pass: loc("cite.road"),
});

/**
 * The Way page of one route.
 * @param {Route} route
 * @param {Seat} seat
 * @param {{vehicle: string, map: ReturnType<typeof import("./routes-view.mjs").routesMap>}} o `vehicle` is the ship or wagon tried on it
 */
export function wayPage(route, { judge }, { vehicle: held, map }) {
  const { water } = route;
  const { rows } = groundsOf(route);
  const crossed = rows.filter(({ miles }) => miles > 0);
  const depth = shallowest(crossed.map((row) => row.depth));
  const label = map?.lines.find(({ picked }) => picked)?.label;
  if (label && water && depth !== null) label.text = loc("depthOf", { miles: label.text, feet: tenth(depth) });
  const { pass, ...own } = water ? byWater(route, rows, depth, crossed.some((row) => row.depth === null)) : byRoad(route, rows, crossed, judge);
  return {
    head: routeHead(route, judge), judge, water, ...own, measured: crossed.length > 0, cites: { pass, range: citeOf("demand", "rangeOfTrade") ?? "", road: loc("cite.newRoad") },
    ...triedPart(triedOn(route, held), crossed, water), ranges: judge ? rangesOf(route) : [],
  };
}

/** @type {(route: Route, write: (uuid: string) => unknown) => import("../../lib/document-socket.mjs").Socket} the socket a ship or a wagon is tried in */
export const vehicleSocket = ({ water }, write) => {
  const fits = (/** @type {unknown} */ actor) => /** @type {Being} */ (actor).type === VEHICLE_TYPE && /** @type {Being} */ (actor).system.kind === (water ? "sea" : "land");
  return actorSocket({ types: [VEHICLE_TYPE], takes: (doc) => /** @type {{documentName?: string}} */ (doc).documentName === "Actor" && fits(doc), fits, refusal: loc(water ? "notAShip" : "notAVehicle"), data: { system: { kind: water ? "sea" : "land" } }, write });
};

/**
 * The writers of the Way page's fields, each told what was typed, null for the worked figure again.
 * @param {Route} route
 * @param {{value: number | null, raw: string, key: string}} typed
 * @returns {Record<string, () => unknown>}
 */
export function wayWriters(route, { value, raw, key }) {
  const figure = value === null ? null : Math.max(0, value);
  const word = raw || null;
  return {
    wayMiles: () => setStretch(route, { key, miles: figure }),
    wayDepth: () => setStretch(route, { key, depth: figure }),
    wayGround: () => setStretch(route, { key, ground: word }),
    wayRoad: () => setStretch(route, { key, road: word }),
    wayCurrent: () => setStretch(route, { key, current: word }),
    wayFlow: () => setStretch(route, { key, flow: word }),
    reach: () => {
      const place = marketAt(key);
      return place && setReach(place, route.water, figure);
    },
    roadKind: () => changeTradeRoute(route.id, { build: { road: raw, gp: null } }),
    roadPrice: () => changeTradeRoute(route.id, ({ build: { road } }) => ({ build: { road, gp: figure } })),
    draft: async () => {
      await /** @type {{update: (changes: object) => Promise<unknown>} | null} */ (/** @type {unknown} */ (actorOfUuid(key)))?.update({ "system.draft": figure });
    },
  };
}
