// @ts-check
/**
 * Trade routes between markets and traders' steady routes: the way a route
 * follows on its map, the range and the route already there as warnings, what
 * each route moves kept apart from a market's own demand, who trades over one,
 * and what a player's window leaves out. The world and every figure in it are
 * made up; nothing here is a printed value.
 */
import { dottedDoc, echoWords, marketSystem, partyFoundry } from "./foundry-mock.mjs";
import { same, holds, passed } from "./suite.mjs";

/**
 * @typedef {{category: string, modifier: number}} Own
 * @typedef {Own & {routeId: string, byHand: number | null, off?: boolean}} Shift
 * @typedef {{demand: Own[], demandOverrides: Own[], demandShifts: Shift[], tradeRoutes: NonNullable<import("../scripts/markets/engine/trade-routes.mjs").Goods["tradeRoutes"]>, actions: object[], ventures: object[]}} Goods
 * @typedef {{flags: object, getFlag: (scope: string, key: string) => unknown, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>, update: (changes: object) => Promise<unknown>}} Doc
 * @typedef {{id: string, uuid: string, name: string, img: string, type: string, items: {id: string}[]}} Being
 * @typedef {Being & Doc & {system: {marketClass: number, market: {goods: Goods, marketLog: object[]}}}} Market
 * @typedef {{id: string, markets: [string, string], goods: [string, string]}} Steady
 * @typedef {[number, number]} Spot
 */

let count = 0;
const nothing = () => undefined;
/** @type {Map<string, ((...args: unknown[]) => void)[]>} what the module listens for */
const heard = new Map();
/** @type {Promise<unknown>[]} */
const later = [];
const foundry = partyFoundry({ utils: {
  randomID: () => `id${++count}`,
  hasProperty: (/** @type {object} */ held, /** @type {string} */ path) => path.split(".").reduce((/** @type {unknown} */ at, key) => /** @type {Record<string, unknown> | undefined} */ (at)?.[key], held) !== undefined,
  debounce: (/** @type {() => void} */ run) => () => later.push(Promise.resolve().then(run)),
} });
const game = { i18n: echoWords, settings: { get: nothing, register: nothing }, user: { isGM: true }, time: { worldTime: 86_400 * 40 }, actors: [], scenes: [] };
Object.assign(globalThis, { foundry, game, ChatMessage: nothing, CONFIG: {}, CONST: {}, Hooks: { on: (/** @type {string} */ hook, /** @type {(...args: unknown[]) => void} */ run) => heard.set(hook, [...heard.get(hook) ?? [], run]), once: nothing, callAll: nothing } });
const { addFound, addTradeRoute, legsWithout, overlapHeld, splitRoute } = await import("../scripts/markets/engine/new-route.mjs");
const { changeTradeRoute, removeTradeRoute, setShift, tradeRoutes, evenDemand } = await import("../scripts/markets/engine/trade-routes.mjs");
const { evenedOut } = await import("../scripts/markets/rules/trade-network.mjs");
const { writeDemand } = await import("../scripts/markets/engine/demand.mjs");
const { demandFor } = await import("../scripts/markets/engine/merchandise.mjs");
const { demandShift, ownDemand } = await import("../scripts/markets/rules/demand.mjs");
const { mapsOf } = await import("../scripts/markets/engine/route-ways.mjs");
const { layRoutes, steadyRoutes } = await import("../scripts/markets/engine/route-map.mjs");
const { setLoad, trafficOn } = await import("../scripts/markets/engine/route-traffic.mjs");
const { suggestedMiles } = await import("../scripts/markets/engine/market-miles.mjs");
const { routesAllowed, routeFor } = await import("../scripts/markets/rules/steady-route.mjs");
const { installRouteWatch } = await import("../scripts/markets/engine/route-watch.mjs");
const { registerAutomations } = await import("../scripts/lib/automations.mjs");
const { registerTable } = await import("../scripts/lib/tables.mjs");
const { marketsFor, newPage, demandPage, allPage, steadyPage } = await import("../scripts/markets/apps/routes-view.mjs");

/* --- the made-up world: five markets on one map with two roads and a river, and three traders --- */
const GOODS = Object.freeze(["salt", "wool", "tools", "wine", "silk"]);

/** Invented figures: what the pages would say, had the made-up book been imported. */
const TABLES = Object.freeze({
  demand: {
    rangeOfTrade: { rows: [[1, 90, 200], [2, 70, 160], [3, 50, 120], [4, 35, 80], [5, 30, 50], [6, 10, 25]].map(([marketClass, road, water]) => ({ marketClass, road: String(road), water: String(water) })) },
    tradeRouteProse: { smaller: 3, equal: 1 },
  },
  mercantile: { steadyRouteLevels: { level1: 3, level2: 7, level3: 11 }, steadyRouteProse: { levelShare: 2, overCap: 1 }, routePriceProse: { priceSteps: 1 }, merchandiseTypes: { rows: GOODS.map((type) => ({ type, tier: "common", container: "", pricePerStone: 10, priceStep: 1, byMarketClass: [9, 8, 7, 6, 5, 4] })) } },
});

/** Give the registry the invented tables, or none. */
function giveTables(tables = TABLES) {
  for (const [id, held] of Object.entries(tables)) registerTable({ id, tables: held }, { source: "world" });
}

/** @type {(base: Record<string, number>) => Own[]} */
const rows = (base) => Object.entries(base).map(([category, modifier]) => ({ category, modifier }));

