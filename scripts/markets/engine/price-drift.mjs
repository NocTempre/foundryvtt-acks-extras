// @ts-check
/**
 * A market's two optional price rules (RR p. 375), each a switch on the place:
 * a good's price turning against whoever keeps trading it, and every price
 * being rolled again as the weeks pass.
 */
import { LANG } from "../constants.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { secondsPerWeek } from "../../lib/world-time.mjs";
import { growingChance } from "../rules/handling.mjs";
import { asMarket, writeInTurn } from "./caster-market.mjs";
import { priceDrift } from "./printed-trade.mjs";
import { postCard } from "./receipt.mjs";
import { marketMonthStart } from "./trade.mjs";

const DRIFT_PREFIX = `${LANG}.drift`;
const loc = makeLoc(DRIFT_PREFIX);

/**
 * @typedef {{category: string, monthStartTime: number, priceCp: number, detail: string, wornTries?: number, wornDay?: number | null}} PriceRow
 * @typedef {{wearPrices: boolean, resetPrices: boolean, priceWatch: {since: number | null, tries: number}, merchPrices: PriceRow[]}} DriftGoods
 */

/** @type {(location: unknown) => DriftGoods} a market saved with none of these fields has no rule in force and has not been watched */
const goodsOf = (location) => ({ wearPrices: false, resetPrices: false, priceWatch: { since: null, tries: 0 }, merchPrices: [], .../** @type {Partial<DriftGoods>} */ (asMarket(location).system.market?.goods) });

/** @returns {Promise<number>} a d100 */
const d100 = async () => (await new Roll("1d100").evaluate()).total;

/**
 * Turn a good's price against the trader who bought or sold it, on the first trade of a day; `price` is changed in place.
 * @param {unknown} location
 * @param {PriceRow} price
 * @param {{direction: string, stepCp: number, day: number}} trade
 * @returns {Promise<string>} the receipt's line, "" where the price stands
 */
export async function wearPrice(location, price, { direction, stepCp, day }) {
  const printed = priceDrift();
  if (!goodsOf(location).wearPrices || !printed || price.wornDay === day) return "";
  const { hit, tries } = growingChance({ tries: price.wornTries ?? 0, chance: printed.wornPct, roll: await d100() });
  Object.assign(price, { wornDay: day, wornTries: tries });
  if (!hit) return "";
  price.priceCp = Math.max(1, price.priceCp + (direction === "buy" ? 1 : -1) * printed.wornSteps * stepCp);
  return loc("worn", { gp: price.priceCp / 100 });
}

/**
 * Try the weekly reset for each week that has passed since prices were last
 * looked at, and roll every price of the month again where it comes up.
 * @param {unknown} location
 * @param {number} t
 * @param {(goods: unknown, prices: PriceRow[], category: string, marketClass: number | null, monthStart: number) => Promise<PriceRow | null>} rollPrice rolls one good's price onto the list it is given
 * @returns {Promise<number>} how many weeks were settled
 */
export async function settlePrices(location, t, rollPrice) {
  const goods = goodsOf(location);
  const { since, tries: before } = goods.priceWatch;
  const week = secondsPerWeek();
  const printed = priceDrift();
  if (!goods.resetPrices || !printed || week <= 0) return 0;
  const place = asMarket(location);
  if (since === null || since > t) {
    await writeInTurn(place, { "system.market.goods.priceWatch": { since: t, tries: 0 } });
    return 0;
  }
  const weeks = Math.floor((t - since) / week);
  if (!weeks) return 0;
  let tries = before;
  let reset = false;
  for (let n = 0; n < weeks; n++) {
    const tried = growingChance({ tries, chance: printed.resetPct, roll: await d100() });
    ({ tries } = tried);
    reset ||= tried.hit;
  }
  const changes = { "system.market.goods.priceWatch": { since: since + weeks * week, tries } };
  const monthStart = marketMonthStart(t);
  const standing = goods.merchPrices.filter((row) => row.monthStartTime === monthStart);
  if (!reset || !standing.length) {
    await writeInTurn(place, changes);
    return weeks;
  }
  const prices = goods.merchPrices.filter((row) => row.monthStartTime !== monthStart).map((row) => foundry.utils.deepClone(row));
  for (const row of standing) if (!(await rollPrice(goods, prices, row.category, place.system.marketClass, monthStart))) prices.push(foundry.utils.deepClone(row));
  await writeInTurn(place, { ...changes, "system.market.goods.merchPrices": prices }, [{ time: t, type: "pricesReset", note: `${standing.length} prices rolled again` }]);
  await postCard(location, location, `<strong>${loc("reset")}</strong>`);
  return weeks;
}
