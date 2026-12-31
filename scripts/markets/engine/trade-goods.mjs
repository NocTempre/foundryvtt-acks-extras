// @ts-check
/**
 * The markets' side of the `trade-goods` contract (docs/lib/API.md): the goods
 * the catalogue lists, which of them a lot found elsewhere is, and the item a
 * load of one is.
 */
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { ITEM_FLAG, LANG, MODULE_ID } from "../constants.mjs";
import { merchandiseKeysIn } from "../merchandise-keys.mjs";
import { merchandiseCatalog, merchandiseFor } from "./merchandise.mjs";

/** @typedef {{key: string, label: string, uuid: string | null, pricePerStoneGp: number | null, priceStepGp: number | null, aliases: string[], lootKinds: string[]}} Good The parts of a catalogue row read here. */

const loc = makeLoc(LANG);

/** How many of a good's own price steps a lot's worth a stone may stand from its price and still be that good. The module's choice. */
const STEPS_APART = 2;
/** What a stone weighs, in sixths. */
const STONE6 = 6;

const goodsListed = () => /** @type {Good[]} */ (merchandiseCatalog());

/** @type {(text: string) => string} Words apart by one space, with a space at each end. */
const spaced = (text) => ` ${text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? ""} `;

/** @type {(words: string[], name: string) => boolean} Whether a name holds one of these words whole. */
const holds = (words, name) => words.some((word) => word.trim() !== "" && spaced(name).includes(spaced(word)));

/** @type {(good: Good, gpPerStone: number) => boolean} */
const pricedAs = ({ pricePerStoneGp, priceStepGp }, gpPerStone) =>
  pricePerStoneGp !== null && Math.abs(gpPerStone - pricePerStoneGp) <= (priceStepGp ?? 0) * STEPS_APART;

/**
 * The good a lot is, or null where that is not sure. One whose own item lists the lot's words as a loot kind is it at
 * any price; any other must be the one good named, at its worth a stone.
 * @param {string} name
 * @param {number | null} gpPerStone
 * @param {Good[]} [goods]
 * @returns {string | null}
 */
export function matchGood(name, gpPerStone, goods = goodsListed()) {
  // What stands in brackets says what the lot is like, not what it is.
  const said = name.replaceAll(/\([^)]*\)/gu, " ");
  const kinds = goods.filter((good) => holds(good.lootKinds, said));
  if (kinds.length > 0) return kinds.length === 1 ? kinds[0]?.key ?? null : null;
  const keys = merchandiseKeysIn(said);
  const [named, ...others] = goods.filter((good) => keys.includes(good.key) || holds(good.aliases, said));
  return named && others.length === 0 && gpPerStone !== null && pricedAs(named, gpPerStone) ? named.key : null;
}

/**
 * The goods a lot may be marked as.
 * @returns {{key: string, label: string, uuid: string | null}[]}
 */
export const goodsOffered = () => goodsListed().map(({ key, label, uuid }) => ({ key, label, uuid }));

/**
 * A load of one good: one unit is one stone.
 * @param {{label: string, category: string, stones: number, cost: number, description: string}} load
 */
export const loadData = ({ label, category, stones, cost, description }) => ({
  name: label,
  type: ITEM_TYPE.item,
  img: "icons/containers/bags/sack-simple-leather-brown.webp",
  system: { quantity: stones, cost, weight6: STONE6, description },
  flags: { [MODULE_ID]: { [ITEM_FLAG]: { merchandise: true, category } } },
});

/**
 * The load a found lot makes, or null where the catalogue lists the good no more.
 * @param {{key: string, stones: number, unitGp: number, found: string}} lot
 */
export function foundLoad({ key, stones, unitGp, found }) {
  const good = /** @type {Good | null} */ (merchandiseFor(key));
  return good && loadData({ label: good.label, category: key, stones, cost: unitGp, description: loc("tradeGoods.found", { found: foundry.utils.escapeHTML(found) }) });
}