/** @type {(id: string, name: string, marketClass: number, base: Record<string, number>) => Market} a market: its class and its own demand by good */
const market = (id, name, marketClass, base) => dottedDoc({ id, uuid: `Actor.${id}`, name, img: "", type: "acks-extras.location", items: [], system: marketSystem(marketClass, rows(base)) });

/** @type {(id: string, name: string, level: number, routes?: Steady[]) => Being & Doc} a trader and the steady routes they hold */
const trader = (id, name, level, routes = []) => {
  const actor = dottedDoc({ id, uuid: `Actor.${id}`, name, img: "", type: "character", hasPlayerOwner: true, isOwner: true, items: /** @type {{id: string}[]} */ ([]), system: { details: { level } } });
  actor.items = routes.map(({ id: item, markets, goods }) => dottedDoc({ id: item, type: "acks-extras.tradeRoute", name: item, parent: actor, system: { markets: markets.map((key) => `Actor.${key}`), goods, impact: null, priceSteps: null } }));
  return actor;
};

const FLAG = "acks-extras";
/** @type {(id: string, c: number[], flags: Record<string, object>) => object} */
const wall = (id, c, flags) => ({ id, c, move: 0, flags: { [FLAG]: flags }, getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => (scope === FLAG ? flags[key] : undefined) });
/** @type {(name: string, points: Spot[], flags: Record<string, object>) => object[]} a line of points as the walls it is drawn with */
const drawn = (name, points, flags) => points.slice(1).map((point, i) => wall(`${name}-${i}`, [...points[i] ?? point, ...point], flags));

/** @type {(places: Record<string, Spot>, lines: {roads: Spot[][], rivers: Spot[][]}) => Scene} the map: a hundred pixels to a cell of six miles */
function mapOf(places, { roads, rivers }) {
  const size = 100;
  const tokens = Object.entries(places).map(([actorId, [x, y]]) => ({ actorId, x: x - 50, y: y - 50, width: 1, height: 1, getCenterPoint: () => ({ x, y }) }));
  return /** @type {Scene} */ (/** @type {unknown} */ ({
    id: `map${++count}`, visible: true, tokenVision: false, background: { src: "" }, tokens, dimensions: { sceneX: 0, sceneY: 0, sceneWidth: 1600, sceneHeight: 1200, size },
    grid: { size, sizeX: size, sizeY: size, distance: 6, units: "mi", type: 1, measurePath: (/** @type {[{x: number, y: number}, {x: number, y: number}]} */ [a, b]) => ({ distance: Math.hypot(a.x - b.x, a.y - b.y) * 6 / size }) },
    walls: [...roads.flatMap((points, i) => drawn(`road-${i}`, points, { road: { surface: "gravel" } })), ...rivers.flatMap((points, i) => drawn(`river-${i}`, points, { water: { kind: "river", navigable: true } }))],
  }));
}

/**
 * Foundry's collection of some documents.
 * @template {{id: string | null}} T
 * @param {T[]} held
 */
const list = (held) => Object.assign([...held], { get: (/** @type {string} */ id) => held.find((one) => one.id === id) ?? null, contents: held });

/** @type {(o: {actors: Being[], scenes: Scene[], judge?: boolean, parties?: object[], settings?: Record<string, unknown>}) => void} put a world's documents where the module reads them */
function setWorld({ actors, scenes, judge = true, parties = [], settings = {} }) {
  const byUuid = (/** @type {string} */ uuid) => actors.find((actor) => actor.uuid === uuid) ?? actors.flatMap((actor) => actor.items.filter(({ id }) => uuid === `${actor.uuid}.Item.${id}`))[0] ?? null;
  const CONST = { EDGE_SENSE_TYPES: { NONE: 0, NORMAL: 20 }, EDGE_DOOR_TYPES: { NONE: 0 }, WALL_DOOR_TYPES: { NONE: 0 }, DOCUMENT_OWNERSHIP_LEVELS: { OWNER: 3, OBSERVER: 2 } };
  Object.assign(globalThis, { CONST, fromUuidSync: byUuid, fromUuid: (/** @type {string} */ uuid) => Promise.resolve(byUuid(uuid)) });
  Object.assign(game, {
    actors: list(actors), scenes: list(scenes), items: [], packs: [], modules: new Map(), user: { isGM: judge, id: judge ? "gm" : "player" },
    settings: { get: (/** @type {string} */ _scope, /** @type {string} */ key) => /** @type {Record<string, unknown>} */ ({ marketParties: parties, ...settings })[key], register: nothing },
  });
}

/** The world the suite starts from: the big town, the port, the crossing between them, the hill village and a far one no way reaches. */
function world() {
  const places = {
    town: market("town", "Big Town", 2, { salt: 2, wool: -1, tools: 4, wine: 0, silk: 5 }), port: market("port", "Port", 4, { salt: -3, wool: 3, tools: 1, wine: 1, silk: 0 }),
    crossing: market("crossing", "Crossing", 5, { salt: 0, wool: 0, tools: -2, wine: 3, silk: 1 }), hill: market("hill", "Hill Village", 5, { salt: 4, wool: -4, tools: 0, wine: -1, silk: 0 }), far: market("far", "Far Village", 6, { salt: 1, wool: 1, tools: 1, wine: 1, silk: 1 }),
  };
  const people = {
    ada: trader("ada", "Ada", 4, [{ id: "ada-1", markets: ["town", "port"], goods: ["tools", "salt"] }]), bo: trader("bo", "Bo", 8, [{ id: "bo-1", markets: ["crossing", "port"], goods: ["wine", "wool"] }]), cy: trader("cy", "Cy", 2),
  };
  const scene = mapOf({ town: [300, 300], crossing: [700, 420], port: [1100, 300], hill: [400, 800], far: [1400, 1000] }, {
    roads: [[[300, 300], [500, 340], [700, 420], [900, 320], [1100, 300]], [[300, 300], [260, 560], [400, 800]]], rivers: [[[300, 300], [600, 120], [1100, 300]]],
  });
  return { places, people, scene, actors: [...Object.values(places), ...Object.values(people)], scenes: [scene] };
}

