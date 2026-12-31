/* global foundry */
/**
 * What a party carries as merchandise, and what it is worth here: the loads a
 * character's packs or a vehicle's hold hold, one row per stack with its
 * stones and its value at this month's market price (or its base cost where
 * the market has no current price for the category). Other features — the
 * city's gate action, the syndicate's smuggling service — read and draw loads
 * through this file; the load flag is the markets feature's, so the flag shape
 * stays here and nobody else reads or writes it.
 *
 * `manifestRows` and `manifestTotals` are pure over plain item data;
 * `manifestOf` and `removeLoads` are the document-facing halves.
 */
import { marketsFlagOf } from "../rules/goods.mjs";
import { planLoadDraw } from "../rules/arbitrage.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { quantityOf, storageFlagOf } from "../../lib/storage-logic.mjs";
import { stackCountOf } from "../../lib/item-model.mjs";
import { setPath } from "../../lib/dotted-path.mjs";
import { marketMonthStart } from "./trade.mjs";
import { merchandiseFor } from "./merchandise.mjs";
import { mountsOf } from "./caravan-company.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { MODULE_ID, ITEM_FLAG } from "../constants.mjs";
import { isProvider } from "../../lib/storage-read.mjs";

const gpRound = (n) => Math.round(n * 100) / 100;
const stonesOf = (item) => Math.max(0, stackCountOf(item) ?? 0);

/**
 * The merchandise loads among one holder's plain items, priced.
 *
 * A load is an item-type row whose markets flag says `merchandise` with a
 * `category`, carrying more than zero stones (one unit per stone), and either
 * unstamped or stamped for `traderUuid` (one uuid, or a list of them) —
 * goods kept for another owner are that owner's and never listed; `ownerUuid`
 * says whom a listed stack is stamped for ("" unstamped). `unitGp` is the
 * `prices` row (`{category, monthStartTime, priceCp}`) for the category at
 * `monthStart` (`priced: "market"`), else the item's own `system.cost`
 * (`priced: "base"`). `merchFor(category)` supplies the catalogue row whose
 * `label` names the load.
 * @returns {{holderUuid: string, holderName: string, ownerUuid: string, itemId: string, category: string, label: string, stones: number, unitGp: number, valueGp: number, priced: "market"|"base"}[]}
 */
export function manifestRows(plainItems, { holderUuid = "", holderName = "", traderUuid = null, prices = [], monthStart = null, merchFor = () => null } = {}) {
  const admitted = new Set((Array.isArray(traderUuid) ? traderUuid : [traderUuid]).filter(Boolean));
  const rows = [];
  for (const item of plainItems ?? []) {
    if (item?.type !== ITEM_TYPE.item) continue;
    const { merchandise, category } = marketsFlagOf(item);
    if (!merchandise || !category) continue;
    const stones = stonesOf(item);
    if (stones <= 0) continue;
    const owner = storageFlagOf(item)?.ownerUuid;
    if (owner && !admitted.has(owner)) continue;
    const price = monthStart == null ? null : (prices ?? []).find((p) => p.category === category && Number(p.monthStartTime) === Number(monthStart));
    const priced = price ? "market" : "base";
    // Merchandise is a mundane trade load, so its base price is its own `system.cost` for every seat.
    const unitGp = price ? Number(price.priceCp) / 100 : Number(item.system?.cost) || 0;
    rows.push({
      holderUuid,
      holderName,
      ownerUuid: owner ?? "",
      itemId: item._id,
      category,
      label: merchFor(category)?.label ?? item.name,
      stones,
      unitGp,
      valueGp: gpRound(stones * unitGp),
      priced,
    });
  }
  return rows;
}

/** The stones and gold value a set of manifest rows add up to. */
export function manifestTotals(rows) {
  const list = rows ?? [];
  return {
    stones: list.reduce((sum, r) => sum + (Number(r.stones) || 0), 0),
    valueGp: gpRound(list.reduce((sum, r) => sum + (Number(r.valueGp) || 0), 0)),
  };
}

/**
 * Every load the given holder actors carry (characters, vehicles), priced at
 * `market`'s current month where that location's goods hold a price for the
 * category. `traderUuid` (one uuid or a list) admits goods stamped for those
 * owners as well as unstamped ones.
 * @returns {{rows: object[], stones: number, valueGp: number}} rows as `manifestRows`, then their totals
 */
