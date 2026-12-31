// @ts-check
/**
 * The region's trade routes as they ship, laid on its map as it ships: every
 * road between two neighbouring markets has one route, no route runs over
 * another, and what a longer printed one said still stands for the whole way.
 * The places and lines are the cookbooks' own positions, its lairs and ruins
 * with no market among them; the markets' names, classes and ranges are made up.
 */
import { readFileSync } from "node:fs";
import { echoWords, dottedDoc, marketSystem, partyFoundry } from "../foundry-mock.mjs";
import { holds, passed, same } from "../suite.mjs";

/** @typedef {[number, number]} Spot */
/** @typedef {{joins: [string, string][], way?: string}} Printed */
/** @typedef {{kind: string, serves: string[], navigable?: boolean, line?: Spot[], lines?: Spot[][]}} Drawn */
/** @typedef {{entries: Record<string, {kind: string, meta?: {market?: string, markets?: Record<string, {sameAs?: string}>}}>, tradeRoutes: Record<string, Printed>, scenes: Record<string, {scene: {places: {id: string, at: Spot}[], routes: Drawn[]}}>}} Cookbook */
/** @typedef {import("../../scripts/markets/engine/trade-routes.mjs").Place & {id: string}} Market */

let count = 0;
const nothing = () => undefined;
const CELL = 80;
/** A printed cell's height in page points, which the scene draws `CELL` high. */
const PRINTED_CELL = 14.611;
const FLAG = "acks-extras";
const game = { i18n: echoWords, settings: { get: nothing, register: nothing }, user: { isGM: true }, time: { worldTime: 0 }, items: [], packs: [], modules: new Map() };
Object.assign(globalThis, { foundry: partyFoundry({ utils: { randomID: () => `id${++count}` } }), game, ChatMessage: nothing, CONFIG: {}, Hooks: { on: nothing, once: nothing, callAll: nothing }, fromUuidSync: () => null,
  CONST: { EDGE_SENSE_TYPES: { NONE: 0, NORMAL: 20 }, EDGE_DOOR_TYPES: { NONE: 0 }, WALL_DOOR_TYPES: { NONE: 0 }, DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3, OBSERVER: 2 } } });
const { registerTable } = await import("../../scripts/lib/tables.mjs");
const { settlePrintedRoutes } = await import("../../scripts/markets/engine/printed-routes.mjs");
const { tradeRoutes } = await import("../../scripts/markets/engine/trade-routes.mjs");
const { mapsOf } = await import("../../scripts/markets/engine/route-ways.mjs");
registerTable({ id: "demand", tables: { rangeOfTrade: { rows: [{ marketClass: 4, road: "50", water: "150" }, { marketClass: 6, road: "20", water: "20" }] }, tradeRouteProse: { smaller: 1, equal: 1 } } }, { source: "world" });

/** @type {(book: string) => Cookbook} */
function cookbook(book) {
  const read = /** @type {unknown} */ (JSON.parse(readFileSync(new URL(`../../cookbook/${book}.json`, import.meta.url), "utf8")));
  return /** @type {Cookbook} */ (read);
}
const [ax1, ax3, jj] = [cookbook("ax1"), cookbook("ax3"), cookbook("jj")];
/** @type {(book: Cookbook) => Map<string, string>} each market of a book's grids, to the later book's name for it */
const columns = ({ entries }) => new Map(Object.values(entries).filter(({ kind }) => kind === "kind.marketGrid").flatMap(({ meta }) => Object.entries(meta?.markets ?? {}).map(([key, { sameAs = "" }]) => /** @type {[string, string]} */ ([key, sameAs]))));
/** The site a place stands on, by the market whose record or column names it. */
const spots = new Map(ax3.scenes["ax3.regionMap"]?.scene.places.map(({ id, at }) => [id, at]));
const siteOf = new Map(Object.entries(ax3.entries).flatMap(([id, { meta }]) => (meta?.market && spots.has(id) ? [[meta.market, id]] : [])));
siteOf.set("mkt26", "ax3.site29");
const earlier = columns(ax1);
/** @type {(key: string) => string} a market of the earlier book under the later one's key */
const later = (key) => {
  const at = earlier.get(key) ?? "";
  if (at === "") return "mkt20";
  return at.startsWith("ax3.mkt") ? at.slice("ax3.".length) : "mkt26";
};

/** Each passage and map row as the import writes it: no miles, and kept where a sentence says it. */
const printed = [{ book: ax1, as: later }, { book: ax3, as: (/** @type {string} */ key) => key }].flatMap(({ book, as }) => Object.entries(book.tradeRoutes).flatMap(([id, { joins, way }]) => joins.map((ends) => ({ id: `${id}:${ends.join("-")}`, ends: ends.map(as), water: way === "water" || id === "ax3.tradeRoute2", kept: way === undefined }))));

/** @type {(key: string) => Market} */
const market = (key) => /** @type {never} */ (dottedDoc({ id: key, uuid: `Actor.${key}`, name: key.replace("mkt", "Market "), type: `${FLAG}.location`, items: [], system: marketSystem(4, [{ category: "salt", modifier: 1 }]) }));
const places = new Map([...siteOf.keys()].map((key) => [key, market(key)]));
/** @type {Set<string>} */
const joined = new Set();
const pairOf = (/** @type {string[]} */ ends, /** @type {boolean} */ water) => `${ends.toSorted((a, b) => a.localeCompare(b)).join(" ")}${water ? " by water" : ""}`;
for (const { id, ends: [from = "", to = ""], water, kept } of printed) {
  if (joined.has(pairOf([from, to], water))) continue;
  joined.add(pairOf([from, to], water));
  /** @type {{system: {market: {goods: {tradeRoutes: object[]}}}}} */ (/** @type {unknown} */ (places.get(from))).system.market.goods.tradeRoutes.push({ id, marketUuid: `Actor.${to}`, miles: 0, water, typed: false, kept, counted: null, through: false, loads: [], stretches: [], build: { road: "", gp: null } });
}