giveTables();
const JUDGE = { trader: null, judge: true };
/** A fresh world, installed. */
const fresh = (/** @type {{judge?: boolean, parties?: object[], settings?: Record<string, unknown>}} */ o = {}) => {
  const held = world();
  setWorld({ ...held, ...o });
  return held;
};
const add = async (/** @type {Market} */ from, /** @type {Market} */ to, /** @type {number} */ miles, passes = false) => {
  const answer = await addTradeRoute(from, { marketUuid: to.uuid, miles, water: false, passes });
  return { ...answer, id: answer.id ?? "" };
};
const goodsOf = (/** @type {Market} */ place) => place.system.market.goods;
const figures = (/** @type {Market} */ place) => GOODS.map((good) => demandFor(goodsOf(place), good));

installRouteWatch();
/** Tell the module of a change as Foundry does, and wait for what it works out. */
async function hear(/** @type {string} */ hook, /** @type {unknown[]} */ ...args) {
  for (const run of heard.get(hook) ?? []) run(...args);
  while (later.length) await later.pop();
  await new Promise((done) => {
    setTimeout(done, 5);
  });
}
const only = () => /** @type {import("../scripts/markets/engine/trade-routes.mjs").Route} */ (tradeRoutes()[0]);
/** The Demand page of the one route, which both its markets still hold. */
const demandOn = (/** @type {import("../scripts/markets/apps/routes-view.mjs").Seat} */ seat, at = "") => {
  const page = demandPage(only(), seat, { at, first: 0 });
  if (!("rows" in page)) throw new Error("the route has lost a market");
  return page;
};

// --- the way a route follows
{
  const { places: { town, port, crossing, far } } = fresh();
  const ways = mapsOf(town, port)[0]?.ways ?? [];
  same("a road and a river are both ways", ways.map(({ water }) => water), [false, true]);
  same("a road is measured along its bends and parts at the market it passes", ways[0]?.legs.map(({ from, to }) => [from.name, to.name]), [["Big Town", "Crossing"], ["Crossing", "Port"]]);
  holds("the bends are longer than the straight line", ways[0]?.miles === 51);
  same("its parts add up", ways[0]?.legs.reduce((sum, { miles }) => sum + miles, 0), 51);
  same("no line reaches the far village", mapsOf(town, far)[0]?.ways, []);
  same("the miles to start with follow the road", suggestedMiles(town, port)?.miles, 51);
  same("a market the road does not reach has no miles along it", mapsOf(crossing, far)[0]?.ways.length, 0);
}

// --- range and a route already there are warnings
{
  const { places: { town, port, crossing, far } } = fresh();
  const long = await newPage({ from: town.uuid, to: port.uuid, pick: "", water: false, miles: null, counted: null });
  same("a way in range stands first; the road that passes a market is its legs, and whole it is greyed with the reason", long.choices.map(({ key, far: over, on, shut }) => [key, over, on, shut !== ""]), [["road-through", true, false, false], ["road", true, false, true], ["water", false, true, false]]);
  const none = await newPage({ from: town.uuid, to: far.uuid, pick: "", water: false, miles: null, counted: null });
  same("where no way is drawn the straight miles stand to be changed", [none.drawn, Number(none.miles?.value) > 0, none.can], [false, true, true]);
  await add(town, crossing, 25);
  const twice = await newPage({ from: crossing.uuid, to: town.uuid, pick: "road", water: false, miles: null, counted: null });
  same("the same two markets by the same way is told of, and can still be made", [Boolean(twice.held), twice.can, twice.add], [true, true, 'ACKS-MARKETS.routes.addAnyway {"n":0}']);
  const river = await newPage({ from: town.uuid, to: crossing.uuid, pick: "", water: true, miles: null, counted: null });
  same("by water it is another route", river.choices.find(({ key }) => key === "water"), undefined);
}

// --- what a route moves stands apart from a market's own demand
{
  const { places: { town, port, crossing } } = fresh();
  const own = figures(crossing);
  const { id } = await add(town, crossing, 25);
  same("the smaller market moves toward the larger, the larger stays", [figures(crossing), figures(town)], [[2, -1, 1, 0, 4], [2, -1, 4, 0, 5]]);
  same("its own figures are untouched", GOODS.map((good) => ownDemand(goodsOf(crossing), good)), own);
  const { id: second } = await add(crossing, port, 26);
  same("two routes keep their shifts apart", [...new Set(goodsOf(crossing).demandShifts.map(({ routeId }) => routeId))], [id, second]);
  await setShift(crossing, { routeId: id, category: "salt", byHand: 5 });
  same("a figure typed over a shift counts", demandShift(goodsOf(crossing), "salt") - goodsOf(crossing).demandShifts.filter(({ routeId, category }) => routeId === second && category === "salt").reduce((sum, { modifier }) => sum + modifier, 0), 5);
  await writeDemand(/** @type {never} */ (crossing), { layer: "base", category: "wool", modifier: 6 });
  same("and stands while the rest is worked out again", goodsOf(crossing).demandShifts.find(({ routeId, category }) => routeId === id && category === "salt")?.byHand, 5);
  await setShift(crossing, { routeId: id, category: "salt", byHand: null });
  await writeDemand(/** @type {never} */ (crossing), { layer: "base", category: "wool", modifier: 0 });
  await removeTradeRoute(id);
  await removeTradeRoute(second);
  same("with every route gone each market is back at its own", [figures(crossing), goodsOf(crossing).demandShifts], [own, []]);
}

