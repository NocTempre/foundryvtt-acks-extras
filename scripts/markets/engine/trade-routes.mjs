// @ts-check
/**
 * The trade routes between markets (JJ p. 203), kept as rows of one of the two
 * markets they join, and the SOLE writer of what each moves demand by
 * (`goods.demandShifts`), worked out afresh over every market from its base.
 * Only a route between neighbours is entered. One that passes other markets is
 * read off those (`through`), and has a row of its own only for what a hand
 * wrote over it. `new-route.mjs` makes the rows. The Judge's alone.
 */
import { automationOn } from "../../lib/automations.mjs";
import { serialLane } from "../../lib/lanes.mjs";
import { now } from "../../henchmen/time.mjs";
import { cookbookId } from "../../lib/library.mjs";
import { reachedFrom } from "../rules/through-routes.mjs";
import { evenedOut } from "../rules/trade-network.mjs";
import { marketSets } from "../rules.mjs";
import { printedError, rangeOfTradeFor, routeShift } from "./printed.mjs";

/**
 * @typedef {{category: string, modifier: number}} DemandRow
 * @typedef {import("../rules/trade-network.mjs").ShiftRow & {off?: boolean}} ShiftRow `off` rows keep a figure typed for a route that moves nothing now
 * @typedef {{partyId: string, month: number, stones: number}} LoadRow
 * @typedef {import("../rules/route-way.mjs").StretchEdit} StretchEdit
 * @typedef {{road: string, gp: number | null}} Build the road that could be built along a route: which one, and a price typed over the worked one
 * @typedef {{id: string, marketUuid: string, miles: number, water: boolean, typed: boolean, kept: boolean, counted?: boolean | null, through?: boolean, loads: LoadRow[], stretches: StretchEdit[], build: Build}} RouteRow `through` marks what a hand wrote over a route read off others
 * @typedef {{demand?: DemandRow[], demandOverrides?: DemandRow[], demandShifts?: ShiftRow[], tradeRoutes?: RouteRow[], reach?: {road: number | null, water: number | null}, dmProfile?: {source?: object | null, rolls?: object[]}}} Goods
 * @typedef {{uuid: string, name: string, img?: string, system: {marketClass?: number | null, market?: {goods?: Goods} | null}, update: (changes: object) => Promise<unknown>}} Place
 * @typedef {{ok?: true, error?: string}} Answer
 * @typedef {{owner: Place, row: RouteRow}} Held a route's row and the market that keeps it
 * @typedef {{id: string, owner: Place, other: Place | null, miles: number, water: boolean, typed: boolean, kept: boolean, counted: boolean, through: boolean, via: Place[], legs: string[], written: boolean, loads: LoadRow[], stretches: StretchEdit[], build: Build, over: number | null, state: "open" | "counted" | "far" | "unread" | "noDemand" | "gone" | "unmeasured" | "parted"}} Route `miles` is 0 until a map or a hand gives them, `over` is the shorter range where the route is longer, `counted` one the markets' printed figures hold already; a `through` route passes the markets `via` by the routes `legs`, and is `written` once a hand changed it
 */

/**
 * The one queue of writes to the markets' routes, their demand and what moves it: each reads the rows as the write before
 * left them. A write queued from inside another would wait on itself, so what runs in it calls `evenOut` and `evenAfter`.
 */
export const routesTurn = serialLane();

/** @type {Build} */
export const NO_BUILD = Object.freeze({ road: "", gp: null });

/** @returns {Place[]} every market of the world */
export const markets = () => /** @type {Place[]} */ (/** @type {unknown} */ ([...game.actors].filter((actor) => "market" in actor.system)));

/** @returns {Place[]} the places a market is open at now */
export const openMarkets = () => markets().filter(({ system }) => Boolean(system.market));

/**
 * Write on a market, unless it was deleted or made again under its id meanwhile: that change works the routes out afresh.
 * @param {Place} place
 * @param {object} changes
 */
export async function writeMarket(place, changes) {
  const stands = () => markets().includes(place);
  if (!stands()) return;
  try {
    await place.update(changes);
  } catch (error) {
    if (stands()) throw error;
  }
}

/** @type {(place: Place) => Goods} */
export const goodsAt = (place) => place.system.market?.goods ?? {};

