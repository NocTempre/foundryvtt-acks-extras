// @ts-check
/**
 * Warehouse space rented at a market (RR p. 377): what a character rents by
 * the month, the loads it holds, which are the place's own stored goods under
 * their name, and what rented space adds to impact (RR p. 371).
 */
import { MODULE_ID, LANG, ITEM_FLAG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { now } from "../../henchmen/time.mjs";
import { judgeDeclares, senderOwns } from "../../lib/sockets.mjs";
import { setProvider, storageFlagOf } from "../../lib/storage.mjs";
import { stackCountOf } from "../../lib/item-model.mjs";
import { defineActs } from "../../lib/market-acts.mjs";
import { actorAt, actorOfUuid, isPrimaryGM, makeLoc } from "../../lib/util.mjs";
import { dayOfWorldTime, dateLabel, monthsToDays, secondsPerDay } from "../../lib/world-time.mjs";
import { ventureKey } from "../rules/arbitrage.mjs";
import { handlingTime, labourCp, spaceLeft } from "../rules/handling.mjs";
import { visitOf } from "../rules/venture-days.mjs";
import { asMarket, billMonths, err, personHere, pressOf, rowOwner, TRADE, unlessPassed, writeInTurn } from "./caster-market.mjs";
import { partyOf } from "./parties.mjs";
import { printedError } from "./printed.mjs";
import { cargoHandling, warehouseHeldMonths, warehouseTerms } from "./printed-trade.mjs";
import { postCard } from "./receipt.mjs";
import { marketMonthStart, traderIn } from "./trade.mjs";

/**
 * @template R
 * @typedef {import("./market-writes.mjs").MarketTurn<R>} MarketTurn
 */

/**
 * @typedef {import("./caster-market.mjs").Market} Market
 * @typedef {import("./caster-market.mjs").Person} Person
 * @typedef {import("./caster-market.mjs").Answer} Answer
 * @typedef {import("./caster-market.mjs").LogRow} LogRow
 * @typedef {import("./caster-market.mjs").Request} Request
 * @typedef {import("../rules/handled-goods.mjs").Batch} Batch
 * @typedef {Pick<Batch, "kind" | "actorUuid" | "category" | "label" | "valueCp" | "holdUuid">} Lot
 * @typedef {{stayAt: string, loadedDay: number | null, watchUuid?: string, handled?: Batch[]}} Visit
 * @typedef {Visit & {partyId: string, entrantUuid: string, monthStartTime: number}} Entered
 * @typedef {{id: string, actorUuid: string, stones: number, rentedTime: number, nextDueTime: number, monthlyCp: number, owedCp: number}} Warehouse
 */

const WAREHOUSE_PREFIX = `${LANG}.warehouse`;
const loc = makeLoc(WAREHOUSE_PREFIX);
const esc = (/** @type {string} */ text) => foundry.utils.escapeHTML(text);

/** A month of the world calendar in seconds, 0 where it has none and no rent falls due. */
const monthSeconds = () => (monthsToDays(1) ?? 0) * secondsPerDay();

/** @type {(location: unknown) => Warehouse[]} */
export const warehousesOf = (location) => {
  const { warehouses = [] } = /** @type {{warehouses?: Warehouse[]}} */ (/** @type {unknown} */ (asMarket(location).system.market?.goods ?? {}));
  return foundry.utils.deepClone([...warehouses]);
};

/** @type {(warehouses: Warehouse[]) => Record<string, unknown>} */
const warehousesNow = (warehouses) => ({ "system.market.goods.warehouses": warehouses });

/**
 * The space this market has left to let, or null where nothing says.
 * @param {unknown} location
 * @returns {number | null}
 */
export function warehouseLeft(location) {
  const printed = warehouseTerms();
  if (!printed) return null;
  const { urbanFamilies = 0 } = /** @type {{urbanFamilies?: number}} */ (/** @type {unknown} */ (asMarket(location).system.market));
  return spaceLeft({ families: urbanFamilies, perFamily: printed.perFamily, let: warehousesOf(location).reduce((sum, row) => sum + row.stones, 0) });
}

/**
 * The space a character rents here and what of it their loads leave free.
 * @param {unknown} location
 * @param {string} actorUuid
 * @returns {{stones: number, free: number}}
 */
export function warehouseRoom(location, actorUuid) {
  const stones = warehousesOf(location).filter((row) => row.actorUuid === actorUuid).reduce((sum, row) => sum + row.stones, 0);
  /** @type {unknown} */
  const place = location;
  const { items } = /** @type {{items: Iterable<{getFlag: (scope: string, key: string) => {merchandise?: boolean} | undefined}>}} */ (place);
  let held = 0;
  for (const item of items) {
    /** @type {unknown} */
    const stamp = storageFlagOf(item);
    const { ownerUuid } = /** @type {{ownerUuid?: string}} */ (stamp ?? {});
    if (ownerUuid === actorUuid && item.getFlag(MODULE_ID, ITEM_FLAG)?.merchandise) held += stackCountOf(item) ?? 0;
  }
  return { stones, free: Math.max(0, stones - held) };
}

/**
 * What a warehouse's workers charge to take a trade's goods in or bring them
 * out (RR p. 377), or the refusal of one it cannot do.
 * @param {unknown} location
 * @param {{actorUuid: string, stones: number, direction: string, stored: boolean}} trade `stored` false for one that touches no warehouse
 * @returns {{feeCp: number, refusal: Answer | null}}
 */
export function warehouseWork(location, { actorUuid, stones, direction, stored }) {
  if (!stored) return { feeCp: 0, refusal: null };
  const printed = cargoHandling();
  if (!printed) return { feeCp: 0, refusal: /** @type {Answer} */ (printedError("cargoHandlingProse")) };
  const { free } = warehouseRoom(location, actorUuid);
  if (direction === "buy" && free < stones) return { feeCp: labourCp(stones, printed.stonesPerGp), refusal: err("noRoom", { remaining: free, hold: loc("name") }) };
  return { feeCp: labourCp(stones, printed.stonesPerGp), refusal: null };
}

/**
 * The rented stone that counts toward an entry's impact: space whoever enters has held for the printed months, none while those are not imported.
 * @param {unknown} location
 * @param {{partyId: string, entrantUuid: string}} entry
 * @param {number} t
 * @returns {number}
 */
export function countedSpace(location, { partyId, entrantUuid }, t) {
  const months = warehouseHeldMonths();
  if (months === null || monthSeconds() <= 0) return 0;
  const enters = (/** @type {string} */ uuid) => (entrantUuid ? uuid === entrantUuid : partyOf(actorOfUuid(uuid)).id === partyId);
  return warehousesOf(location).filter((row) => t - row.rentedTime >= months * monthSeconds() && enters(row.actorUuid)).reduce((sum, row) => sum + row.stones, 0);
}

/**
 * Note on a visit the day a load is handled by (RR p. 377), and the lot itself while nobody watches.
 * @param {Visit} visit changed in place
 * @param {number} stones
 * @param {{t: number, stored: boolean, lot: Lot}} load `stored` where the goods stay in a warehouse, clear of the pasture or the anchorage
 * @returns {string} the receipt's line, "" where the page is not imported
 */
export function noteHandled(visit, stones, { t, stored, lot }) {
  const printed = cargoHandling();
  if (!printed) return "";
  const { days } = handlingTime({ stones, ...printed, times: visit.stayAt === "anchor" && !stored ? printed.outsideTimes : 1 });
  const time = t + days * secondsPerDay();
  if ((visit.loadedDay ?? 0) <= (dayOfWorldTime(t) ?? 0)) visit.watchUuid = "";
  const doneDay = dayOfWorldTime(time) ?? 0;
  visit.loadedDay = Math.max(visit.loadedDay ?? 0, doneDay);
  if (!visit.watchUuid) visit.handled = [...(visit.handled ?? []), { ...lot, id: foundry.utils.randomID(), stones, doneDay }];
  return loc("handled", { days, date: dateLabel(time) });
}

/**
 * The refusal of a visit that leaves with goods still being handled, or null.
 * @param {Array<Visit & {partyId: string, monthStartTime: number}>} ventures
 * @param {{partyId: string, entrantUuid?: string}} key
 * @param {number} monthStart
 * @param {number} t
 * @returns {Answer | null}
 */
export function stillLoading(ventures, key, monthStart, t) {
  const visit = visitOf(ventures, key, monthStart);
  const days = (visit?.loadedDay ?? 0) - (dayOfWorldTime(t) ?? 0);
  return visit?.loadedDay && days > 0 ? err("stillLoading", { days }) : null;
}

/**
 * Rent space by the month, the first paid now.
 * @param {MarketTurn<Request & {actorUuid: string, stones: number, monthlyGp?: number | null}>} turn `monthlyGp` a rent typed over the figured one
 * @returns {Promise<Answer>}
 */
async function writeRent({ location, request: { actorUuid, stones: asked, monthlyGp = null, requestUserId = null }, save }) {
  const printed = warehouseTerms();
  if (!printed) return /** @type {Answer} */ (printedError("warehouseProse"));
  const { person, refusal } = await personHere(location, actorUuid, requestUserId);
  if (!person) return refusal;
  const judge = judgeDeclares(requestUserId);
  const stones = Math.floor(asked);
  const warehouses = warehousesOf(location);
  const left = warehouseLeft(location);
  const full = err("noWarehouseSpace", { remaining: left ?? 0 });
  const over = stones < 1 ? full : unlessPassed(location, left !== null && stones > left ? full : null);
  if (over) return over;
  const monthlyCp = monthlyGp !== null && judge ? Math.max(0, Math.round(monthlyGp * 100)) : Math.round(stones * printed.rentCp);
  const paid = await adapter.spendGold(/** @type {never} */ (person), monthlyCp / 100, loc("rentReason"), /** @type {never} */ ({ to: location, at: location, within: location, judge }));
  if (!paid) return err("insufficientGold");
  const t = now();
  warehouses.push({ id: foundry.utils.randomID(), actorUuid: person.uuid, stones, rentedTime: t, nextDueTime: t + monthSeconds(), monthlyCp, owedCp: 0 });
  await setProvider(/** @type {never} */ (location), true);
  await save(warehousesNow(warehouses), [{ type: "warehouse", note: `${person.name}: rented ${stones} st of warehouse, ${monthlyCp / 100}gp a month`, actorUuid: person.uuid, gp: -monthlyCp / 100 }]);
  await postCard(location, person, `<strong>${loc("rented", { name: esc(person.name), stones, gp: monthlyCp / 100 })}</strong>`);
  return { ok: true };
}

/**
 * Pay the rent owed on a space, or give it up; goods still in it stay where they are, under their owner's name.
 * @param {MarketTurn<Request & {id: string, act: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeKeep({ location, request: { id, act, requestUserId = null }, save }) {
  const warehouses = warehousesOf(location);
  const row = warehouses.find((space) => space.id === id);
  if (!row) return err("noWarehouse");
  const tenant = /** @type {Person | null} */ (await actorAt(row.actorUuid));
  if (!senderOwns(requestUserId, /** @type {never} */ (tenant ?? location))) return err("notYours");
  const gp = row.owedCp / 100;
  const name = tenant?.name ?? "?";
  if (act === "end") {
    await save(warehousesNow(warehouses.filter((space) => space !== row)), [{ type: "warehouse", note: `${name}: gave up ${row.stones} st of warehouse`, actorUuid: row.actorUuid, gp: 0 }]);
    return { ok: true };
  }
  const { person, refusal } = await personHere(location, row.actorUuid, requestUserId);
  if (!person) return refusal;
  const paid = await adapter.spendGold(/** @type {never} */ (person), gp, loc("rentReason"), /** @type {never} */ ({ to: location, at: location, within: location, judge: judgeDeclares(requestUserId) }));
  if (!paid) return err("insufficientGold");
  row.owedCp = 0;
  await save(warehousesNow(warehouses), [{ type: "warehouse", note: `${name}: warehouse rent, ${gp}gp paid`, actorUuid: row.actorUuid, gp: -gp }]);
  return { ok: true };
}