// --- out of range: moves nothing until the Judge keeps it
{
  const { places: { town, hill } } = fresh();
  const before = figures(hill);
  const { id } = await add(town, hill, 40);
  same("over the smaller market's range", [tradeRoutes()[0]?.state, tradeRoutes()[0]?.over, figures(hill)], ["far", 30, before]);
  await changeTradeRoute(id, { kept: true });
  same("the Judge keeps it", tradeRoutes()[0]?.state, "open");
  holds("and it moves demand", figures(hill).join() !== before.join());
  await setShift(hill, { routeId: id, category: "salt", byHand: 3 });
  await changeTradeRoute(id, { kept: false });
  same("shut again it moves nothing", figures(hill), before);
  await changeTradeRoute(id, { miles: 18 });
  same("a typed figure waited for it", demandFor(goodsOf(hill), "salt"), 7);
  same("no miles is refused", await changeTradeRoute(id, { miles: 0 }), { error: "routeIncomplete" });
}

// --- a route lies on no other, whichever way it is made
{
  const { places: { town, port, crossing } } = fresh();
  const steady = steadyRoutes().map(({ key }) => key);
  same("one that passes a market is refused, and says which", await addTradeRoute(town, { marketUuid: port.uuid, miles: 51, water: false }), { error: "routePasses", names: "Crossing" });
  const { id } = await add(town, port, 51, true);
  same("the Judge may still lay it, and it is told of", [only().through, overlapHeld(only())?.names], [false, ["Crossing"]]);
  same("a part of it is refused under it", (await addTradeRoute(crossing, { marketUuid: town.uuid, miles: 25, water: false })).error, "routeUnder");
  await changeTradeRoute(id, { typed: true, miles: 60, kept: true });
  await splitRoute(id);
  same("parted, the two neighbours have it, and what was written stands for the whole way", tradeRoutes().map(({ through, miles, kept, via }) => [through, miles, kept, via.map(({ name }) => name)]), [[false, 25, false, []], [false, 25, false, []], [true, 60, true, ["Crossing"]]]);
  same("the same again is refused", (await add(crossing, port, 26)).error, "routeSame");
  same("parted twice changes nothing", [await splitRoute(id), tradeRoutes().length], [{ ok: true }, 3]);
  same("a trader's own steady route over the whole way is nobody's duplicate", steadyRoutes().map(({ key }) => key), steady);
  const { ada } = fresh().people;
  same("and runs with no trade route there at all", [tradeRoutes().length, steadyRoutes().filter(({ trader: who }) => who.uuid === ada.uuid).map(({ ends }) => ends.map(({ name }) => name))], [0, [["Big Town", "Port"]]]);
}

// --- the stretches of a map with no route yet
{
  const { places: { town, port }, scene } = fresh();
  const all = legsWithout(scene);
  same("each road and river between neighbours, by its own way, and none past a market", all.map(({ from, to, water }) => [from.name, to.name, water]), [["Big Town", "Crossing", false], ["Big Town", "Hill Village", false], ["Big Town", "Port", true], ["Port", "Crossing", false]]);
  await addFound(all.slice(0, 2));
  same("those with a route are not found again", legsWithout(scene).map(({ key }) => key), all.slice(2).map(({ key }) => key));
  await add(town, port, 51, true);
  same("nor is one that a longer route laid by hand runs over", legsWithout(scene).filter(({ water }) => !water), []);
  const fork = mapOf({ town: [300, 300], crossing: [700, 420], port: [1100, 300] }, { roads: [[[300, 300], [700, 320], [1100, 300]], [[700, 320], [700, 420]]], rivers: [] });
  const held = world();
  setWorld({ ...held, scenes: [fork] });
  same("a way over a fork is told by the two beside it", legsWithout(fork).map(({ from, to }) => [from.name, to.name]), [["Big Town", "Crossing"], ["Port", "Crossing"]]);
}

// --- two markets side by side at the end of one road, each within reach of the way to the other
for (const [beside, legs] of /** @type {[number, string[][]][]} */ ([[690, [["Big Town", "Port"], ["Port", "Crossing"]]], [700, [["Big Town", "Crossing"]]]])) {
  const held = world();
  const { places: { town, port, crossing } } = held;
  const scene = mapOf({ town: [100, 300], port: [beside, 380], crossing: [700, 220] }, { roads: [[[100, 300], [700, 300]]], rivers: [] });
  setWorld({ ...held, scenes: [scene] });
  const { id } = await add(town, crossing, 41, true);
  await splitRoute(id);
  same(`parting the way to the farther ends with the nearer passed, and with neither where both are as far (${beside})`, tradeRoutes().filter(({ through }) => !through).map(({ owner, other }) => [owner.name, other?.name]), legs);
  await addFound(legsWithout(scene));
  same("each of the three has its way to the others", [town, port, crossing].map((place) => tradeRoutes(place).length), [2, 2, 2]);
}

