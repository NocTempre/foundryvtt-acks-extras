// @ts-check
/**
 * Asking a market for all its scarce goods at once (RR 124): every mundane
 * good with only a chance of being here this month is rolled for one party,
 * as a purchase of it would roll it, and the answers stand for the month.
 */
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { defineActs, perform } from "../../lib/market-acts.mjs";
import { actorAt } from "../../lib/util.mjs";
import { marketSets } from "../rules.mjs";
import { err } from "./market-writes.mjs";
import { availabilityFor, buildCatalog, goodsOf, keepRolls, reachRule, resolveMonthlyAvailability, traderIn } from "./trade.mjs";

/**
 * @typedef {import("./haggling.mjs").Market} Market
 * @typedef {{actorUuid: string, requestUserId?: string | null, passes?: boolean}} AskPayload
 * @typedef {{error: string, [detail: string]: unknown} | {ok: true, found: number, asked: number}} AskAnswer
 * @typedef {{name: string, costGp: number, magic: boolean, held?: boolean}} ListedGood
 * @typedef {{bought: number, sold: number}} LedgerRow
 * @typedef {{error: string} | {error?: undefined, existRow: {exists: boolean} | null}} MonthState
 */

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
 * Roll this month's finds of every scarce good for a buyer's party. The goods are the ones the
 * asking user's own shop lists, at the cost that shop shows. What was rolled before a refusal stays rolled.
 * @param {import("../../lib/market-acts.mjs").Turn} turn
 * @returns {Promise<AskAnswer>}
 */
async function askScarce(turn) {
  const { location, request, judge, save } = turn;
  const { actorUuid } = /** @type {AskPayload} */ (/** @type {unknown} */ (request));
  const place = /** @type {Actor} */ (/** @type {unknown} */ (location));
  await ensureMarketClass(place);
  /** @type {unknown} */
  const buyer = await actorAt(actorUuid);
  if (!buyer) return err("noBuyer");
  const trader = /** @type {never} */ (buyer);
  const listed = /** @type {ListedGood[]} */ (await buildCatalog(place, { gm: judge }));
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
    keepRolls(turn, goods, state);
    if (state.existRow?.exists) found += 1;
  }
  await save({
    "system.market.goods.ledger": goods.ledger.filter((row) => row.bought || row.sold),
    "system.market.goods.existenceRolls": goods.existenceRolls,
    "system.market.goods.totals": goods.totals,
    "system.market.goods.partyMonths": goods.partyMonths,
  });
  return { ok: true, found, asked: asked.length };
}

defineActs({
  "marketsTrade.askScarce": /** @type {import("../../lib/market-acts.mjs").Act} */ ({ rules: marketSets["trade"], writes: () => Promise.resolve([]), yours: traderIn("actorUuid"), refuses: reachRule("actorUuid"), run: askScarce }),
});

/**
 * Ask from any seat.
 * @param {Market} location
 * @param {AskPayload} payload
 * @returns {Promise<AskAnswer | undefined>}
 */
export const performAskScarce = async (location, payload) => /** @type {AskAnswer | undefined} */ (await perform("marketsTrade.askScarce", location, payload));