/**
 * Name who watches the visit's goods being handled (RR p. 377). A lot whose handling was over by then stays unwatched, and what it lost is the Judge's to say.
 * @param {MarketTurn<Request & {actorUuid: string, watchUuid: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeWatch({ location, request: { actorUuid, watchUuid, requestUserId = null }, save }) {
  const { person, refusal } = await personHere(location, actorUuid, requestUserId);
  if (!person) return refusal;
  const { ventures: held = [], actions = [] } = /** @type {{ventures?: Entered[], actions?: object[]}} */ (location.system.market?.goods ?? {});
  const ventures = foundry.utils.deepClone([...held]);
  const monthStart = marketMonthStart(now());
  const visit = visitOf(ventures, ventureKey({ ventures, actions }, { partyId: String(partyOf(/** @type {never} */ (person)).id), actorUuid: person.uuid, monthStart }), monthStart);
  const watcher = /** @type {{name?: string} | null} */ (await actorAt(watchUuid));
  if (!visit || !watcher) return err("notEntered");
  visit.watchUuid = watchUuid;
  visit.handled = (visit.handled ?? []).filter(({ doneDay }) => doneDay <= (dayOfWorldTime(now()) ?? 0));
  await save({ "system.market.goods.ventures": ventures });
  await postCard(location, person, `<strong>${loc("watched", { name: foundry.utils.escapeHTML(watcher.name ?? "") })}</strong><br>${loc("watchedUntil", { date: dateLabel((visit.loadedDay ?? 0) * secondsPerDay()) })}`);
  return { ok: true };
}

