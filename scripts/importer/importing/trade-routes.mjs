// @ts-check
/* global game, ui */
/**
 * Importing runtime: the trade routes a book's page states, written on the
 * market each starts from, in the row a Judge's own route is kept in. The page
 * gives the two markets and whether trade goes by road or by water; the miles
 * are the map's, taken once both markets stand on one (`markets/engine/printed-routes.mjs`).
 * A pair a route already joins by that way is left as it is. A town two books
 * print takes one route, also where the library still holds a place for each.
 */
import { notifyGuidance } from "../../lib/notify.mjs";
import { NO_BUILD } from "../../markets/engine/trade-routes.mjs";
import { stableDocId } from "../adventure-binding.mjs";
import { notice } from "../notice.mjs";
import { placePairs } from "../place-pair.mjs";
import { marketPlaceId } from "../poi-binding.mjs";
import { openRegionBook } from "../region-press.mjs";
import { settleKeys } from "./region-terrain.mjs";
import { data } from "./state.mjs";
import { importedActor } from "./target.mjs";

/**
 * @typedef {import("../../markets/engine/trade-routes.mjs").Place} Place
 * @typedef {import("../../markets/engine/trade-routes.mjs").RouteRow} RouteRow
 * @typedef {{joins: [string, string][]}} Printed the pairs of markets one passage joins, by their keys in the book's demand tables
 * @typedef {{entries: Record<string, object>, tradeRoutes?: Record<string, Printed>}} Cookbook
 */

/** @type {(place: Place) => RouteRow[]} */
const rowsOf = (place) => (place.system.market?.goods?.tradeRoutes ?? []).map((row) => /** @type {RouteRow & {toObject?: () => RouteRow}} */ (row).toObject?.() ?? { ...row });

/** @type {(from: Place[], to: Place[], water: boolean) => boolean} whether a route from one town already leads to another by that way */
const joined = (from, to, water) => from.some((place) => rowsOf(place).some((row) => to.some(({ uuid }) => row.marketUuid === uuid) && row.water === water));

/**
 * Every place that stands for a town, the latest printing's first: one, unless the library made two before their books' rows were paired.
 * @param {Map<string, {group: string[]}>} pairs
 * @param {string} placeId
 * @returns {Promise<Place[]>}
 */
async function placesOf(pairs, placeId) {
  const held = await Promise.all([...(pairs.get(placeId)?.group ?? [placeId])].reverse().map((id) => importedActor(id, { copies: false })));
  return [...new Set(/** @type {Place[]} */ (/** @type {unknown} */ (held.filter(Boolean))))];
}

/**
 * One printed route, written on the market it starts from.
 * @param {Place[]} starts the places that stand for the one town (`placesOf`)
 * @param {Place[]} goals those of the other
 * @param {{id: string, water: boolean}} route
 * @returns {Promise<"made"|"kept"|"waiting">}
 */
async function layRoute(starts, goals, { id, water }) {
  const [[from], [to]] = [starts, goals];
  if (!from || !to) return "waiting";
  if (joined(starts, goals, water) || joined(goals, starts, water)) return "kept";
  const row = { id, marketUuid: to.uuid, miles: 0, water, typed: false, kept: false, stretches: [], build: { ...NO_BUILD }, loads: [] };
  await from.update({ "system.market.goods.tradeRoutes": [...rowsOf(from), row] });
  return "made";
}

/**
 * GM: the routes the open books state, on the markets the import made.
 * @param {{quiet?: boolean}} [options] `quiet` inside the import chain
 * @returns {Promise<{made: number, kept: number, waiting: number, unread: number}>} `waiting` counts pairs a market of which is not imported, `unread` passages the open copy does not hold
 */
export async function importTradeRoutes({ quiet = false } = {}) {
  const counts = { made: 0, kept: 0, waiting: 0, unread: 0 };
  if (!game.user.isGM) {
    if (!quiet) notifyGuidance("warn", notice("gmActors"));
    return counts;
  }
  const books = /** @type {Map<string, Cookbook>} */ (/** @type {unknown} */ (data.books));
  const pairs = placePairs(data.books);
  for (const [bookId, { entries, tradeRoutes = {} }] of books) {
    if (!openRegionBook(bookId)) continue;
    for (const [id, { joins }] of Object.entries(tradeRoutes)) {
      const { key: way } = await settleKeys([id]);
      if (way === null) {
        counts.unread++;
        continue;
      }
      const water = way === "water";
      for (const ends of joins) {
        const [from = [], to = []] = await Promise.all(ends.map((market) => placesOf(pairs, marketPlaceId(bookId, market, entries))));
        counts[await layRoute(from, to, { id: stableDocId(`${id}:${ends.join("-")}`), water })]++;
      }
    }
  }
  // Read here, since the map's ways reach for the running game and the compiler loads this file outside it.
  if (counts.made > 0) await (await import("../../markets/engine/printed-routes.mjs")).settlePrintedRoutes();
  if (!quiet || counts.unread > 0) ui.notifications.info(notice("tradeRoutes", counts));
  return counts;
}
