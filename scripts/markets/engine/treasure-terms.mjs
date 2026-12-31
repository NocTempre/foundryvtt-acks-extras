// @ts-check
/**
 * The terms treasure is sold on at a market now: each figure as typed there,
 * else as imported, else blank. The fence's are read here alone, so they can
 * move to the faction they belong to.
 */
import { now } from "../../henchmen/time.mjs";
import { defineActs, err, perform } from "../../lib/market-acts.mjs";
import { judgeDeclares } from "../../lib/sockets.mjs";
import { monthsToDays, secondsPerDay } from "../../lib/world-time.mjs";
import { storedTreasure } from "./treasure-tax-figure.mjs";
import { fenceShare, recentSales, soldLately } from "../rules/treasure-tax.mjs";

/** @typedef {import("../rules/treasure-tax.mjs").TreasureSale} TreasureSale */
/** @typedef {import("../rules/treasure-tax.mjs").TaxFigures} TaxFigures */
/** @typedef {import("../rules/treasure-tax.mjs").FenceFigures} FenceFigures */
/** @typedef {TaxFigures & {on: boolean | null, picture: string}} TaxGoods */
/** @typedef {FenceFigures & {friends: string[], refusesLawful: boolean}} FenceGoods */
/** @typedef {{treasureTax: TaxGoods, treasureFence: FenceGoods, treasureSales: TreasureSale[]}} TreasureGoods */

/** A month of the world's calendar, in seconds; 0 where it has none. */
export const monthSeconds = () => (monthsToDays(1) ?? 0) * secondsPerDay();

/** @type {TreasureGoods} a market saved with none of these fields taxes nothing */
const NONE = Object.freeze({ treasureTax: { on: null, picture: "", chance: null, step: null, stepGp: null, share: null }, treasureFence: { share: null, friendShare: null, friends: [], refusesLawful: false }, treasureSales: [] });

/**
 * What a market holds of its own, blanks left blank.
 * @param {unknown} location
 * @returns {TreasureGoods}
 */
export const treasureGoods = (location) => ({ ...NONE, .../** @type {{system: {market?: {goods?: Partial<TreasureGoods>} | null}}} */ (location).system.market?.goods });

/**
 * The city's terms in force, and the page the imported ones come from.
 * @param {unknown} location
 * @returns {TaxGoods & {on: boolean, cite: string}}
 */
export function taxTerms(location) {
  const { treasureTax: typed } = treasureGoods(location);
  const { tax, cite = "" } = storedTreasure(location);
  const figure = (/** @type {keyof TaxFigures} */ key) => typed[key] ?? tax?.[key] ?? null;
  return { on: typed.on === true, picture: typed.picture, chance: figure("chance"), step: figure("step"), stepGp: figure("stepGp"), share: figure("share"), cite };
}

/**
 * The fence's terms in force for a party; `pays` is null where there is no fence.
 * @param {unknown} location
 * @param {string} partyId
 */
export function fenceTerms(location, partyId) {
  const { treasureFence: typed } = treasureGoods(location);
  const { fence } = storedTreasure(location);
  const figures = { share: typed.share ?? fence?.share ?? null, friendShare: typed.friendShare ?? fence?.friendShare ?? null };
  const friend = typed.friends.includes(partyId);
  return { ...figures, friend, refusesLawful: typed.refusesLawful, pays: fenceShare(figures, friend) };
}

/**
 * What a party sold at a market in the last month, in gp of value.
 * @param {unknown} location
 * @param {string} partyId
 */
export const soldHere = (location, partyId) => soldLately(treasureGoods(location).treasureSales, partyId, now(), monthSeconds());

/** @typedef {{treasureTax: Partial<TaxGoods>, treasureFence: FenceGoods, sold: Record<string, number>}} Terms `sold` is what the Judge typed that a party sold in the last month, for each party it was typed for */

/**
 * Keep the terms a Judge typed. A sale made since the form was opened stands, but for a party whose sum was typed.
 * @param {import("./market-writes.mjs").MarketTurn<Terms & {requestUserId?: string | null}>} turn
 * @returns {Promise<import("../../lib/market-acts.mjs").Answer>}
 */
async function writeTerms({ location, request: { treasureTax, treasureFence, sold, requestUserId = null }, save }) {
  if (!judgeDeclares(requestUserId)) return err("notYours");
  const time = now();
  const typed = Object.entries(sold).map(([partyId, gp]) => ({ partyId, time, gp: gp - soldHere(location, partyId) })).filter(({ gp }) => gp !== 0);
  await save({
    "system.market.goods.treasureTax": treasureTax, "system.market.goods.treasureFence": treasureFence,
    "system.market.goods.treasureSales": [...recentSales(treasureGoods(location).treasureSales, time, monthSeconds()), ...typed],
  });
  return { ok: true };
}

const TERMS = "marketsTreasure.terms";
defineActs({ [TERMS]: { run: writeTerms } });

/** @type {(market: unknown, terms: Terms) => Promise<import("../../lib/market-acts.mjs").Answer | undefined>} Keep a market's treasure terms, from any Judge's seat. */
export const performTerms = (market, terms) => perform(TERMS, market, terms);