/** @type {(place: Place) => number} a market's class as it is ranked, the largest first; one with no class stands below every other */
export const classRank = ({ system }) => system.marketClass ?? Number.MAX_SAFE_INTEGER;

/** @type {(place: Place) => boolean} whether a market has any figure a route could move or move toward */
export const hasDemand = (place) => [goodsAt(place).demand, goodsAt(place).demandOverrides].some((rows) => rows?.length);

/** The page's figures, once its documents are loaded. */
const loadShift = async () => {
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["generator"]).load();
  return /** @type {import("../rules/trade-network.mjs").Shift | null} */ (routeShift());
};

/**
 * How far a market's trade reaches by one way: the Judge's own figure, else its class's, or null while its class or the page is unread (JJ p. 203).
 * @param {Place} place
 * @param {boolean} water
 * @returns {number | null}
 */
export function reachOf(place, water) {
  const by = water ? "water" : "road";
  return goodsAt(place).reach?.[by] ?? rangeOfTradeFor(place.system.marketClass ?? 0)?.[by] ?? null;
}

/**
 * Write how far a market trades by one way, null for its class's range again.
 * @param {Place} place
 * @param {boolean} water
 * @param {number | null} miles
 * @returns {Promise<Answer>}
 */
export async function setReach(place, water, miles) {
  if (!game.user.isGM) return { error: "gmOnly" };
  await place.update({ [`system.market.goods.reach.${water ? "water" : "road"}`]: miles });
  return afterDemandWrite();
}

/**
 * The shorter range of two markets where the way between them is longer, else null.
 * @param {(Place | null)[]} ends
 * @param {{miles: number, water: boolean}} way
 * @returns {number | null}
 */
export function overRange(ends, { miles, water }) {
  const short = ends.flatMap((place) => (place ? [reachOf(place, water) ?? Infinity] : [])).filter((range) => miles > range);
  return short.length ? Math.min(...short) : null;
}

/**
 * Whether a market's own demand came off a book's page, a figure typed over it since included. Demand rolled up in its place is not printed.
 * @type {(place: Place) => boolean}
 */
export function demandPrinted(place) {
  const { demand, dmProfile } = goodsAt(place);
  if (!demand?.length || dmProfile?.rolls?.length) return false;
  return Boolean(dmProfile?.source ?? cookbookId(/** @type {Parameters<typeof cookbookId>[0]} */ (/** @type {unknown} */ (place))));
}

/** @type {(ends: (Place | null)[]) => boolean} whether a route between two markets counts as in their printed figures until a hand says otherwise */
export const countedAtFirst = (ends) => automationOn("marketsPrintedDemand") && ends.every((place) => place !== null && demandPrinted(place));

/**
 * Whether a route moves demand: both markets reach the other by its way or the Judge keeps it, each has demand of its own to move, and no printed figure counts it already.
 * @param {Place} owner
 * @param {Place | null} other
 * @param {{miles: number, water: boolean, kept: boolean, counted: boolean}} way
 * @returns {Route["state"]}
 */
function stateOf(owner, other, { miles, water, kept, counted }) {
  if (!other) return miles === 0 ? "unmeasured" : "gone";
  if (miles === 0) return "unmeasured";
  if (!kept && [owner, other].some((place) => reachOf(place, water) === null)) return "unread";
  if (!kept && overRange([owner, other], { miles, water }) !== null) return "far";
  if (![owner, other].every(hasDemand)) return "noDemand";
  return counted ? "counted" : "open";
}

/** @returns {Held[]} every route's row, those written over a route read off others included */
export const heldRoutes = () => markets().flatMap((owner) => (goodsAt(owner).tradeRoutes ?? []).map((row) => ({ owner, row })));

/** @type {(held: Held, other: Place | null) => Route} a row as a route */
function routeOf({ owner, row: { id, miles, water, typed, kept, counted, loads, stretches, build } }, other) {
  const way = { miles, water, kept, counted: counted ?? countedAtFirst([owner, other]) };
  return { id, owner, other, ...way, typed, through: false, via: [], legs: [], written: true, loads, stretches, build, over: overRange([owner, other], way), state: stateOf(owner, other, way) };
}

/** @type {(ends: string[], water: boolean) => string} two markets and the way between them, whichever is named first */
const pairOf = (ends, water) => `${water ? "water" : "road"}:${ends.toSorted((a, b) => a.localeCompare(b)).join("+")}`;