export function manifestOf(holders, { market = null, traderUuid = null } = {}) {
  const prices = market?.system?.market?.goods?.merchPrices ?? [];
  const monthStart = marketMonthStart();
  const rows = [];
  for (const holder of holders ?? []) {
    const plainItems = [...(holder?.items ?? [])].map((i) => i.toObject());
    rows.push(
      ...manifestRows(plainItems, {
        holderUuid: holder?.uuid ?? "",
        holderName: holder?.name ?? "",
        traderUuid,
        prices,
        monthStart,
        merchFor: merchandiseFor,
      }),
    );
  }
  return { rows, ...manifestTotals(rows) };
}

/**
 * Take `stones` of one category's loads out of a holder, drawn across its
 * stacks in the order a sale draws them. Whole loads only; a draw the stacks
 * cannot meet takes nothing and answers `{ok: false, reason: "noLoads", held}`.
 * On success `removed` holds one detached plain copy per stack drawn from —
 * `_id` dropped, `system.quantity` set to the whole loads taken from it — so
 * the goods can be re-created later with `createEmbeddedDocuments` by a
 * caller that knows nothing of the load flag.
 * @returns {Promise<{ok: true, removed: object[]}|{ok: false, reason: "noLoads", held: number}>}
 */
export async function removeLoads(holder, category, stones, { traderUuid = null } = {}) {
  const stacks = loadStacks(holder, category, traderUuid);
  const draw = planLoadDraw(stacks.map((i) => ({ id: i.id, qty: stackCountOf(i) })), stones);
  if (draw.short) return { ok: false, reason: "noLoads", held: draw.held };

  const left = new Map(draw.updates.map((u) => [u.id, u.qty]));
  const removed = [];
  for (const stack of stacks) {
    const gone = draw.deletes.includes(stack.id);
    if (!gone && !left.has(stack.id)) continue;
    const taken = Math.floor(stonesOf(stack)) - (gone ? 0 : left.get(stack.id));
    const copy = foundry.utils.deepClone(stack.toObject());
    delete copy._id;
    setPath(copy, quantityOf(copy)?.path ?? "system.quantity", taken);
    removed.push(copy);
  }

  if (draw.updates.length) {
    await holder.updateEmbeddedDocuments("Item", loadDrawUpdates(stacks, draw.updates));
  }
  if (draw.deletes.length) await holder.deleteEmbeddedDocuments("Item", draw.deletes);
  return { ok: true, removed };
}

/**
 * @typedef {import("./caravan-party.mjs").Being} Being
 * @typedef {{holderUuid: string, holderName: string, itemId: string, label: string, stones: number, category: string, unitGp: number, valueGp: number}} Brought
 */
const manifest = /** @type {(holders: Being[], o: {traderUuid: string[]}) => {rows: unknown}} */ (/** @type {unknown} */ (manifestOf));

/**
 * The merchandise a party brings: every load in the packs of `members`, on what they ride and in the holds of
 * `vehicles`, unstamped or stamped for one of `owners`.
 * @param {{members: Being[], owners?: Being[], vehicles?: Being[]}} brought
 * @returns {Brought[]}
 */
export function merchandiseBrought({ members, owners = members, vehicles = [] }) {
  const mounts = mountsOf(members).filter(({ type }) => type !== VEHICLE_TYPE);
  const holders = new Map([...members, ...mounts, ...vehicles].map((one) => [one.uuid, one]));
  return /** @type {Brought[]} */ (manifest([...holders.values()], { traderUuid: owners.map(({ uuid }) => uuid) }).rows);
}

/**
 * The loads of one merchandise category a trader may trade from a holder —
 * their own packs, or a vehicle's hold — in the order a sale draws them.
 * Goods kept aboard for somebody else (stamped with another owner) are that
 * owner's, and never counted; at a place that stores goods, one without a
 * stamp is the place's own.
 */
export function loadStacks(holder, category, traderUuid = holder?.uuid ?? null) {
  return (holder?.items ?? []).filter((i) => {
    if (i.type !== ITEM_TYPE.item) return false;
    const flag = i.getFlag(MODULE_ID, ITEM_FLAG);
    if (!flag?.merchandise || flag.category !== category) return false;
    const owner = storageFlagOf(i)?.ownerUuid;
    return owner ? owner === traderUuid : !isProvider(holder);
  });
}

/**
 * The `updateEmbeddedDocuments` payload that leaves each drawn stack holding
 * its `qty`: `updates` is a load draw's (`planLoadDraw`), `stacks` the loads it
 * was planned over, so each row is written at the path its own stack keeps its
 * quantity at.
 */
export function loadDrawUpdates(stacks, updates) {
  const pathOf = new Map(stacks.map((i) => [i.id, quantityOf(i)?.path ?? "system.quantity"]));
  return updates.map((u) => ({ _id: u.id, [pathOf.get(u.id) ?? "system.quantity"]: u.qty }));
}