const px = (/** @type {number} */ n) => Math.round(n * CELL / PRINTED_CELL);
const drawnAs = (/** @type {Drawn} */ { kind, navigable }) => (kind === "road" ? { road: { surface: "gravel" } } : { water: { kind, navigable: kind === "river" || navigable === true } });
const walls = (jj.scenes["jj.region1Map"]?.scene.routes ?? []).filter(({ serves }) => serves.includes("ax3.regionMap")).flatMap((route) => (route.lines ?? [route.line ?? []]).flatMap((line) => line.slice(1).map((to, at) => {
  const flags = /** @type {Record<string, object>} */ (drawnAs(route));
  return { id: `w${++count}`, c: [...line[at] ?? to, ...to].map(px), move: 0, flags: { [FLAG]: flags }, getFlag: (/** @type {string} */ _scope, /** @type {string} */ key) => flags[key] };
})));
/** Every other place of the map, with no market of its own: none parts a route or is given one. */
const bare = [...spots.keys()].filter((id) => ![...siteOf.values()].includes(id)).map((id) => {
  const place = market(id);
  /** @type {{market: object | null}} */ (/** @type {unknown} */ (place.system)).market = null;
  return place;
});
const tokens = [...siteOf, ...bare.map(({ id }) => /** @type {const} */ ([id, id]))].map(([actorId, site]) => {
  const [x = 0, y = 0] = (spots.get(site) ?? []).map(px);
  return { actorId, x: x - CELL / 2, y: y - CELL / 2, width: 1, height: 1, getCenterPoint: () => ({ x, y }) };
});
const scene = { id: "map", tokens, walls, dimensions: { size: CELL }, grid: { size: CELL, sizeX: CELL, sizeY: CELL, distance: 6, units: "mi", type: 1 } };
Object.assign(game, { actors: Object.assign([...places.values(), ...bare], { contents: [...places.values(), ...bare] }), scenes: [scene] });

await settlePrintedRoutes();
const wayOf = (/** @type {Market} */ from, /** @type {Market} */ to, /** @type {boolean} */ water) => mapsOf(from, to)[0]?.ways.find((way) => way.water === water);
const rows = [...places.values()].flatMap((owner) => (owner.system.market?.goods?.tradeRoutes ?? []).map((row) => ({ ...row, owner, other: /** @type {Market} */ (places.get(row.marketUuid.slice("Actor.".length))) })));
const entered = rows.filter(({ through }) => !through);
const name = (/** @type {typeof rows[number]} */ { owner, other, water }) => pairOf([owner.id, other.id], water);
same("no route that ships runs past another market", entered.filter(({ owner, other, water }) => (wayOf(owner, other, water)?.legs.length ?? 0) !== 1).map(name), []);
const all = [...places.values()];
/** A road that forks at no market lies on the two routes to the town beside the fork. */
const FORK = pairOf(["mkt21", "mkt22"], false);
const neighbours = all.flatMap((from, at) => all.slice(at + 1).filter((to) => wayOf(from, to, false)?.legs.length === 1).map((to) => pairOf([from.id, to.id], false))).filter((pair) => pair !== FORK);
same("every road between two neighbours has its one route, and there is no other", entered.filter(({ water }) => !water).map(name).toSorted((a, b) => a.localeCompare(b)), neighbours.toSorted((a, b) => a.localeCompare(b)));
holds(`there are ${neighbours.length} of them`, neighbours.length === 31);
const waters = all.flatMap((from, at) => all.slice(at + 1).filter((to) => wayOf(from, to, true)?.legs.length === 1).map((to) => pairOf([from.id, to.id], true)));
same("so has every stretch of river and shore, beside a road or not", entered.filter(({ water }) => water).map(name).toSorted((a, b) => a.localeCompare(b)), waters.toSorted((a, b) => a.localeCompare(b)));
holds("both sides of the lake are among them", ["mkt16 mkt2 by water", "mkt2 mkt5 by water", "mkt16 mkt5 by water"].every((pair) => waters.includes(pair)));
holds(`none of the ${bare.length} places with no market is given a route or a market`, bare.length > 0 && bare.every(({ system }) => system.market === null));
holds("each has its miles", entered.every(({ miles }) => miles > 0));
const routes = tradeRoutes();
const between = (/** @type {string} */ one, /** @type {string} */ two, water = false) => routes.find((route) => route.water === water && pairOf([route.owner.uuid, route.other?.uuid ?? ""], false) === pairOf([`Actor.${one}`, `Actor.${two}`], false));
same("the ways the books name past another market stand as the routes between", [between("mkt20", "mkt25")?.via, between("mkt20", "mkt17")?.via, between("mkt21", "mkt5")?.via, between("mkt21", "mkt5", true)?.via].map((via) => via?.map((place) => /** @type {Market} */ (place).id)), [["mkt22"], ["mkt26"], ["mkt16"], ["mkt16"]]);
same("one the books name stands out of range, one the map alone draws does not", [between("mkt20", "mkt21")?.state, between("mkt5", "mkt16")?.state], ["open", "far"]);

{
  const [from, to] = /** @type {[Market, Market]} */ ([places.get("mkt21"), places.get("mkt22")]);
  const { overlapOf } = await import("../../scripts/markets/engine/new-route.mjs");
  const way = wayOf(from, to, false);
  same("a route over the fork is told of the market both its halves meet at", overlapOf([from, to], { water: false, miles: way?.miles ?? 0 })?.names, ["Market 20"]);
}

console.log(`test-trade-legs: OK (${passed} checks)`);