/**
 * Collect the rents that have fallen due, on the primary Judge's seat alone, which takes coin unasked.
 * @param {Market} location
 * @param {number} t
 * @returns {Promise<number>} how many were settled
 */
export async function settleRents(location, t) {
  const month = monthSeconds();
  if (!isPrimaryGM() || month <= 0) return 0;
  const warehouses = warehousesOf(location);
  const due = warehouses.filter(({ nextDueTime }) => nextDueTime <= t);
  if (!due.length) return 0;
  /** @type {LogRow[]} */
  const rows = [];
  for (const row of due) {
    const { payer, dueGp, paid } = await billMonths(location, row, { payerUuid: row.actorUuid, reason: loc("rentReason"), t, month });
    if (payer && !paid) await postCard(location, payer, `<strong>${loc("owedLine", { name: esc(payer.name), owed: row.owedCp / 100 })}</strong>`);
    rows.push({ time: t, type: "warehouse", note: `${payer?.name ?? "?"}: warehouse rent, ${dueGp}gp ${paid ? "paid" : "owed"}`, actorUuid: row.actorUuid, gp: paid ? -dueGp : 0 });
  }
  await writeInTurn(location, warehousesNow(warehouses), rows);
  return due.length;
}

defineActs({
  "marketsWarehouse.rent": { rules: TRADE, writes: traderIn("actorUuid"), run: writeRent },
  "marketsWarehouse.keep": { rules: TRADE, writes: rowOwner(warehousesOf, ({ actorUuid }) => actorUuid), run: writeKeep },
  "marketsWarehouse.watch": { rules: TRADE, writes: traderIn("actorUuid"), run: writeWatch },
});

/** Ask for a warehouse act (`rent`, `keep`, `watch`) from any seat. */
export const performWarehouse = pressOf("marketsWarehouse");
