// @ts-check
/**
 * Special treasure as goods, Foundry-free: which cards are goods, what one
 * weighs and is worth, and the items a claim or a filing makes of a lot. A lot
 * that is a trade good is a load, one unit a stone, and what is left under a
 * stone stays an ordinary item of the same good.
 */
import { automationOn } from "../lib/automations.mjs";
import { MODULE_ID } from "./constants.mjs";
import { toNum } from "../lib/util.mjs";

/** @typedef {{name: string, count: number, each6: number, category: string}} Goods What one piece is called, how many, the sixths of a stone one weighs, and the key of the trade good they are, blank for none. */
/** @typedef {{label: string, valueGp: number | null, weight6: number, goods: Goods}} GoodsTruth The parts of a truth the goods are told by. */
/** @typedef {Record<string, unknown>} ItemData */
/** @typedef {(load: {key: string, stones: number, unitGp: number, found: string}) => Promise<ItemData | null>} MakeLoad */

/** Sixths to a stone. */
export const STONE6 = 6;
/** What two weights in sixths may differ by and still be the same one. */
const SAME = 1e-6;

/** The parts of a gp or of a sixth a figure keeps. */
const PARTS = 10_000;

/** @type {(n: number) => number} A worth or a weight without what dividing a lot leaves behind. */
export const goodsFigure = (n) => Math.round(n * PARTS) / PARTS;

/**
 * The goods of a stored truth, or null where it holds none.
 * @param {unknown} raw
 * @returns {Goods | null}
 */
export function normalizeGoods(raw) {
  if (!raw || typeof raw !== "object") return null;
  const { name, count, each6, category } = /** @type {Partial<Goods>} */ (raw);
  return {
    name: name ?? "",
    count: Math.max(1, Math.floor(toNum(count, 1))),
    each6: Math.max(0, toNum(each6)),
    category: typeof category === "string" ? category : "",
  };
}

/**
 * Whether a card hands over goods. One without the field, dealt before it or a captive, pays its worth in coin.
 * @param {unknown} truth
 * @returns {boolean}
 */
export const givesGoods = (truth) => Boolean(/** @type {{goods?: Goods | null}} */ (truth).goods) && automationOn("automateSpecialGoods");

/**
 * What a lot weighs in stone, unrounded.
 * @param {Goods} goods
 * @returns {number}
 */
const stonesOf = ({ count, each6 }) => (count * each6) / STONE6;

/**
 * The whole stones a lot makes as a load, none for goods that are no trade good.
 * @param {Goods} goods
 * @returns {number}
 */
export const loadStones = (goods) => (goods.category ? Math.floor(stonesOf(goods) + SAME) : 0);

/**
 * What a lot is worth a stone, or null where it weighs nothing or its worth is not stated.
 * @param {{valueGp: number | null, goods: Goods}} lot
 * @returns {number | null}
 */
export function gpPerStone({ valueGp, goods }) {
  const stones = stonesOf(goods);
  return valueGp === null || stones <= 0 ? null : valueGp / stones;
}

/**
 * The parts of a truth that a lot's goods settle.
 * @param {Goods & {valueGp: number | null}} lot
 * @param {(n: number) => string} format
 * @returns {GoodsTruth}
 */
export function goodsTruth({ valueGp, ...goods }, format) {
  return { label: `${format(goods.count)} × ${goods.name}`, valueGp, weight6: Math.ceil(goodsFigure(goods.count * goods.each6)), goods };
}

/**
 * One ordinary item of goods.
 * @param {{name: string, quantity: number, cost: number, weight6: number, category: string, img: string}} piece
 * @returns {ItemData}
 */
const pieceData = ({ name, quantity, cost, weight6, category, img }) => ({
  name,
  type: "item",
  img,
  system: { quantity, cost: goodsFigure(cost), weight6: goodsFigure(weight6) },
  ...(category ? { flags: { [MODULE_ID]: { markets: { category } } } } : {}),
});

/**
 * The items a lot of goods is handed over as.
 * @param {GoodsTruth} truth
 * @param {{img: string, load: MakeLoad | null}} deps `load` makes a trade good's load, or answers null where it knows the good no more
 * @returns {Promise<ItemData[]>}
 */
export async function goodsItems({ label, valueGp, goods }, { img, load }) {
  const { name, count, each6, category } = goods;
  const worth = valueGp ?? 0;
  const stones = loadStones(goods);
  const unitGp = stones > 0 ? worth / stonesOf(goods) : 0;
  const made = stones > 0 ? await load?.({ key: category, stones, unitGp: goodsFigure(unitGp), found: label }) : null;
  if (!made) return [pieceData({ name, quantity: count, cost: worth / count, weight6: each6, category, img })];
  const rest6 = count * each6 - stones * STONE6;
  if (rest6 <= SAME) return [made];
  return [made, pieceData({ name, quantity: 1, cost: worth - stones * unitGp, weight6: rest6, category, img })];
}
