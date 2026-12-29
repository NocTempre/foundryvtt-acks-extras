// @ts-check
/**
 * Month bookmarks and parked days: the market survives the clock moving back
 * and forth (the Judge runs several parties on one shared calendar).
 *
 * Whenever the calendar crosses a month (either way), or the running party
 * changes (`party-clocks.mjs`), each market, on the primary Judge's client:
 * - **bookmarks the month left:** the shop's monthly rows (each party's
 *   ledger, which items exist, totals, search days, haggling, coin lent), the
 *   recruitment pool (candidates, the month's rolls, its anchor) and the magic
 *   and spell stock, under that month, in the market's `monthBookmarks` flag;
 * - **restores the month arrived in** where it has a bookmark, so a month
 *   returned to is as it was left; a month never seen rolls fresh as before
 *   (going back into one, the recruitment pool is rolled for it);
 * - **parks the posted days** of the parties not running (with no party
 *   running, of the months not current), so the module's sweep never settles
 *   them in another party's time, and gives back the running party's;
 * - **parks the standing agreements** of parties not running (spellcasting,
 *   enchanting, loans, investments, guildhouses, warehouses), which would
 *   otherwise be billed or paid out by another party's calendar;
 * - **sets aside the visits** of parties not running, so a month's end neither
 *   charges them nor carries them on through a month they are still living.
 *
 * The work for each market is queued on the module's own write lane for it
 * (`serializeMarketWrite`) from a world-time listener registered at init, so
 * it runs before the module's own time processing (registered at ready) for
 * that market: its sweep and its month roll see the restored month.
 */
import { unswitched } from "../lib/automations.mjs";
import * as recruitment from "../henchmen/engine/recruitment.mjs";
import * as util from "../lib/util.mjs";
import * as worldTime from "../lib/world-time.mjs";
import { serializeMarketWrite } from "../markets/engine/market-writes.mjs";
import * as parties from "../markets/engine/parties.mjs";
import { marketMonthStart } from "../markets/engine/trade.mjs";
import { MODULE_ID } from "./constants.mjs";
import { isMarket } from "./places.mjs";
import {
  MONTHLY_GOODS, RECRUIT_FIELDS, STANDING_GOODS, goodsOfMonth, goodsOnArrival, hagglesOfMonth, hagglesOnArrival, monthsToKeep, parkStays, partitionActions,
  returningActions, partitionPartyWork,
} from "./bookmark-logic.mjs";

const BOOKMARKS_FLAG = "monthBookmarks";
const PARKED_FLAG = "parked";
export const CLOCKS_SETTING = "marketplacePartyClocks";

/** The party clocks: `{active, clocks: {partyId: {time}}}`. */
export function clocksState() {
  try {
    return /** @type {any} */ (game.settings).get(MODULE_ID, CLOCKS_SETTING) ?? { active: null, clocks: {} };
  } catch {
    return { active: null, clocks: {} };
  }
}

const markets = () => game.actors.filter(isMarket);
const plain = (/** @type {any} */ rows) => (rows ?? []).map((/** @type {any} */ r) => r?.toObject?.() ?? foundry.utils.deepClone(r));

/**
 * Queue every market's shift on its write lane, now (synchronously), ahead of
 * whatever the module queues for the same change.
 * @param {{from: number, to: number}} t  the world time before and after
 */
export function queueShift({ from, to }) {
  if (!util.isPrimaryGM()) return [];
  const { monthOld, monthNew, dayOld, dayNew } = jumpOf(from, to);
  const active = clocksState().active ?? null;
  /** @type {any} */
  const out = [];
  for (const location of markets()) {
    /** @type {any} */
    const parked = location.getFlag(MODULE_ID, PARKED_FLAG) ?? {};
    if (monthOld === monthNew && (!active || dayOld === dayNew) && (parked.for ?? null) === active) continue;
    out.push(
      serializeMarketWrite(location, () => shiftMarket(location, { monthOld, monthNew, dayOld, dayNew, active }))
        .then((r) => (r?.rollBack ? recruitment.processLocation(location, to) : r))
        .catch((error) => { console.error(`${MODULE_ID} | month bookmark for ${location.name}`, error); }),
    );
  }
  return out;
}