// --- a place with no market on the way
{
  const held = world();
  const { places: { town, port, crossing } } = held;
  /** @type {{market: object | null}} */ (crossing.system).market = null;
  setWorld(held);
  same("parts no route and is offered none", [await add(town, port, 51).then(({ error = "" }) => error), legsWithout(held.scene).filter(({ from, to }) => [from, to].some(({ uuid }) => uuid === crossing.uuid)), crossing.system.market], ["", [], null]);
}

// --- a press that comes twice
{
  const { places: { town, hill } } = fresh();
  same("the same route asked for twice in one breath is made once", [(await Promise.all([add(town, hill, 31), add(town, hill, 31)])).map(({ error = "" }) => error), tradeRoutes().length], [["", "routeSame"], 1]);
}

// --- a longer route is read off its legs
{
  const { places: { town, port, crossing } } = fresh();
  Object.assign(goodsOf(town), { reach: { road: 60, water: null } });
  Object.assign(goodsOf(port), { reach: { road: 60, water: null } });
  await add(town, crossing, 25);
  const alone = figures(port);
  await add(crossing, port, 26);
  const whole = () => tradeRoutes().find(({ through }) => through);
  same("both ends in range trade over the two legs, by their miles", [whole()?.miles, whole()?.state, whole()?.written, tradeRoutes().filter(({ through }) => !through).length], [51, "open", false, 2]);
  same("the port moves toward the big town, once", [goodsOf(port).demandShifts.filter(({ category }) => category === "salt").map(({ modifier }) => modifier), figures(port).join() !== alone.join()], [[3], true]);
  const page = await newPage({ from: town.uuid, to: port.uuid, pick: "road", water: false, miles: null, counted: null });
  same("the new route page greys the whole road", page.choices.map(({ key, shut }) => [key, shut !== ""]), [["road-through", false], ["road", true], ["water", false]]);
  await setShift(port, { routeId: whole()?.id ?? "", category: "salt", byHand: 1 });
  same("a figure typed over it holds it there", [whole()?.written, demandShift(goodsOf(port), "salt")], [true, 1]);
  await removeTradeRoute(only().id);
  same("with a leg gone it leads nowhere and moves nothing", [whole()?.state, demandShift(goodsOf(port), "salt") === 1], ["parted", false]);
  await removeTradeRoute(whole()?.id ?? "");
  same("and what was written can be cleared", whole(), undefined);
  const off = world();
  setWorld({ ...off, settings: { marketsThroughRoutes: false } });
  registerAutomations();
  const { town: one, crossing: two, port: three } = off.places;
  for (const place of [one, three]) Object.assign(goodsOf(place), { reach: { road: 60, water: null } });
  await add(one, two, 25);
  await add(two, three, 26);
  same("off, only the routes entered count", tradeRoutes().map(({ through }) => through), [false, false]);
}

// --- a road too long for its markets, and a shorter one round by another
{
  const held = world();
  setWorld({ ...held, scenes: [] });
  const { town, port, crossing } = held.places;
  await add(town, crossing, 15);
  await add(crossing, port, 15);
  await add(town, port, 60, true);
  same("the long road moves nothing and the short way round does", tradeRoutes().map(({ miles, state, through }) => [miles, state, through]).filter(([, state, through]) => state === "far" || through), [[60, "far", false], [30, "open", true]]);
}

// --- a road that forks at no market
{
  const held = world();
  const scene = mapOf({ town: [300, 300], crossing: [700, 420], port: [1100, 300] }, { roads: [[[300, 300], [700, 320], [1100, 300]], [[700, 320], [700, 420]]], rivers: [] });
  setWorld({ ...held, scenes: [scene] });
  const { town, port, crossing } = held.places;
  await add(town, crossing, 30);
  await add(crossing, port, 30);
  same("the way over the fork lies on the two routes that meet beside it", (await addTradeRoute(town, { marketUuid: port.uuid, miles: 48, water: false })), { error: "routePasses", names: "Crossing" });
}

// --- printed demand counts its routes already
{
  const printed = (/** @type {Record<string, unknown>} */ settings = {}) => {
    const held = fresh({ settings });
    registerAutomations();
    for (const place of [held.places.town, held.places.crossing]) Object.assign(goodsOf(place), { dmProfile: { source: { book: "x" }, rolls: [] } });
    return held.places;
  };
  const { town, crossing, port } = printed({ marketsPrintedDemand: true, marketsRouteDemand: true });
  const own = figures(crossing);
  const { id } = await add(town, crossing, 25);
  same("between two printed markets it moves nothing", [only().state, figures(crossing)], ["counted", own]);
  await add(crossing, port, 26);
  same("a market with demand of its own is moved as ever", tradeRoutes()[1]?.state, "open");
  await changeTradeRoute(id, { counted: false });
  same("unchecked, it moves", [only().state, only().counted], ["open", false]);
  await writeDemand(/** @type {never} */ (crossing), { layer: "base", category: "wool", modifier: 6 });
  same("and stays so when a figure is typed over", only().state, "open");
  const off = printed({ marketsPrintedDemand: false, marketsRouteDemand: true });
  await add(off.town, off.crossing, 25);
  same("off, it moves from the start", only().state, "open");
}

