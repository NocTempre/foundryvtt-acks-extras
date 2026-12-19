// @ts-check
/**
 * Asking a market for all its scarce goods at once (RR 124): every mundane
 * good with only a chance of being here this month is rolled for one party,
 * as a purchase of it would roll it, and the answers stand for the month.
 */
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { judgeDeclares, registerHandler, senderOwns } from "../../lib/sockets.mjs";
import { actorAt } from "../../lib/util.mjs";
import { marketSets, refuseAnswer } from "../rules.mjs";
import { serializeMarketWrite } from "./market-writes.mjs";
import { availabilityFor, awayFromMarket, buildCatalog, goodsOf, resolveMonthlyAvailability } from "./trade.mjs";
import { dispatchVenture } from "./ventures.mjs";

/**
 * @typedef {import("./haggling.mjs").Market} Market
 * @typedef {{actorUuid: string, requestUserId?: string | null}} AskPayload
 * @typedef {{error: string, [detail: string]: unknown} | {ok: true, found: number, asked: number}} AskAnswer
 * @typedef {{name: string, costGp: number, magic: boolean, held?: boolean}} ListedGood
 * @typedef {{bought: number, sold: number}} LedgerRow
 * @typedef {{error: string} | {error?: undefined, existRow: {exists: boolean} | null}} MonthState
 */

/**
 * @param {string} error
 * @returns {AskAnswer}
 */
const err = (error) => ({ error });

/**
 * The listed goods a buyer has yet to ask this market for.
 * @param {unknown} location
 * @param {unknown} trader
 * @param {ListedGood[]} rows
 * @returns {ListedGood[]}
 */
const unaskedGoods = (location, trader, rows) =>
  rows.filter((row) => {
    if (row.magic || row.held) return false;
    /** @type {unknown} */
    const answer = availabilityFor(location, { itemName: row.name, costGp: row.costGp, trader: /** @type {never} */ (trader) });
    return /** @type {{status: string}} */ (answer).status === "pending";
  });

/**
 * `askScarce` run inside the market's write chain. The goods are the ones the
 * asking user's own shop lists, at the cost that shop shows.
 * @param {Market} location
 * @param {AskPayload} payload
 * @returns {Promise<AskAnswer>}
 */
async function writeAsk(location, { actorUuid, requestUserId = null }) {
  const place = /** @type {Actor} */ (/** @type {unknown} */ (location));
  await ensureMarketClass(place);
  /** @type {unknown} */
  const buyer = await actorAt(actorUuid);
  if (!buyer) return err("noBuyer");
  const trader = /** @type {never} */ (buyer);
  if (!senderOwns(requestUserId, trader)) return err("notYours");
  /** @type {unknown} */
  const refusal = awayFromMarket(trader, location, requestUserId);
  const away = /** @type {AskAnswer | null} */ (refusal);
  if (away) return away;
  const listed = /** @type {ListedGood[]} */ (await buildCatalog(place, { gm: judgeDeclares(requestUserId) }));
  const asked = unaskedGoods(location, trader, listed);
  if (!asked.length) return { ok: true, found: 0, asked: 0 };
  /** @type {unknown} */
  const copy = goodsOf(location);
  const goods = /** @type {{ledger: LedgerRow[], existenceRolls: object[], totals: object[], partyMonths: object[]}} */ (copy);
  let found = 0;
  for (const row of asked) {
    /** @type {unknown} */
    const answer = await resolveMonthlyAvailability(location, goods, { itemData: { name: row.name }, bandValueGp: row.costGp, trader, direction: "bought" });
    const state = /** @type {MonthState} */ (answer);
    if (state.error !== undefined) return err(state.error);
    if (state.existRow?.exists) found += 1;
  }
  await location.update({
    "system.market.goods.ledger": goods.ledger.filter((row) => row.bought || row.sold),
    "system.market.goods.existenceRolls": goods.existenceRolls,
    "system.market.goods.totals": goods.totals,
    "system.market.goods.partyMonths": goods.partyMonths,
  });
  return { ok: true, found, asked: asked.length };
}

/** Roll this month's finds of every scarce good for a buyer's party. */
const askScarce = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["trade"]).command(
  /** @type {(location: Market, payload: AskPayload) => Promise<AskAnswer>} */
  ((location, payload) => /** @type {Promise<AskAnswer>} */ (serializeMarketWrite(location, () => writeAsk(location, payload)))),
  { refuse: refuseAnswer },
);

registerHandler("marketsAskScarce", async (/** @type {AskPayload & {locationUuid: string}} */ { locationUuid, ...payload }) => {
  const location = /** @type {Market | null} */ (await actorAt(locationUuid));
  return location ? askScarce(location, payload) : err("noMarket");
});

/**
 * Ask on the market's one writer.
 * @param {Market} location
 * @param {AskPayload} payload
 * @returns {Promise<AskAnswer | undefined>}
 */
export async function performAskScarce(location, payload) {
  /** @type {unknown} */
  const answer = await dispatchVenture("marketsAskScarce", askScarce, location, payload);
  return /** @type {AskAnswer | undefined} */ (answer);
}
