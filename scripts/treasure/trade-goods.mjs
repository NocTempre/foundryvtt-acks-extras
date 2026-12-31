// @ts-check
/**
 * The trade goods the markets know, asked through the `trade-goods` contract
 * (docs/lib/API.md), and the good a dealt lot is found to be.
 */
import { get } from "../lib/services.mjs";
import { gpPerStone } from "./goods-logic.mjs";

/** @typedef {import("./pot-logic.mjs").Truth} Truth */
/** @typedef {{key: string, label: string, uuid: string | null}} TradeGood */
/**
 * @typedef {object} TradeGoods
 * @property {() => Promise<TradeGood[] | null>} goods
 * @property {(name: string, gpPerStone: number | null) => Promise<string | null>} match
 * @property {import("./goods-logic.mjs").MakeLoad} load
 */

/** @returns {TradeGoods | null} */
export const tradeGoods = () => /** @type {TradeGoods | null} */ (/** @type {unknown} */ (get("trade-goods")));

/**
 * The truths with the trade good of each lot of goods the markets are sure of; any other is left for the Judge to pick.
 * @param {Truth[]} truths
 * @returns {Promise<Truth[]>}
 */
export async function withTradeGoods(truths) {
  const market = tradeGoods();
  if (!market) return truths;
  return Promise.all(truths.map(async (truth) => {
    const { goods, valueGp } = truth;
    if (!goods || goods.category) return truth;
    const category = await market.match(goods.name, gpPerStone({ valueGp, goods }));
    return category ? { ...truth, goods: { ...goods, category } } : truth;
  }));
}