// --- a market changed by another hand has its routes worked out again, at one Judge's seat
{
  const { places: { town, crossing, hill }, people, scene } = fresh();
  const own = figures(crossing);
  await add(town, crossing, 25);
  const users = /** @type {{users: object}} */ (/** @type {unknown} */ (game));
  users.users = { activeGM: { isSelf: false } };
  crossing.system.marketClass = 6;
  await hear("updateActor", crossing, { system: { market: { urbanFamilies: 4 } } });
  holds("another Judge's seat leaves it to the one", figures(crossing).join() !== own.join());
  users.users = { activeGM: { isSelf: true } };
  await hear("updateActor", crossing, { system: { market: { goods: { demandShifts: [] } } } });
  holds("what the routes write themselves starts nothing", figures(crossing).join() !== own.join());
  await hear("updateActor", crossing, { flags: { "acks-extras": { marketClass: 6 } } });
  same("a class that shrinks out of range moves nothing", [only().state, figures(crossing)], ["far", own]);
  crossing.system.marketClass = 5;
  await hear("updateActor", crossing, { system: { market: { marketClassOverride: 5 } } });
  same("and grown back it moves again", figures(crossing), [2, -1, 1, 0, 4]);
  goodsOf(town).demand = rows({ salt: -6 });
  await hear("updateActor", town, { system: { market: { goods: { demand: [] } } } });
  same("so does demand an import writes, and a good it gives no figure moves nothing", figures(crossing), [-3, 0, -2, 3, 1]);
  const copy = market("copy", "Copy", 2, {});
  Object.assign(copy, { updateSource: copy.update });
  Object.assign(goodsOf(copy), structuredClone({ tradeRoutes: goodsOf(town).tradeRoutes, demandShifts: goodsOf(crossing).demandShifts }));
  await hear("preCreateActor", copy);
  same("a copy of a market starts with none of its routes", [goodsOf(copy).tradeRoutes, goodsOf(copy).demandShifts], [[], []]);
  const { ada } = people;
  ada.items = [.../** @type {typeof ada.items} */ (ada.items), .../** @type {typeof ada.items} */ (trader("ada", "Ada", 4, [{ id: "ada-2", markets: ["town", "crossing"], goods: ["wine", "wool"] }]).items)];
  await add(hill, town, 20);
  setWorld({ actors: [crossing, hill, ...Object.values(people)], scenes: [scene] });
  await hear("deleteActor", town);
  same("a deleted market takes what its routes moved", [figures(crossing), goodsOf(crossing).demandShifts], [own, []]);
  const { routes, stranded } = allPage(JUDGE, "");
  same("the Judge still finds the route that lost its market, and the steady ones", [routes.map(({ name, warn }) => [name, warn]), stranded.map(({ key }) => key)], [[["Hill Village", "ACKS-MARKETS.routes.state.gone"]], ["Actor.ada.Item.ada-1", "Actor.ada.Item.ada-2", "Actor.bo.Item.bo-1"]]);
  same("a player finds their own steady one alone", [allPage({ trader: people.bo, judge: false }, "").routes, allPage({ trader: people.bo, judge: false }, "").stranded.map(({ who }) => who)], [[], ["Bo"]]);
}

// --- a market from the library, deleted and brought back
{
  const { places: { town, crossing }, scene } = fresh();
  await add(town, crossing, 20);
  const source = "Compendium.world.places.Actor.crossing";
  setWorld({ actors: [town], scenes: [scene] });
  await hear("deleteActor", Object.assign(crossing, { _stats: { compendiumSource: source } }));
  const held = () => goodsOf(town).tradeRoutes.map(({ marketUuid }) => marketUuid);
  same("a route to a deleted market of the library waits for it", held(), [source]);
  const back = Object.assign(market("back", "Crossing", 5, {}), { _stats: { compendiumSource: source } });
  setWorld({ actors: [town, back], scenes: [scene] });
  await hear("createActor", back);
  same("and leads to it once it is back", held(), [back.uuid]);
}

// --- markets deleted while the routes are worked out
for (const during of ["before its turn", "at its own write"]) {
  const { places: { town, port, crossing }, scene } = fresh();
  await add(town, crossing, 20);
  await add(town, port, 20, true);
  goodsOf(town).demand = rows({ salt: -6 });
  const [write, before] = [port.update, figures(port)];
  const early = during === "before its turn";
  const leave = () => {
    setWorld({ actors: [town, port], scenes: [scene] });
  };
  const refuse = () => Promise.reject(new Error("Actor id [crossing] does not exist in the Actors collection."));
  Object.assign(port, { update: async (/** @type {object} */ changes) => {
    await write.call(port, changes);
    if (early) leave();
  } });
  Object.assign(crossing, { update: () => {
    if (!early) leave();
    return refuse();
  } });
  same(`a market deleted ${during} is passed over`, await evenDemand(), { ok: true });
  holds("and the others are still written", figures(port).join() !== before.join());
  Object.assign(town, { update: refuse });
  same("a write that fails on a market still there is told of", await setShift(town, { routeId: only().id, category: "salt", byHand: 1 }).catch(String), "Error: Actor id [crossing] does not exist in the Actors collection.");
}

// --- a market whose class is not known
{
  const { places: { town, far } } = fresh();
  Object.assign(town.system, { marketClass: null });
  const before = figures(town);
  await addTradeRoute(town, { marketUuid: far.uuid, miles: 5, water: false, kept: true });
  same("kept, it is worked as the smaller of the two, and read first", [figures(far), figures(town).join() !== before.join(), demandOn(JUDGE).uuid], [[1, 1, 1, 1, 1], true, town.uuid]);
  goodsOf(far).demand = rows({ salt: 1 });
  same("a good with no figure at the other market shows none, not a zero", demandOn(JUDGE).rows.map(({ key, mate }) => [key, mate]).filter(([key]) => ["salt", "wool"].includes(key ?? "")), [["salt", "+1"], ["wool", "—"]]);
}