/** @type {(id: string, marketUuid: string, water: boolean) => RouteRow} what stands for a route read off others that no hand has changed */
const bareRow = (id, marketUuid, water) => ({ id, marketUuid, miles: 0, water, typed: false, kept: false, counted: null, through: true, loads: [], stretches: [], build: { ...NO_BUILD } });

/**
 * The routes that pass other markets, read off those entered: each in both markets' range or changed by a hand, and none where a route entered joins the two already.
 * @param {Route[]} entered
 * @param {Held[]} written the rows a hand wrote over such a route
 * @param {{uuid: string} | null} place only those that end here
 * @returns {Route[]}
 */
function throughRoutes(entered, written, place) {
  const all = new Map(markets().map((market) => [market.uuid, market]));
  const legs = entered.flatMap(({ id, owner, other, miles, water }) => (other && miles > 0 ? [{ id, ends: /** @type {[string, string]} */ ([owner.uuid, other.uuid]), miles, water }] : []));
  // A road too long for its markets does not stand in the way of a shorter one round by another.
  const direct = new Set(entered.flatMap(({ owner, other, miles, water, state }) => (other && miles > 0 && state !== "far" ? [pairOf([owner.uuid, other.uuid], water)] : [])));
  const rows = new Map(written.map((held) => [pairOf([held.owner.uuid, held.row.marketUuid], held.row.water), held]));
  /** @type {Map<string, Route>} */
  const found = new Map();
  const read = automationOn("marketsThroughRoutes");
  const starts = place ? [place.uuid] : [...new Set(legs.flatMap(({ ends }) => ends))];
  for (const [from, water] of starts.flatMap((uuid) => [false, true].map((by) => /** @type {const} */ ([uuid, by])))) {
    for (const { to, miles, via, legs: taken } of reachedFrom(from, legs, water)) {
      const pair = pairOf([from, to], water);
      const [one = "", two = ""] = [from, to].toSorted((a, b) => a.localeCompare(b));
      const held = rows.get(pair) ?? (read ? { owner: /** @type {Place} */ (all.get(one)), row: bareRow(`through:${pair}`, two, water) } : null);
      if (!held || direct.has(pair) || found.has(pair)) continue;
      const route = routeOf({ ...held, row: { ...held.row, miles: held.row.typed ? held.row.miles : miles } }, all.get(held.row.marketUuid) ?? null);
      const passed = (held.owner.uuid === from ? via : via.toReversed()).flatMap((uuid) => all.get(uuid) ?? []);
      // One no hand has touched is listed only where it could move demand or carry a trader's goods.
      if (rows.has(pair) || !["far", "unread"].includes(route.state)) found.set(pair, { ...route, through: true, via: passed, legs: held.owner.uuid === from ? taken : taken.toReversed(), written: rows.has(pair) });
    }
  }
  const parted = [...rows].filter(([pair]) => !found.has(pair) && !direct.has(pair)).map(([, held]) => {
    const route = routeOf(held, all.get(held.row.marketUuid) ?? null);
    return /** @type {Route} */ ({ ...route, through: true, state: route.state === "gone" ? "gone" : "parted" });
  });
  return [...found.values(), ...parted];
}

/**
 * The routes between neighbours, each with a row of its own.
 * @param {Held[]} [extra] routes not made yet, counted in
 * @returns {Route[]}
 */
export function enteredRoutes(extra = []) {
  const all = new Map(markets().map((market) => [market.uuid, market]));
  return [...heldRoutes(), ...extra].filter(({ row }) => !row.through).map((held) => routeOf(held, all.get(held.row.marketUuid) ?? null));
}

/**
 * Every route of the world, or those that end at one market: those entered, then those that pass other markets.
 * @param {{uuid: string} | null} [place]
 * @param {Held[]} [extra] routes not made yet, counted in
 * @returns {Route[]}
 */
export function tradeRoutes(place = null, extra = []) {
  const entered = enteredRoutes(extra);
  const written = [...heldRoutes(), ...extra].filter(({ row }) => row.through);
  return [...entered, ...throughRoutes(entered, written, place)].filter(({ owner, other }) => !place || owner.uuid === place.uuid || other?.uuid === place.uuid);
}

/**
 * The routes that join the same two markets, nearest first.
 * @param {string} one
 * @param {string} two
 * @returns {Route[]}
 */
