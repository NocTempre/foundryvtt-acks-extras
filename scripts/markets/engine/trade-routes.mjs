// @ts-check
/**
 * The trade routes between markets (JJ p. 203), kept as rows of one of the two
 * markets they join, and the SOLE writer of what each moves demand by
 * (`goods.demandShifts`), worked out afresh over every market from its base.
 * The Judge's alone.
 */
import { automationOn } from "../../lib/automations.mjs";
import { now } from "../../henchmen/time.mjs";
import { evenedOut } from "../rules/trade-network.mjs";
import { marketSets } from "../rules.mjs";
import { printedError, rangeOfTradeFor, routeShift } from "./printed.mjs";

/**
 * @typedef {{category: string, modifier: number}} DemandRow
 * @typedef {import("../rules/trade-network.mjs").ShiftRow & {off?: boolean}} ShiftRow `off` rows keep a figure typed for a route that moves nothing now
 * @typedef {{partyId: string, month: number, stones: number}} LoadRow
 * @typedef {import("../rules/route-way.mjs").StretchEdit} StretchEdit
 * @typedef {{road: string, gp: number | null}} Build the road that could be built along a route: which one, and a price typed over the worked one
 * @typedef {{id: string, marketUuid: string, miles: number, water: boolean, typed: boolean, kept: boolean, loads: LoadRow[], stretches: StretchEdit[], build: Build}} RouteRow
 * @typedef {{demand?: DemandRow[], demandOverrides?: DemandRow[], demandShifts?: ShiftRow[], tradeRoutes?: RouteRow[], reach?: {road: number | null, water: number | null}}} Goods
 * @typedef {{uuid: string, name: string, img?: string, system: {marketClass?: number | null, market?: {goods?: Goods} | null}, update: (changes: object) => Promise<unknown>}} Place
 * @typedef {{ok?: true, error?: string}} Answer
 * @typedef {{marketUuid: string, miles: number, water: boolean, typed?: boolean, kept?: boolean}} NewRoute
 * @typedef {{id: string, owner: Place, other: Place | null, miles: number, water: boolean, typed: boolean, kept: boolean, loads: LoadRow[], stretches: StretchEdit[], build: Build, over: number | null, state: "open" | "far" | "unread" | "noDemand" | "gone" | "unmeasured"}} Route `miles` is 0 until a map or a hand gives them, `over` is the shorter range where the route is longer
 */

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
 * Whether a route moves demand: both markets reach the other by its way or the Judge keeps it, and each has demand of its own to move.
 * @param {Place} owner
 * @param {Place | null} other
 * @param {{miles: number, water: boolean, kept: boolean}} way
 * @returns {Route["state"]}
 */
function stateOf(owner, other, { miles, water, kept }) {
  if (miles === 0) return "unmeasured";
  if (!other) return "gone";
  if (!kept && [owner, other].some((place) => reachOf(place, water) === null)) return "unread";
  if (!kept && overRange([owner, other], { miles, water }) !== null) return "far";
  return [owner, other].every(hasDemand) ? "open" : "noDemand";
}

/**
 * Every route of the world, or those that end at one market.
 * @param {{uuid: string} | null} [place]
 * @returns {Route[]}
 */