// --- the switch
{
  const { places: { town, crossing } } = fresh({ settings: { marketsRouteDemand: false, marketsRouteMap: false } });
  registerAutomations();
  const before = figures(crossing);
  same("off, no miles are taken from the map", suggestedMiles(town, crossing), null);
  await add(town, crossing, 25);
  same("off, a new route waits for the press", figures(crossing), before);
  await evenDemand();
  holds("and the press works it out", figures(crossing).join() !== before.join());
}

// --- a seat that is no Judge writes nothing
{
  const { places: { town, crossing } } = fresh({ judge: false });
  same("a player adds no route", (await add(town, crossing, 25)).error, "gmOnly");
  same("and none is there", tradeRoutes(), []);
}

// --- steady routes: a good for each market, a limit by level, any distance
{
  const held = { name: "r", markets: ["a", "b"], goods: ["salt", "wool"] };
  same("each good is dealt in at its own market", [["a", "salt"], ["b", "wool"], ["a", "wool"], ["b", "salt"]].map(([marketUuid = "", category = ""]) => Boolean(routeFor([held], { marketUuid, category }))), [true, true, false, false]);
  same("one end is no route", routeFor([{ ...held, markets: ["a", "a"] }], { marketUuid: "a", category: "salt" }), null);
  same("a level wins them one by one", [1, 3, 7, 12].map((level) => routesAllowed({ level, levels: [3, 7, 11], copies: 1, byLevel: true })), [0, 1, 2, 3]);
  same("a power held without the class counts by its copies", routesAllowed({ level: 1, levels: null, copies: 2, byLevel: false }), 2);
  const { places: { town, port, crossing, far }, people: { ada, bo }, scene } = fresh();
  const laid = layRoutes(scene, { routes: [], steadies: steadyRoutes(), picked: "Actor.ada.Item.ada-1" });
  same("each stretch shows who trades over it", laid.stretches.map(({ traders }) => traders.map(({ name }) => name)), [["Ada"], ["Ada", "Bo"]]);
  same("the picked one is drawn last, end to end", [laid.lines.at(-1)?.key, laid.lines.at(-1)?.points[0], laid.lines.at(-1)?.points.at(-1)], ["Actor.ada.Item.ada-1", { x: 300, y: 300 }, { x: 1100, y: 300 }]);
  /** @type {import("../scripts/markets/apps/routes-view.mjs").SteadyDraft} */
  const draft = { key: "", trader: ada.uuid, markets: [port.uuid, town.uuid], goods: ["", ""], impact: null, priceSteps: null };
  const twin = steadyPage(JUDGE, draft);
  same("the same trader and markets the other way round is told of, and can still be set", [twin.twin?.key, twin.can], ["Actor.ada.Item.ada-1", true]);
  same("with other goods at both markets it is a second route, and with one the same it is told of", [["wine", "wool"], ["salt", "wool"], ["wine", ""]].map(([one = "", two = ""]) => Boolean(steadyPage(JUDGE, { ...draft, goods: [one, two] }).twin)), [false, true, true]);
  same("another trader on the road is shown, not warned of", [twin.shares.map(({ name }) => name), steadyPage(JUDGE, { ...draft, trader: bo.uuid }).twin], [["Bo"], null]);
  await ada.setFlag("acks-extras", "markets", { routeLimit: 1 });
  same("at the limit the Judge goes on and the player does not", [steadyPage(JUDGE, { ...draft, markets: [crossing.uuid, far.uuid] }).can, steadyPage({ trader: ada, judge: false }, { ...draft, markets: [crossing.uuid, far.uuid] }).can], [true, false]);
}

// --- who trades over a route, all traders and each covenant apart
{
  const parties = [{ id: "e", name: "Ember", memberUuids: ["Actor.ada"] }, { id: "r", name: "Reed", memberUuids: ["Actor.bo", "Actor.cy"] }];
  const { places: { town, port, crossing }, people: { ada } } = fresh({ parties });
  await add(town, port, 30, true);
  const time = game.time.worldTime;
  town.system.market.marketLog.push({ type: "ventureTrade", time, actorUuid: "Actor.ada", category: "tools", stones: 40 }, { type: "ventureTrade", time, actorUuid: "Actor.cy", category: "salt", stones: 9 });
  port.system.market.marketLog.push({ type: "ventureTrade", time, actorUuid: "Actor.bo", category: "wool", stones: 7 });
  const on = () => trafficOn(only());
  same("a steady trader's sales count; one who sold at one end alone does not", [on().traders.map((one) => one.trader.name), on().total], [["Ada"], 40]);
  town.system.market.marketLog.push({ type: "ventureTrade", time, actorUuid: "Actor.bo", category: "wool", stones: 0 });
  same("one who traded at both ends does", on().shares.map(({ name, stones }) => [name, stones]), [["Ember", 40], ["Reed", 7]]);
  await setLoad(only(), "r", 100);
  same("a load typed for a covenant is its own, and counts in the whole", [on().shares.map(({ stones, byHand }) => [stones, byHand]), on().total], [[[40, false], [100, true]], 140]);
  await setLoad(only(), "r", null);
  same("and the count comes back", on().total, 47);
  // A browser's write takes a while to land, and the next figure is typed meanwhile.
  const slow = (/** @type {Doc} */ doc) => {
    const { update } = doc;
    doc.update = async (changes) => {
      await new Promise((resolve) => {
        setTimeout(resolve, 2);
      });
      return update(changes);
    };
  };
  for (const place of [town, port]) slow(place);
  const route = only();
  await Promise.all([setLoad(route, "e", 137), setLoad(route, "r", 84), changeTradeRoute(route.id, { kept: true })]);
  same("two loads typed in one breath both stay", [on().shares.map(({ stones }) => stones), on().total, only().kept], [[137, 84], 221, true]);
  const { id: routeId } = route;
  await Promise.all([setShift(town, { routeId, category: "salt", byHand: 2 }), setShift(town, { routeId, category: "wool", byHand: 1 }), writeDemand(/** @type {never} */ (town), { layer: "override", category: "wine", modifier: 1 }), writeDemand(/** @type {never} */ (town), { layer: "override", category: "silk", modifier: 2 })]);
  const typed = town.system.market.goods.demandShifts.filter(({ byHand }) => byHand !== null).map(({ category, byHand }) => `${category} ${String(byHand)}`).toSorted((a, b) => a.localeCompare(b));
  same("so do two shifts and two pins", [typed, town.system.market.goods.demandOverrides.map(({ category }) => category)], [["salt 2", "wool 1"], ["wine", "silk"]]);
  await Promise.all([setLoad(route, "e", null), setLoad(route, "r", null)]);
  await add(town, crossing, 25, true);
  const part = () => trafficOn(/** @type {import("../scripts/markets/engine/trade-routes.mjs").Route} */ (tradeRoutes()[1]));
  port.system.market.marketLog.push({ type: "ventureTrade", time, actorUuid: "Actor.ada", category: "salt", stones: 15 });
  const once = part().total;
  ada.items = [...ada.items, ...trader("ada", "Ada", 8, [{ id: "ada-2", markets: ["town", "port"], goods: ["wine", "wool"] }]).items];
  same("what a trader sold past the route's end counts once, however many routes they hold there", [once, part().total], [55, 55]);
}