export const routesJoining = (one, two) => tradeRoutes({ uuid: one }).filter(({ owner, other }) => owner.uuid === two || other?.uuid === two).sort((a, b) => a.miles - b.miles || a.id.localeCompare(b.id));

/** @type {(rows: DemandRow[] | undefined) => Record<string, number>} */
const byGood = (rows) => Object.fromEntries((rows ?? []).map(({ category, modifier }) => [category, modifier]));

/** @type {(rows: ShiftRow[] | undefined) => ShiftRow[]} */
const plainShifts = (rows) => (rows ?? []).map(({ routeId, category, modifier, byHand, off = false }) => ({ routeId, category, modifier, byHand, off }));

/**
 * What every route of the world moves by, over the markets as they stand, `extra` routes counted in.
 * @param {Held[]} [extra] routes not made yet
 * @returns {Promise<ReturnType<typeof evenedOut> | null>} null while the page is not imported
 */
export async function workedShifts(extra = []) {
  const shift = await loadShift();
  if (!shift) return null;
  const places = markets();
  const goods = [...new Set(places.flatMap((place) => [...goodsAt(place).demand ?? [], ...goodsAt(place).demandOverrides ?? []]).map(({ category }) => category))];
  const open = tradeRoutes(null, extra).flatMap(({ id, owner, other, miles, state }) => (state === "open" && other ? [{ id, ends: /** @type {[Place, Place]} */ ([owner, other]), miles }] : []));
  const links = open.map(({ id, ends: [one, two], miles }) => ({ id, ends: /** @type {[string, string]} */ ([one.uuid, two.uuid]), miles }));
  const typed = new Map(places.flatMap((place) => (goodsAt(place).demandShifts ?? []).map(({ routeId, category, byHand }) => [`${routeId} ${place.uuid} ${category}`, byHand])));
  return evenedOut(places.map((place) => ({ uuid: place.uuid, marketClass: classRank(place), base: byGood(goodsAt(place).demand), pins: byGood(goodsAt(place).demandOverrides) })), links, {
    goods, shift, hand: (routeId, uuid, good) => typed.get(`${routeId} ${uuid} ${good}`) ?? null,
  });
}

/**
 * Work out what every route moves and write what changed. With no page imported nothing is touched.
 * @returns {Promise<Answer>}
 */
export const evenDemand = () => routesTurn(evenOut);

/** @returns {Promise<Answer>} `evenDemand`, inside a turn */
async function evenOut() {
  if (!game.user.isGM) return { error: "gmOnly" };
  const worked = await workedShifts();
  if (!worked) return /** @type {Answer} */ (printedError("tradeRouteProse"));
  const routes = new Set(tradeRoutes().map(({ id }) => id));
  for (const place of markets()) {
    const held = plainShifts(goodsAt(place).demandShifts);
    const fresh = (worked.shifts.get(place.uuid) ?? []).map((row) => ({ ...row, off: false }));
    // A figure typed for a route that is shut for now waits on it, moving nothing.
    const waiting = held.filter(({ routeId, category, byHand }) => byHand !== null && routes.has(routeId) && fresh.every((row) => row.routeId !== routeId || row.category !== category)).map((row) => ({ ...row, off: true }));
    const rows = [...fresh, ...waiting];
    if (JSON.stringify(rows) === JSON.stringify(held)) continue;
    await writeMarket(place, { "system.market.goods.demandShifts": rows, "system.market.goods.demandDerivedTime": now() });
  }
  return { ok: true };
}

/**
 * Even demand out again after a market's base, pins or routes changed, where the switch is on.
 * @returns {Promise<Answer>}
 */
export const afterDemandWrite = () => routesTurn(evenAfter);

/** @returns {Promise<Answer>} `afterDemandWrite`, inside a turn */
async function evenAfter() {
  if (!automationOn("marketsRouteDemand") || !await loadShift()) return { ok: true };
  return evenOut();
}

/**
 * Write one market's routes, and work demand out again. Runs inside a turn.
 * @param {Place} place
 * @param {(rows: RouteRow[]) => RouteRow[]} change
 * @returns {Promise<Answer>}
 */
export async function writeRoutes(place, change) {
  const rows = /** @type {(RouteRow & {toObject?: () => RouteRow})[]} */ (goodsAt(place).tradeRoutes ?? []);
  await writeMarket(place, { "system.market.goods.tradeRoutes": change(rows.map((row) => row.toObject?.() ?? { ...row })) });
  return evenAfter();
}

