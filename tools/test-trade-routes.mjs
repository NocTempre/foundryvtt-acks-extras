// @ts-check
/**
 * Trade routes between markets and traders' steady routes: the way a route
 * follows on its map, the range and the route already there as warnings, what
 * each route moves kept apart from a market's own demand, who trades over one,
 * and what a player's window leaves out. The world and every figure in it are
 * made up; nothing here is a printed value.
 */
import { echoWords, partyFoundry } from "./foundry-mock.mjs";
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
const foundry = partyFoundry({ utils: { randomID: () => `id${++count}` } });
const game = { i18n: echoWords, settings: { get: nothing, register: nothing }, user: { isGM: true }, time: { worldTime: 86_400 * 40 }, actors: [], scenes: [] };
Object.assign(globalThis, { foundry, game, ChatMessage: nothing, CONFIG: {}, CONST: {}, Hooks: { on: nothing, once: nothing, callAll: nothing } });
const { addTradeRoute, changeTradeRoute, removeTradeRoute, setShift, tradeRoutes, evenDemand } = await import("../scripts/markets/engine/trade-routes.mjs");
const { evenedOut } = await import("../scripts/markets/rules/trade-network.mjs");
const { writeDemand } = await import("../scripts/markets/engine/demand.mjs");
const { demandFor } = await import("../scripts/markets/engine/merchandise.mjs");
const { demandShift, ownDemand } = await import("../scripts/markets/rules/demand.mjs");
const { mapsOf } = await import("../scripts/markets/engine/route-ways.mjs");
const { layRoutes, steadyRoutes } = await import("../scripts/markets/engine/route-map.mjs");
const { setLoad, trafficOn } = await import("../scripts/markets/engine/route-traffic.mjs");
const { suggestedMiles } = await import("../scripts/markets/engine/market-miles.mjs");
const { routesAllowed, routeFor } = await import("../scripts/markets/rules/steady-route.mjs");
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

/** @type {(on: object, path: string, value: unknown) => void} */
const put = (on, path, value) => {
  const keys = path.split(".");
  let at = /** @type {Record<string, unknown>} */ (on);
  for (const key of keys.slice(0, -1)) {
    at[key] ??= {};
    at = /** @type {Record<string, unknown>} */ (at[key]);
  }
  at[keys.at(-1) ?? ""] = value;
};

/**
 * A document that takes dotted updates and flags, as the engines write them.
 * @template {object} T
 * @param {T} own
 * @returns {T & Doc}
 */
function doc(own) {
  /** @type {Record<string, Record<string, unknown>>} */
  const flags = {};
  return Object.assign(own, {
    flags,
    getFlag: (/** @type {string} */ scope, /** @type {string} */ key) => flags[scope]?.[key],
    setFlag: (/** @type {string} */ scope, /** @type {string} */ key, /** @type {unknown} */ value) => {
      put(flags, `${scope}.${key}`, value);
      return Promise.resolve();
    },
    update: (/** @type {object} */ changes) => {
      for (const [path, value] of Object.entries(changes)) put(own, path, structuredClone(/** @type {unknown} */ (value)));
      return Promise.resolve();
    },
  });
}

/** @type {(base: Record<string, number>) => Own[]} */
const rows = (base) => Object.entries(base).map(([category, modifier]) => ({ category, modifier }));

/** @type {(id: string, name: string, marketClass: number, base: Record<string, number>) => Market} a market: its class and its own demand by good */
const market = (id, name, marketClass, base) => doc({ id, uuid: `Actor.${id}`, name, img: "", type: "acks-extras.location", items: [], system: { marketClass, market: { goods: { demand: rows(base), demandOverrides: [], demandShifts: [], tradeRoutes: [], actions: [], ventures: [] }, marketLog: [] } } });

/** @type {(id: string, name: string, level: number, routes?: Steady[]) => Being & Doc} a trader and the steady routes they hold */
const trader = (id, name, level, routes = []) => {
  const actor = doc({ id, uuid: `Actor.${id}`, name, img: "", type: "character", hasPlayerOwner: true, isOwner: true, items: /** @type {{id: string}[]} */ ([]), system: { details: { level } } });
  actor.items = routes.map(({ id: item, markets, goods }) => doc({ id: item, type: "acks-extras.tradeRoute", name: item, parent: actor, system: { markets: markets.map((key) => `Actor.${key}`), goods, impact: null, priceSteps: null } }));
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
    id: "map", visible: true, tokenVision: false, background: { src: "" }, tokens, dimensions: { sceneX: 0, sceneY: 0, sceneWidth: 1600, sceneHeight: 1200, size },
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
const add = async (/** @type {Market} */ from, /** @type {Market} */ to, /** @type {number} */ miles) => {
  const answer = await addTradeRoute(from, { marketUuid: to.uuid, miles, water: false });
  return { ...answer, id: answer.id ?? "" };
};
const goodsOf = (/** @type {Market} */ place) => place.system.market.goods;
const figures = (/** @type {Market} */ place) => GOODS.map((good) => demandFor(goodsOf(place), good));

const only = () => /** @type {import("../scripts/markets/engine/trade-routes.mjs").Route} */ (tradeRoutes()[0]);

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
  const long = await newPage({ from: town.uuid, to: port.uuid, pick: "", water: false, miles: null });
  same("a way in range stands first", long.choices.map(({ key, far: over, on }) => [key, over, on]), [["road", true, false], ["road-through", false, true], ["water", false, false]]);
  const none = await newPage({ from: town.uuid, to: far.uuid, pick: "", water: false, miles: null });
  same("where no way is drawn the straight miles stand to be changed", [none.drawn, Number(none.miles?.value) > 0, none.can], [false, true, true]);
  await add(town, crossing, 25);
  const twice = await newPage({ from: crossing.uuid, to: town.uuid, pick: "road", water: false, miles: null });
  same("the same two markets by the same way is told of, and can still be made", [Boolean(twice.held), twice.can, twice.add], [true, true, 'ACKS-MARKETS.routes.addAnyway {"n":0}']);
  const river = await newPage({ from: town.uuid, to: crossing.uuid, pick: "", water: true, miles: null });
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
  same("another trader on the road is shown, not warned of", [twin.shares.map(({ name }) => name), steadyPage(JUDGE, { ...draft, trader: bo.uuid }).twin], [["Bo"], null]);
  await ada.setFlag("acks-extras", "markets", { routeLimit: 1 });
  same("at the limit the Judge goes on and the player does not", [steadyPage(JUDGE, { ...draft, markets: [crossing.uuid, far.uuid] }).can, steadyPage({ trader: ada, judge: false }, { ...draft, markets: [crossing.uuid, far.uuid] }).can], [true, false]);
}

// --- who trades over a route, all traders and each covenant apart
{
  const parties = [{ id: "e", name: "Ember", memberUuids: ["Actor.ada"] }, { id: "r", name: "Reed", memberUuids: ["Actor.bo", "Actor.cy"] }];
  const { places: { town, port } } = fresh({ parties });
  await add(town, port, 30);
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
  const page = demandPage(only(), seat, { at: crossing.uuid, first: 0 });
  const row = (/** @type {string} */ good) => page.rows.filter(({ key }) => key === good).flatMap(({ own, shift, now, mate }) => [own, shift, now, mate]);
  same("what was learned shows, the market's own and the shift apart", row("salt"), ["0", "+2", "+2", ""]);
  same("an own figure nobody learned stays unknown", row("wool"), ["", "", "−1", ""]);
  same("goods nobody assessed are counted, not listed", [row("silk"), "unknown" in page && page.unknown !== ""], [[], true]);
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
