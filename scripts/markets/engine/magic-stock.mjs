// @ts-check
/**
 * Rolling a market's magic items for the month (TT p. 27): each type's count
 * at the market's class, each item on its own magic-item list, and what the
 * rolls name put on the place as its holdings, which the shop lists and sells.
 * A roll that names no priced item of this world is kept by name for the Judge.
 */
import { MAGIC_ITEM_ROLL_CONTRACT } from "../../magic-items/constants.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { automationOn } from "../../lib/automations.mjs";
import * as services from "../../lib/services.mjs";
import { executeAsGM, registerHandler, senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { quantityOf } from "../../lib/storage-logic.mjs";
import { optTable } from "../../lib/tables.mjs";
import { actorAt } from "../../lib/util.mjs";
import { marketSets, refuseAnswer } from "../rules.mjs";
import { magicBasisOf } from "../rules/goods.mjs";
import { MAGIC_STOCK_LISTS, monthlyCount, soldOf, tally } from "../rules/magic-stock.mjs";
import { serializeMarketWrite } from "./market-writes.mjs";
import { printedError } from "./printed.mjs";
import { marketMonthStart, TRADE_TYPES } from "./trade.mjs";

/**
 * @typedef {import("../rules/magic-stock.mjs").StockRow} StockRow
 * @typedef {{type: string, itemId: string}} Listed
 * @typedef {{type: string, name: string, qty: number}} Unlisted
 * @typedef {import("../rules/magic-stock.mjs").StockCount} StockCount
 * @typedef {{mode: string, divisor: number | null, month: number | null, marketClass?: number | null, listed: Listed[], counts?: StockCount[], unlisted: Unlisted[]}} StockState
 * @typedef {{type: string, name: string, system: {quantity?: number}, [key: string]: unknown}} ItemData
 * @typedef {{id: string, toObject: () => ItemData}} HeldItem
 * @typedef {{uuid: string, name: string, isOwner: boolean, items: {get: (id: string) => HeldItem | undefined}, system: {marketClass: number | null, market: {goods: {magicStock: StockState}}}, update: (changes: object) => Promise<unknown>, createEmbeddedDocuments: (kind: string, data: object[]) => Promise<HeldItem[]>, deleteEmbeddedDocuments: (kind: string, ids: string[]) => Promise<unknown>}} Market
 * @typedef {{force?: boolean, requestUserId?: string | null}} StockPayload
 * @typedef {{error: string, [detail: string]: unknown} | {ok: true, rolled: number}} StockAnswer
 * @typedef {{type: string, name: string, data: ItemData | null, uuid: string}} Find
 */

/**
 * @param {string} error
 * @returns {StockAnswer}
 */
const err = (error) => ({ error });

/**
 * The imported grid of monthly counts by type, or null.
 * @returns {StockRow[] | null}
 */
export function stockRows() {
  /** @type {unknown} */
  const table = optTable("magicItems", "availabilityByType");
  const { rows } = /** @type {{rows?: StockRow[]}} */ (table ?? {});
  return rows?.length ? rows : null;
}

/**
 * Whether the place has a market that sells the magic items rolled for it, in place of the grid by price.
 * @param {unknown} location
 * @returns {boolean}
 */
function stocksMagic(location) {
  const { market } = /** @type {{system: {market: Market["system"]["market"] | null}}} */ (location).system;
  return Boolean(market?.goods.magicStock.mode) && stockRows() !== null;
}

/**
 * The shop's catalogue without the magic items this market does not hold, where it sells by its own rolls.
 * @template {{magic: boolean, held?: boolean}} Row
 * @param {unknown} location
 * @param {Row[]} rows
 * @returns {Row[]}
 */
export const onlyHeldMagic = (location, rows) => (stocksMagic(location) ? rows.filter((row) => row.held === true || !row.magic) : rows);

/**
 * Whether a month's items are still to be rolled: none are yet, or they were rolled at another market class.
 * @param {unknown} location
 * @returns {boolean}
 */
export function stockDue(location) {
  if (!stocksMagic(location)) return false;
  const { marketClass, market } = /** @type {Market} */ (location).system;
  const { month, marketClass: rolledAt = null } = market.goods.magicStock;
  return month !== marketMonthStart() || (automationOn("marketsFollowClass") && rolledAt !== null && marketClass !== null && rolledAt !== marketClass);
}

/**
 * Roll one item on a type's list, with the document it names where that is priced and tradeable.
 * @param {string} type
 * @returns {Promise<Find | null>} null where the list gave nothing
 */
async function rollOne(type) {
  const provider = /** @type {{roll?: (o: object) => Promise<{ok: boolean, item: {text?: string, uuid?: string | null} | null}>} | null} */ (services.get(MAGIC_ITEM_ROLL_CONTRACT));
  const rolled = await provider?.roll?.({ style: "classic", category: MAGIC_STOCK_LISTS[type] });
  const name = rolled?.ok ? rolled.item?.text?.replace(/\^+$/u, "").trim() : "";
  if (!name) return null;
  const uuid = rolled?.item?.uuid ?? "";
  const doc = uuid ? /** @type {HeldItem | null} */ (/** @type {unknown} */ (await fromUuid(uuid))) : null;
  const data = doc?.toObject() ?? null;
  const sells = data && TRADE_TYPES.includes(/** @type {"item"} */ (data.type)) && data.type !== "bundle" && magicBasisOf(data).baseGp > 0;
  return { type, name, uuid, data: sells ? data : null };
}

/**
 * Roll each type's items for the month, less what `already` counts of it.
 * @param {StockRow[]} rows
 * @param {StockState} state
 * @param {{marketClass: number, already: Map<string, number>}} market
 * @returns {Promise<Find[]>}
 */
async function rollMonth(rows, state, { marketClass, already }) {
  /** @type {Find[]} */
  const finds = [];
  for (const row of rows) {
    const { whole, chance } = monthlyCount(row, marketClass, state.divisor);
    const extra = chance > 0 && (await new Roll("1d100").evaluate()).total <= chance ? 1 : 0;
    for (let left = whole + extra - (already.get(row.type) ?? 0); left > 0; left -= 1) {
      const find = await rollOne(row.type);
      if (find) finds.push(find);
    }
  }
  return finds;
}

/**
 * The finds as the place's new items, alike ones stacked where the item counts itself, and the ones with no item to sell by name.
 * @param {Find[]} finds
 * @returns {{items: Array<{type: string, data: ItemData}>, unlisted: Unlisted[]}}
 */
function shelve(finds) {
  /** @type {Array<{type: string, uuid: string, data: ItemData}>} */
  const items = [];
  /** @type {Unlisted[]} */
  const unlisted = [];
  for (const { type, name, uuid, data } of finds) {
    if (!data) {
      const known = unlisted.find((row) => row.type === type && row.name === name);
      if (known) known.qty += 1;
      else unlisted.push({ type, name, qty: 1 });
      continue;
    }
    const count = /** @type {{path: string, value: number} | null} */ (quantityOf(data));
    const alike = count && items.find((row) => row.type === type && row.uuid === uuid);
    if (alike) {
      foundry.utils.setProperty(alike.data, count.path, Number(foundry.utils.getProperty(alike.data, count.path)) + 1);
      continue;
    }
    const { _id, folder, sort, ownership, ...copy } = data;
    if (count) foundry.utils.setProperty(copy, count.path, 1);
    foundry.utils.setProperty(copy, "_stats.compendiumSource", uuid);
    items.push({ type, uuid, data: /** @type {ItemData} */ (copy) });
  }
  return { items, unlisted };
}

/**
 * The unsold items the place still holds from its rolls, and their count by type.
 * @param {Market} location
 * @param {StockState} state
 * @returns {{listed: Listed[], standing: Map<string, number>}}
 */
function unsold(location, state) {
  /** @type {Map<string, number>} */
  const standing = new Map();
  const listed = state.listed.filter(({ type, itemId }) => {
    const item = location.items.get(itemId);
    if (item) standing.set(type, (standing.get(type) ?? 0) + (quantityOf(item.toObject())?.value ?? 1));
    return Boolean(item);
  });
  return { listed: listed.map(({ type, itemId }) => ({ type, itemId })), standing };
}

/**
 * What the month already had of its count when it is rolled again: what it sold by type and, where the shop keeps its shelves, the finds the Judge has by name alone.
 * @param {StockState} state
 * @param {number} month
 * @param {Map<string, number>} standing
 * @param {boolean} keeps
 * @returns {{sold: Map<string, number>, named: Unlisted[]}}
 */
function thisMonths(state, month, standing, keeps) {
  if (state.month !== month) return { sold: new Map(), named: [] };
  return { sold: soldOf(state.counts ?? [], standing), named: keeps ? state.unlisted.map(({ type, name, qty }) => ({ type, name, qty })) : [] };
}

/**
 * `stockMagic` run inside the market's write chain, where a second request of
 * the same month finds it done. A forced roll takes the unsold rolled items away
 * first. A roll at a new class counts what the month has sold against the new count.
 * @param {Market} location
 * @param {StockPayload} payload
 * @returns {Promise<StockAnswer>}
 */
async function writeStock(location, { force = false, requestUserId = null }) {
  if (force && !senderOwns(requestUserId, /** @type {never} */ (/** @type {unknown} */ (location)))) return err("notYours");
  await ensureMarketClass(/** @type {Actor} */ (/** @type {unknown} */ (location)));
  const rows = stockRows();
  if (!rows) return printedError("availabilityByType");
  const { marketClass, market: { goods: { magicStock: state } } } = location.system;
  if (!force && !stockDue(location)) return { ok: true, rolled: 0 };
  if (marketClass === null) return err("noCharacteristics");
  const before = unsold(location, state);
  const keeps = state.mode === "keep" && !force;
  const month = marketMonthStart();
  const { sold, named } = thisMonths(state, month, before.standing, keeps);
  const finds = await rollMonth(rows, state, { marketClass, already: tally(force ? [] : [...sold], keeps ? [...before.standing] : [], named.map(({ type, qty }) => [type, qty])) });
  const { items, unlisted } = shelve(finds);
  if (!keeps && before.listed.length) await location.deleteEmbeddedDocuments("Item", before.listed.map((row) => row.itemId));
  const made = items.length ? await location.createEmbeddedDocuments("Item", items.map((row) => row.data)) : [];
  const fresh = made.map((item, i) => ({ type: items[i]?.type ?? "", itemId: item.id }));
  const stood = tally(keeps ? [...before.standing] : [], items.map(({ type, data }) => [type, quantityOf(data)?.value ?? 1]));
  const counts = rows.map(({ type }) => ({ type, stood: stood.get(type) ?? 0, sold: sold.get(type) ?? 0 }));
  await location.update({
    "system.market.goods.magicStock": { mode: state.mode, divisor: state.divisor, month, marketClass, listed: [...(keeps ? before.listed : []), ...fresh], counts, unlisted: [...named, ...unlisted] },
  });
  return { ok: true, rolled: finds.length };
}

/** Roll the market's magic items where the month's are due, or again (`force`) for a seat that owns the place. */
const stockMagic = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["trade"]).command(
  /** @type {(location: Market, payload?: StockPayload) => Promise<StockAnswer>} */
  ((location, payload = {}) => /** @type {Promise<StockAnswer>} */ (serializeMarketWrite(location, () => writeStock(location, payload)))),
  { refuse: refuseAnswer },
);

registerHandler("marketsStockMagic", async (/** @type {StockPayload & {locationUuid: string}} */ { locationUuid, ...payload }) => {
  const location = /** @type {Market | null} */ (await actorAt(locationUuid));
  return location ? stockMagic(location, payload) : err("noMarket");
});

/**
 * Roll on the market's one writer. A month that comes due with no Judge
 * connected waits for one unless this seat owns the place.
 * @param {Market} location
 * @param {StockPayload} [payload]
 * @returns {Promise<StockAnswer | undefined>}
 */
export async function performStockMagic(location, payload = {}) {
  if (!writerElsewhere() && location.isOwner) return /** @type {Promise<StockAnswer>} */ (stockMagic(location, payload));
  if (!game.users.activeGM) return undefined;
  return /** @type {Promise<StockAnswer | undefined>} */ (executeAsGM("marketsStockMagic", { locationUuid: location.uuid, ...payload }));
}