// --- what a player's window leaves out
{
  const made = world();
  const report = { id: "rep", type: "acks-extras.marketReport", name: "Report", system: { marketUuid: "Actor.crossing", assessorUuid: "Actor.ada", partyId: "default", time: 86_400 * 38, outcome: "true", beliefs: [{ category: "salt", dm: 2, own: 0 }, { category: "wool", dm: -1, own: null }], picks: 0 }, flags: { "acks-extras": { storage: { ownerUuid: "Actor.ada" } } } };
  const house = { id: "house", uuid: "Actor.house", documentName: "Actor", name: "House", img: "", type: "character", items: [report], system: {} };
  setWorld({ ...made, actors: [...made.actors, house], settings: { marketsTradeHouse: house.uuid } });
  const { places: { town, port, crossing }, people: { ada } } = made;
  await add(town, crossing, 25);
  await add(crossing, port, 26);
  await ada.setFlag("acks-extras", "markets", { knownMarkets: [town.uuid, crossing.uuid] });
  const seat = { trader: ada, judge: false };
  same("only the markets the trader has been in", marketsFor(seat).map(({ name }) => name), ["Big Town", "Crossing"]);
  const { routes } = allPage(seat, "");
  same("only the routes between them", routes.map(({ name }) => name).length, 1);
  const page = demandOn(seat, crossing.uuid);
  const row = (/** @type {string} */ good) => page.rows.filter(({ key }) => key === good).flatMap(({ own, shift, now, mate }) => [own, shift, now, mate]);
  same("what was learned shows, the market's own and the shift apart", row("salt"), ["0", "+2", "+2", ""]);
  same("an own figure nobody learned stays unknown", row("wool"), ["", "", "−1", ""]);
  same("goods nobody assessed are counted, not listed", [row("silk"), "unknown" in page && page.unknown !== ""], [[], true]);
}

/* --- a good's mark in a socket, with the icon module and without it --- */
{
  const { glyphOf } = await import("../scripts/markets/apps/route-sockets.mjs");
  const mark = (/** @type {boolean} */ active) => {
    Object.assign(game, { modules: new Map([["game-icons-net", { active }]]) });
    return ["salt", ""].map((key) => typeof glyphOf(key));
  };
  same("an icon file where the icon module is on, a glyph where it is off, for no good too", [mark(true), mark(false)], [["object", "object"], ["string", "string"]]);
}

/* --- the order markets are worked in, over bare figures --- */
{
  /** @type {(places: Record<string, [number, Record<string, number>]>, ways: [string, string, number][]) => Record<string, number>} what each market's salt comes to */
  const worked = (places, ways) => {
    const all = Object.entries(places).map(([uuid, [marketClass, base]]) => ({ uuid, marketClass, base, pins: {} }));
    const { shifts } = evenedOut(all, ways.map(([one, two, miles], i) => ({ id: `w${i}`, ends: [one, two], miles })), { goods: ["salt"], shift: { smaller: 3, equal: 1 } });
    return Object.fromEntries(all.map(({ uuid, base }) => [uuid, (base["salt"] ?? 0) + (shifts.get(uuid) ?? []).reduce((sum, { modifier }) => sum + modifier, 0)]));
  };
  same("of two markets of one class the one closest to the larger goes first", worked({ a: [2, { salt: 0 }], b: [4, { salt: 6 }], c: [4, { salt: -4 }], d: [5, { salt: 0 }] }, [["a", "b", 30], ["a", "c", 20], ["b", "d", 10], ["c", "d", 20]]), { a: 0, b: 3, c: -1, d: 2 });
  same("a good with no figure at one end moves nothing", worked({ a: [2, {}], b: [4, { salt: 4 }] }, [["a", "b", 10]]), { a: 0, b: 4 });
}

console.log(`test-trade-routes: OK (${passed} checks)`);