/**
 * Change a route where it is kept. A change worked out from what the route holds is a function of it, called on its turn.
 * One read off others takes a row of its own with its first change, which holds for the whole way.
 * @typedef {Partial<Omit<RouteRow, "id" | "marketUuid" | "water" | "through">>} RouteChange
 * @param {string} id
 * @param {RouteChange | ((route: Route) => RouteChange)} change
 * @returns {Promise<Answer>}
 */
export async function changeTradeRoute(id, change) {
  if (!game.user.isGM) return { error: "gmOnly" };
  return routesTurn(alter, id, change);
}

/** @type {typeof changeTradeRoute} `changeTradeRoute`, inside a turn */
async function alter(id, change) {
  const route = tradeRoutes().find((held) => held.id === id);
  if (!route?.other && !route?.written) return { error: "routeIncomplete" };
  const changes = typeof change === "function" ? change(route) : change;
  if ((changes.miles ?? 1) <= 0) return { error: "routeIncomplete" };
  const { owner, other, miles, water, written } = route;
  const bare = written ? [] : [{ ...bareRow(id, other?.uuid ?? "", water), miles }];
  return writeRoutes(owner, (rows) => [...rows, ...bare].map((row) => (row.id === id ? { ...row, ...changes } : row)));
}

/**
 * Write over the whole way between two markets as other routes give it, whether or not it is in their range. Runs inside a turn.
 * @param {[Place, Place]} ends
 * @param {boolean} water
 * @param {Partial<RouteRow>} changes
 * @returns {Promise<Answer & {id?: string}>}
 */
export async function writeThrough([one, two], water, changes) {
  const held = routesJoining(one.uuid, two.uuid).find((route) => route.through && route.water === water);
  const id = held?.id ?? `through:${pairOf([one.uuid, two.uuid], water)}`;
  if (held) return { ...await alter(id, changes), id };
  return { ...await writeRoutes(one, (rows) => [...rows, { ...bareRow(id, two.uuid, water), ...changes }]), id };
}

/** @type {(id: string) => Promise<unknown>} `holdRoute`, inside a turn */
const hold = async (id) => (tradeRoutes().some((route) => route.id === id && !route.written) ? alter(id, {}) : null);

/** @type {(id: string) => Promise<unknown>} keep a route read off others while something hangs on it, though its legs or its range change */
export const holdRoute = (id) => routesTurn(hold, id);

/**
 * Take a route away, from whichever end holds it, with all it moved. Of one read off others only what a hand wrote over it goes.
 * @param {string} id
 * @returns {Promise<Answer>}
 */
export async function removeTradeRoute(id) {
  return game.user.isGM ? routesTurn(takeAway, id) : { error: "gmOnly" };
}

/** @type {(id: string) => Promise<Answer>} `removeTradeRoute`, inside a turn */
async function takeAway(id) {
  const route = tradeRoutes().find((held) => held.id === id);
  if (!route) return { ok: true };
  for (const place of markets()) {
    const held = plainShifts(goodsAt(place).demandShifts);
    const left = held.filter(({ routeId }) => routeId !== id);
    if (left.length < held.length) await writeMarket(place, { "system.market.goods.demandShifts": left });
  }
  return writeRoutes(route.owner, (rows) => rows.filter((row) => row.id !== id));
}

/**
 * Type a figure over what a route moves one good by at one of its markets, or null for the worked figure again.
 * @param {Place} place
 * @param {{routeId: string, category: string, byHand: number | null}} shift
 * @returns {Promise<Answer>}
 */
export async function setShift(place, shift) {
  return game.user.isGM ? routesTurn(typeShift, place, shift) : { error: "gmOnly" };
}

/** @type {typeof setShift} `setShift`, inside a turn */
async function typeShift(place, { routeId, category, byHand }) {
  if (byHand !== null) await hold(routeId);
  const rows = plainShifts(goodsAt(place).demandShifts);
  const held = rows.find((row) => row.routeId === routeId && row.category === category);
  if (held) held.byHand = byHand;
  else if (byHand !== null) rows.push({ routeId, category, modifier: 0, byHand, off: false });
  await writeMarket(place, { "system.market.goods.demandShifts": rows });
  return evenAfter();
}
