// @ts-check
/**
 * Who trades over a route in a market month and how many stone of goods they
 * carried: every trader's together, and each covenant's own share apart. Read
 * from the two markets' ledgers; the Judge's typed figure for a covenant wins.
 */
import { MARKET_LEDGER, marketLedger } from "../../location/data/market-log.mjs";
import { actorOfUuid } from "../../lib/util.mjs";
import { partiesConfig, partyOf } from "./parties.mjs";
import { steadyRoutes, uses } from "./route-map.mjs";
import { marketMonthStart } from "./trade.mjs";
import { changeTradeRoute } from "./trade-routes.mjs";

/**
 * @typedef {import("./trade-routes.mjs").Route} Route
 * @typedef {import("./trade-routes.mjs").Place} Place
 * @typedef {import("./route-map.mjs").Trader} Trader
 * @typedef {{trader: Trader, partyId: string, goods: string[], stones: number, steady: boolean}} Traffic one trader on the route, `goods` by catalogue key
 * @typedef {{id: string, name: string, stones: number, byHand: boolean}} Share a covenant's part of the load; the whole table's has no name
 * @typedef {{type?: string, time?: number, actorUuid?: string, category?: string, stones?: number}} TradeRow
 */

/**
 * The month's trade over one route.
 * @param {Route} route
 * @returns {{traders: Traffic[], shares: Share[], total: number}}
 */
export function trafficOn({ owner, other, loads }) {
  const month = marketMonthStart();
  const ends = [owner, other].flatMap((place) => (place ? [place] : []));
  const tradesAt = (/** @type {Place} */ place) => /** @type {TradeRow[]} */ (marketLedger(place, MARKET_LEDGER)).filter(({ type, time = 0, category }) => type === "ventureTrade" && time >= month && category);
  const trades = ends.map(tradesAt);
  /** @type {Map<string, Traffic>} */
  const on = new Map();
  const add = (/** @type {Trader} */ trader, /** @type {{goods: string[], stones: number, steady: boolean}} */ { goods, stones, steady }) => {
    const held = on.get(trader.uuid) ?? { trader, partyId: String(partyOf(/** @type {never} */ (trader)).id), goods: [], stones: 0, steady: false };
    on.set(trader.uuid, { ...held, goods: [...new Set([...held.goods, ...goods])], stones: held.stones + stones, steady: held.steady || steady });
  };
  /** @type {Set<string>} */
  const counted = new Set();
  for (const { trader, item, ends: joined } of steadyRoutes()) {
    if (!other || !uses(joined, [owner, other])) continue;
    add(trader, { goods: [...item.system.goods].filter(Boolean), stones: 0, steady: true });
    // One who goes on past this route's end also brings what they traded there, once however many routes they hold to it.
    const past = joined.filter(({ uuid }) => ends.every((place) => place.uuid !== uuid) && !counted.has(`${trader.uuid} ${uuid}`));
    for (const { uuid } of past) counted.add(`${trader.uuid} ${uuid}`);
    const beyond = past.flatMap(tradesAt).filter(({ actorUuid }) => actorUuid === trader.uuid);
    for (const { category = "", stones = 0 } of beyond) add(trader, { goods: [category], stones: Math.max(0, stones), steady: true });
  }
  const atEach = trades.map((rows) => new Set(rows.map(({ actorUuid }) => actorUuid)));
  for (const { actorUuid = "", category = "", stones = 0 } of trades.flat()) {
    const trader = /** @type {Trader | null} */ (/** @type {unknown} */ (actorOfUuid(actorUuid)));
    // A trader of one market alone went by another road, unless a steady route puts them on this one.
    if (trader && (on.has(actorUuid) || atEach.every((seen) => seen.has(actorUuid)))) add(trader, { goods: [category], stones: Math.max(0, stones), steady: false });
  }
  const traders = [...on.values()];
  const typed = new Map(loads.filter((load) => load.month === month).map(({ partyId, stones }) => [partyId, stones]));
  const names = new Map(/** @type {{id: string, name?: string}[]} */ (partiesConfig()).map(({ id, name }) => [id, name ?? id]));
  const shares = [...new Set([...names.keys(), ...typed.keys(), ...traders.map(({ partyId }) => partyId)])].map((id) => ({
    id, name: names.get(id) ?? "", byHand: typed.has(id), stones: typed.get(id) ?? traders.filter(({ partyId }) => partyId === id).reduce((sum, { stones }) => sum + stones, 0),
  }));
  return { traders, shares, total: shares.reduce((sum, { stones }) => sum + stones, 0) };
}

/**
 * Type what a covenant carried this month over the ledgers' count, or null for the count again.
 * @param {Route} route
 * @param {string} partyId
 * @param {number | null} stones
 */
export function setLoad({ id }, partyId, stones) {
  return changeTradeRoute(id, ({ loads }) => ({ loads: loadsWith(loads, partyId, stones) }));
}

/** @type {(loads: import("./trade-routes.mjs").LoadRow[], partyId: string, stones: number | null) => import("./trade-routes.mjs").LoadRow[]} a route's typed loads with a covenant's figure for this month put in, or taken out */
function loadsWith(loads, partyId, stones) {
  const month = marketMonthStart();
  const others = loads.filter((load) => load.partyId !== partyId || load.month !== month).map((load) => ({ partyId: load.partyId, month: load.month, stones: load.stones }));
  return stones === null ? others : [...others, { partyId, month, stones }];
}