/** What a jump crosses: the months and the days either side of it. */
function jumpOf(/** @type {any} */ from, /** @type {any} */ to) {
  const perDay = worldTime.secondsPerDay();
  return { monthOld: marketMonthStart(from), monthNew: marketMonthStart(to), dayOld: Math.floor(from / perDay), dayNew: Math.floor(to / perDay) };
}

/** One market's shift, inside its write lane. */
async function shiftMarket(/** @type {any} */ location, /** @type {any} */ { monthOld, monthNew, dayOld, dayNew, active }) {
  const market = location.system.market;
  const goods = market.goods;
  const monthOf = (/** @type {any} */ t) => marketMonthStart(t);
  const before = location.getFlag(MODULE_ID, BOOKMARKS_FLAG) ?? {};
  const bookmarks = foundry.utils.deepClone(before);
  /** @type {any} */
  const parked = foundry.utils.deepClone(location.getFlag(MODULE_ID, PARKED_FLAG) ?? {});
  /** @type {any} */
  const update = {};
  let rollBack = false;
  /** @type {any} */
  let nativeMagicBack = null;
  let spellStock = goods.spells ? plain(goods.spells.stock) : null;
  let spellMonth = goods.spells?.month ?? null;
  // The class each stock was rolled at: the module rolls again where the market's class has since changed.
  let spellClass = goods.spells?.marketClass ?? null;

  if (monthOld !== monthNew) {
    // The month left: its shop rows, and the pool and magic stock of the months they belong to.
    const at = (/** @type {any} */ m) => (bookmarks[m] ??= {});
    at(monthOld).goods = goodsOfMonth(goods, monthOld);
    at(monthOld).haggles = plain(hagglesOfMonth(goods, monthOld));
    const anchor = Number(market.monthAnchorTime) || 0;
    // A pool belongs to the month its anchor starts: kept whenever it holds anything (candidates, or the month's
    // rolls, which a market with no class keeps though it has no candidates); one anchored off a month's start is not.
    const holds = (market.candidates ?? []).length > 0 || (market.marketRolls ?? []).length > 0 || (market.networkRolls ?? []).length > 0 || (market.directedRolls ?? []).length > 0;
    const realAnchor = anchor && monthOf(anchor) === anchor && holds;
    if (realAnchor && anchor !== monthNew && !bookmarks[anchor]?.recruit) {
      at(anchor).recruit = { ...Object.fromEntries(RECRUIT_FIELDS.map((k) => [k, plain(market[k])])), monthAnchorTime: anchor };
    }
    const lent = goods.lent;
    if (lent?.month != null && lent.month !== monthNew) at(lent.month).lent = { month: lent.month, cp: lent.cp };
    if (spellMonth != null && spellMonth !== monthNew) Object.assign(at(spellMonth), { spellStock, spellClass });
    const native = goods.magicStock;
    if (native?.mode && native.month != null && native.month !== monthNew && !bookmarks[native.month]?.nativeMagic) {
      const items = native.listed.flatMap((/** @type {any} */ { type, itemId }) => {
        const item = location.items.get(itemId);
        if (!item) return [];
        const data = item.toObject();
        delete data._id;
        return [{ type, data }];
      });
      at(native.month).nativeMagic = { items, unlisted: plain(native.unlisted), counts: plain(native.counts), marketClass: native.marketClass ?? null };
    }

    // The month arrived in.
    const back = bookmarks[monthNew] ?? {};
    if (back.spellStock) {
      spellStock = back.spellStock;
      spellMonth = monthNew;
      spellClass = back.spellClass ?? null;
    }
    const lists = goodsOnArrival(goods, monthNew, back.goods);
    for (const k of MONTHLY_GOODS) update[`system.market.goods.${k}`] = lists[k];
    if (goods.haggles) update["system.market.goods.haggles"] = plain(hagglesOnArrival(goods, monthNew, back.haggles));
    if (back.lent) update["system.market.goods.lent"] = back.lent;
    if (back.recruit) {
      for (const k of RECRUIT_FIELDS) update[`system.market.${k}`] = back.recruit[k] ?? [];
      update["system.market.monthAnchorTime"] = back.recruit.monthAnchorTime;
    } else if (anchor && monthNew < anchor && location.system.marketClass != null) {
      // (A market with no class is never rolled by the module: its recruitment is left as it stands.)
      // Back into a month this market never rolled: its pool is rolled for it (the module rolls a month past its anchor).
      for (const k of RECRUIT_FIELDS) update[`system.market.${k}`] = [];
      update["system.market.monthAnchorTime"] = monthNew - 1;
      rollBack = true;
    }
    if (native?.mode) {
      nativeMagicBack = back.nativeMagic ?? null;
    }
    delete bookmarks[monthNew];

    // Keep the months a party clock stands in, and the month just left.
    const clockMonths = Object.values(clocksState().clocks ?? {}).map((/** @type {any} */ c) => monthOf(Number(c.time)));
    const keep = new Set(monthsToKeep(Object.keys(bookmarks).map(Number), { clockMonths, left: monthOld }));
    for (const m of Object.keys(bookmarks)) if (!keep.has(Number(m))) delete bookmarks[m];
  }

  // Posted days: the running party's (or this month's) back; the others parked.
  const returning = returningActions(parked.actions ?? [], { activePartyId: active, month: monthNew, monthOf });
  const { live, parked: away } = partitionActions([...plain(goods.actions), ...returning.back], { activePartyId: active, month: monthNew, monthOf });
  update["system.market.goods.actions"] = live;
  const stays = parkStays(plain(goods.ventures), active, Object.fromEntries(parked.stays ?? []));
  update["system.market.goods.ventures"] = stays.rows;

  // Extras' native spellcasting days, perpetual fees and magic commissions must
  // wait for the owning party's calendar, just like posted venture days.
  const partyOf = (/** @type {any} */ row) => {
    const uuid = row.buyerUuid ?? row.actorUuid;
    const actor = uuid ? fromUuidSync(uuid, { strict: false }) : null;
    return actor ? parties.partyOf(actor).id : null;
  };
  const nativeWork = parked.nativeWork ?? {};
  if (goods.spells) {
    const days = partitionPartyWork(plain(goods.spells.days), nativeWork.days, active, partyOf);
    const perpetual = partitionPartyWork(plain(goods.spells.perpetual), nativeWork.perpetual, active, partyOf);
    nativeWork.days = days.away;
    nativeWork.perpetual = perpetual.away;
    // Stock totals are monthly, while used castings are a calendar-day quota.
    const usage = parked.spellUsage ?? {};
    const previousUsage = location.getFlag(MODULE_ID, PARKED_FLAG)?.spellUsage ?? {};
    for (const row of goods.spells.stock) {
      if (row.used > 0) (usage[row.day] ??= {})[row.service] = row.used;
      else if (usage[row.day]) delete usage[row.day][row.service];
    }
    if (dayOld !== dayNew || monthOld !== monthNew) {
      spellStock = spellStock.map((/** @type {any} */ row) => ({ ...row, day: dayNew, used: usage[dayNew]?.[row.service] ?? 0 }));
    }
    const keepMonths = new Set([monthOld, monthNew, ...Object.values(clocksState().clocks ?? {}).map((/** @type {any} */ c) => monthOf(Number(c.time)))]);
    const perDay = worldTime.secondsPerDay();
    for (const day of Object.keys(usage)) if (!keepMonths.has(monthOf(Number(day) * perDay))) delete usage[day];
    update["system.market.goods.spells"] = { month: spellMonth, marketClass: spellClass, stock: spellStock, days: days.live, perpetual: perpetual.live };
    // Foundry deep-merges flags. Explicitly remove pruned days and any reset service counts.
    for (const [day, prior] of Object.entries(previousUsage)) {
      if (!usage[day]) {
        update[`flags.${MODULE_ID}.${PARKED_FLAG}.spellUsage.${day}`] = util.unset();
      } else {
        for (const service of Object.keys(prior)) {
          if (service in usage[day]) continue;
          update[`flags.${MODULE_ID}.${PARKED_FLAG}.spellUsage.${day}.${service}`] = util.unset();
        }
      }
    }
    for (const [day, counts] of Object.entries(usage)) update[`flags.${MODULE_ID}.${PARKED_FLAG}.spellUsage.${day}`] = counts;
  }
  if (goods.enchanting) {
    const orders = partitionPartyWork(plain(goods.enchanting), nativeWork.enchanting, active, (/** @type {any} */ row) => row.made ? null : partyOf(row));
    nativeWork.enchanting = orders.away;
    update["system.market.goods.enchanting"] = orders.live;
  }
  for (const k of STANDING_GOODS) {
    if (!goods[k]) continue;
    const rows = partitionPartyWork(plain(goods[k]), nativeWork[k], active, partyOf);
    nativeWork[k] = rows.away;
    update[`system.market.goods.${k}`] = rows.live;
  }
  update[`flags.${MODULE_ID}.${PARKED_FLAG}.nativeWork`] = nativeWork;

  // Month by month: a dropped month deleted, a kept one written whole (its lists are arrays, which replace).
  for (const m of Object.keys(before)) {
    if (m in bookmarks) continue;
    update[`flags.${MODULE_ID}.${BOOKMARKS_FLAG}.${m}`] = util.unset();
  }
  for (const [m, v] of Object.entries(bookmarks)) for (const [part, data] of Object.entries(v)) update[`flags.${MODULE_ID}.${BOOKMARKS_FLAG}.${m}.${part}`] = data;
  update[`flags.${MODULE_ID}.${PARKED_FLAG}.for`] = active;
  update[`flags.${MODULE_ID}.${PARKED_FLAG}.actions`] = [...returning.stay, ...away];
  update[`flags.${MODULE_ID}.${PARKED_FLAG}.stays`] = Object.entries(stays.setAside);
  if (nativeMagicBack) {
    const state = location.system.market.goods.magicStock;
    const old = state.listed.flatMap((/** @type {any} */ row) => {
      const item = location.items.get(row.itemId);
      return item ? [item.toObject()] : [];
    });
    const items = nativeMagicBack.items ?? [];
    /** @type {any} */
    let created = [];
    try {
      // Create the restored stock before removing current stock; retain the bookmark until the write succeeds.
      created = items.length ? await location.createEmbeddedDocuments("Item", items.map((/** @type {any} */ row) => row.data)) : [];
      if (old.length) await location.deleteEmbeddedDocuments("Item", old.map((/** @type {any} */ item) => item._id));
      update["system.market.goods.magicStock"] = {
        mode: state.mode, divisor: state.divisor, month: monthNew, marketClass: nativeMagicBack.marketClass ?? null, counts: nativeMagicBack.counts ?? [],
        listed: created.map((/** @type {any} */ item, /** @type {any} */ i) => ({ itemId: item.id, type: items[i].type })),
        unlisted: nativeMagicBack.unlisted ?? [],
      };
      await location.update(update, { acksExtrasMarketplaceBookmark: true });
    } catch (error) {
      const missing = old.filter((/** @type {any} */ item) => !location.items.get(item._id));
      if (missing.length) await location.createEmbeddedDocuments("Item", missing, { keepId: true });
      if (created.length) await location.deleteEmbeddedDocuments("Item", created.map((/** @type {any} */ item) => item.id));
      throw error;
    }
  } else await location.update(update, { acksExtrasMarketplaceBookmark: true });
  return { rollBack };
}

/** Register the world-time listener (at init, ahead of the module's own, which it registers at ready). */
export function registerMonthBookmarks() {
  Hooks.on("updateWorldTime", unswitched((/** @type {any} */ worldTime, /** @type {any} */ dt) => {
    if (!dt) return;
    queueShift({ from: worldTime - dt, to: worldTime });
  }));
}

/**
 * Shift one market as a jump from `from` to `to` would, with `active` running
 * (the clocks' own where omitted): for a test, or to repair one market by hand.
 */
export async function shiftOne(/** @type {any} */ location, /** @type {any} */ { from, to, active = clocksState().active ?? null }) {
  const r = await serializeMarketWrite(location, () => shiftMarket(location, { ...jumpOf(from, to), active }));
  if (r?.rollBack) await recruitment.processLocation(location, to);
  return r;
}