export function tradeRoutes(place = null) {
  const all = markets();
  return all.flatMap((owner) => (goodsAt(owner).tradeRoutes ?? []).map(({ id, marketUuid, miles, water, typed, kept, loads, stretches, build }) => {
    const other = all.find(({ uuid }) => uuid === marketUuid) ?? null;
    return { id, owner, other, miles, water, typed, kept, loads, stretches, build, over: overRange([owner, other], { miles, water }), state: stateOf(owner, other, { miles, water, kept }) };
  })).filter(({ owner, other }) => !place || owner.uuid === place.uuid || other?.uuid === place.uuid);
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
 * @param {{id: string, ends: [Place, Place], miles: number}[]} [extra] routes not made yet
 * @returns {Promise<ReturnType<typeof evenedOut> | null>} null while the page is not imported
 */
export async function workedShifts(extra = []) {
  const shift = await loadShift();
  if (!shift) return null;
  const places = markets();
  const goods = [...new Set(places.flatMap((place) => [...goodsAt(place).demand ?? [], ...goodsAt(place).demandOverrides ?? []]).map(({ category }) => category))];
  const open = tradeRoutes().flatMap(({ id, owner, other, miles, state }) => (state === "open" && other ? [{ id, ends: /** @type {[Place, Place]} */ ([owner, other]), miles }] : []));
  const links = [...open, ...extra].map(({ id, ends: [one, two], miles }) => ({ id, ends: /** @type {[string, string]} */ ([one.uuid, two.uuid]), miles }));
  const typed = new Map(places.flatMap((place) => (goodsAt(place).demandShifts ?? []).map(({ routeId, category, byHand }) => [`${routeId} ${place.uuid} ${category}`, byHand])));
  return evenedOut(places.map((place) => ({ uuid: place.uuid, marketClass: classRank(place), base: byGood(goodsAt(place).demand), pins: byGood(goodsAt(place).demandOverrides) })), links, {
    goods, shift, hand: (routeId, uuid, good) => typed.get(`${routeId} ${uuid} ${good}`) ?? null,
  });
}

/**
 * Work out what every route moves and write what changed. With no page imported nothing is touched.
 * @returns {Promise<Answer>}
 */
export async function evenDemand() {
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
export async function afterDemandWrite() {
  if (!automationOn("marketsRouteDemand") || !await loadShift()) return { ok: true };
  return evenDemand();
}

/**
 * Write one market's routes, and work demand out again.
 * @param {Place} place
 * @param {(rows: RouteRow[]) => RouteRow[]} change
 * @returns {Promise<Answer>}
 */
async function writeRoutes(place, change) {
  const rows = /** @type {(RouteRow & {toObject?: () => RouteRow})[]} */ (goodsAt(place).tradeRoutes ?? []);
  await writeMarket(place, { "system.market.goods.tradeRoutes": change(rows.map((row) => row.toObject?.() ?? { ...row })) });
  return afterDemandWrite();
}

/**
 * Add a route from one market to another. Range and a route already there are for the caller to warn of.
 * @param {Place} place
 * @param {NewRoute} route
 * @returns {Promise<Answer & {id?: string}>}
 */
export async function addTradeRoute(place, { marketUuid, miles, water, typed = false, kept = false }) {
  if (!game.user.isGM) return { error: "gmOnly" };
  if (!marketUuid || marketUuid === place.uuid || Number.isNaN(miles) || miles <= 0) return { error: "routeIncomplete" };
  const id = foundry.utils.randomID();
  return { ...await writeRoutes(place, (rows) => [...rows, { id, marketUuid, miles, water, typed, kept, loads: [], stretches: [], build: { ...NO_BUILD } }]), id };
}

/**
 * Change a route where it is kept.
 * @param {string} id
 * @param {Partial<Omit<RouteRow, "id" | "marketUuid">>} changes
 * @returns {Promise<Answer>}
 */
export async function changeTradeRoute(id, changes) {
  if (!game.user.isGM) return { error: "gmOnly" };
  const route = tradeRoutes().find((held) => held.id === id);
  if (!route || (changes.miles ?? 1) <= 0) return { error: "routeIncomplete" };
  return writeRoutes(route.owner, (rows) => rows.map((row) => (row.id === id ? { ...row, ...changes } : row)));
}

/**
 * Take a route away, from whichever end holds it, with all it moved.
 * @param {string} id
 * @returns {Promise<Answer>}
 */
export async function removeTradeRoute(id) {
  if (!game.user.isGM) return { error: "gmOnly" };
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
export async function setShift(place, { routeId, category, byHand }) {
  if (!game.user.isGM) return { error: "gmOnly" };
  const rows = plainShifts(goodsAt(place).demandShifts);
  const held = rows.find((row) => row.routeId === routeId && row.category === category);
  if (held) held.byHand = byHand;
  else if (byHand !== null) rows.push({ routeId, category, modifier: 0, byHand, off: false });
  await writeMarket(place, { "system.market.goods.demandShifts": rows });
  return afterDemandWrite();
}
