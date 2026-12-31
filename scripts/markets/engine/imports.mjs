/* global game, foundry, Hooks, Roll */
/**
 * Merchant importing (RR 124): order goods from a local or a regional hub,
 * paid up front, after the wait the imported market rules give that hub; on
 * the printed transit result the goods are lost and the payment forfeit.
 *
 * The order's fate is rolled AT PLACEMENT and stays hidden until due, so
 * resolution is deterministic under clock adjustments. Hubs are abstract in
 * v1 — availability checks run against the source class per order, with no
 * source-market ledger (ROADMAP).
 *
 * Orders, commissions, directed searches and the sweep that settles what has
 * come due are acts of the market's one writer (`lib/market-acts.mjs`).
 */
import { MODULE_ID, LANG, HOOKS } from "../constants.mjs";
import { priceBandOf, cellFor, itemKeyOf } from "../rules/availability.mjs";
import { toGp, totalCpOf, merchantFigures } from "../rules/pricing.mjs";
import { magicBasisOf } from "../rules/goods.mjs";
import { importPlan, dueImports, hubClass, HUBS } from "../rules/imports.mjs";
import { settleBargain } from "./bargain.mjs";
import { pricedByHand, waitByHand } from "./by-hand.mjs";
import { hubWait, marketRules, printedError } from "./printed.mjs";
import { commissionPlan } from "../rules/commissions.mjs";
import { BEGUN, defineActs, err, perform, performHere, writeInTurn } from "../../lib/market-acts.mjs";
import { actorAt } from "../../lib/util.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { postCard } from "./receipt.mjs";
import { placesReady } from "../../lib/place.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets } from "../rules.mjs";
import { findRow, optTable } from "../../lib/tables.mjs";
import { now, onTimeAdvanced } from "../../henchmen/time.mjs";
import { daysUntil, secondsPerDay } from "../../lib/world-time.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { effectiveMarketClass } from "../../henchmen/engine/recruitment.mjs";
import { unlessPassed } from "./market-writes.mjs";
import { listedSource, orderedSource } from "./catalog-sources.mjs";
import { resolveEnchanting } from "./magic-commission.mjs";
import { partyOf } from "./parties.mjs";
import { resolveSpellWork } from "./spell-services.mjs";
import { refreshTill } from "./till.mjs";
import { processVentureActions, settleStanding } from "./ventures.mjs";
import {
  TRADE_TYPES,
  deliverGoods,
  masterworkRule,
  buyQuote, profiteersAt,
  marketMonthStart,
  resolveMonthlyAvailability,
  resolveSearchDayActions,
  bandGridFor,
  goodsOf,
  noteCapWaived,
  overCap,
  reachRule,
  traderIn,
  unitCostFor,
} from "./trade.mjs";
import { costSeenFrom } from "../../equipment/item-sheet/price-ledger.mjs";

/** @typedef {import("../../lib/market-acts.mjs").Turn} Turn */

const d100 = async () => (await new Roll("1d100").evaluate()).total;

/**
 * The buyer and the item an order names, or the refusal: an item this market
 * can have made or sent for, at the cost its asker is shown.
 */
async function orderedGood(location, { buyerUuid, itemName, sourceUuid = "", requestUserId = null }) {
  const buyer = await actorAt(buyerUuid);
  if (!buyer) return err("noBuyer");
  const entry = await listedSource({ sourceUuid, itemName });
  if (!entry) return err("noSource");
  const itemData = entry.data;
  if (!TRADE_TYPES.includes(itemData.type) || itemData.type === ITEM_TYPE.bundle) return err("untradeable");
  const costGp = unitCostFor(entry, requestUserId);
  if (!(costGp > 0)) return err("untradeable");
  // A masterwork needs the Judge's contact at this market (RR §IV.6).
  const gated = unlessPassed(location, masterworkRule(location, itemData, entry.variations));
  if (gated) return gated;
  return { buyer, entry, itemData, costGp, ...magicBasisOf(itemData, costGp) };
}

const wholeQty = (qty) => Math.max(1, Math.floor(Number(qty) || 1));

/**
 * Order an import: pay now, arrival (or hidden loss) already decided.
 * The hub is `request.hub` ("local" or "regional"; anything else is local).
 * How far each hub shifts the market class, how long it takes and which
 * transit result loses the goods are printed figures read from the imported
 * market rules. An order over the month's cap that the world's setting allows
 * reports `capWaived` (the room that was left).
 * @param {Turn} turn
 */
async function orderImport({ location, request: payload, judge, dice, step, save }) {
  await placesReady(location);
  await ensureMarketClass(location);
  const { hub: rawHub, resolutionId } = payload;
  const { merchantRanks, merchantCha } = merchantFigures(payload, judge);
  const hub = Object.hasOwn(HUBS, rawHub) ? rawHub : "local";
  const qty = wholeQty(payload.qty);

  const asked = await orderedGood(location, payload);
  if (asked.error) return asked;
  const { buyer, entry, itemData, costGp, magic, baseGp: magicBaseGp } = asked;

  const hubRules = marketRules(["localHubShift", "regionalHubShift", "lostOnRoll"]);
  const wait = hubWait(hub);
  // A wait the calendar cannot count (no readable calendar) is no wait: refuse before the roll throws.
  if (!hubRules || !wait || !(wait.seconds > 0)) return printedError("marketRulesProse");
  const localClass = effectiveMarketClass(location, buyer);
  if (localClass == null) return err("noClass", { market: location.name });
  const sourceClass = hubClass(localClass, hub === "regional" ? hubRules.regionalHubShift : hubRules.localHubShift);
  // A magic item imports on the magic transaction grid and prices as Tower
  // stock, exactly as a local purchase of it does.
  const grid = bandGridFor(magic);
  if (!grid) return err("tablesMissing");
  const band = priceBandOf(magic ? magicBaseGp : costGp, grid.rows);
  if (!band) return err("untradeable");
  const cell = cellFor(band, sourceClass);
  const none = cell.kind === "none";
  const unavailable = unlessPassed(location, none ? err("unavailable") : null);
  if (unavailable) return unavailable;

  // The importable quantity is the SOURCE market's monthly value (RR §IV.3);
  // %-cells roll one unit's existence fresh per order (abstract hub). A press
  // refused after a throw asks about the same order for the rest of the month.
  const t = now();
  const party = partyOf(buyer).id;
  const itemKey = itemKeyOf(itemData.name);
  const slot = [hub, itemKey, party, marketMonthStart(t)].join("|");
  let sourceDetail = "";
  let remaining = 1;
  if (cell.kind === "pct") {
    const roll = await dice(`stock|${slot}`, d100);
    sourceDetail = `d100 ${roll} vs ${cell.chance}%`;
    const out = unlessPassed(location, roll > cell.chance ? err("hubOut", { detail: sourceDetail }) : null);
    if (out) return out;
  } else {
    remaining = none ? Infinity : cell.n;
  }
  const { refusal, capWaived } = overCap(location, qty, remaining);
  if (refusal) return refusal;

  // Price as a local purchase (demand and Bargaining still apply; the hub's
  // advantage is availability, not price).
  const talks = await settleBargain({ trader: buyer, kind: magic ? "magic" : "goods", merchantRanks, merchantCha, payload, dice });
  if (talks.error) return talks;
  const { bargain, opposed } = talks;
  const { goods } = location.system.market;
  const priced = pricedByHand(buyQuote({ itemData, costGp, magic, magicBaseGp, goods, bargain, dearerPct: profiteersAt(location) }), payload);
  if (priced.error) return priced;
  const totalCp = totalCpOf(priced, qty);
  const totalGp = toGp(totalCp);
  const roll = await dice(`transit|${slot}`, async () => (await new Roll(wait.dice).evaluate()).total);
  const plan = waitByHand(importPlan({ roll, wait, lostOnRoll: hubRules.lostOnRoll, placedTime: t }), payload, t);
  if (!(await paidHere({ location, judge, step }, buyer, totalGp, "imports.payReason", { qty, name: itemData.name }))) return err("insufficientGold");

  const order = {
    id: resolutionId,
    partyId: party,
    buyerUuid: buyer.uuid,
    itemKey,
    itemName: itemData.name,
    sourceUuid: entry.uuid,
    qty,
    unitPriceCp: priced.unitCp,
    totalCp,
    hub,
    placedTime: t,
    arrivalTime: plan.arrivalTime,
    lost: plan.lost,
    status: "ordered",
    rollDetail: `${plan.detail}${[sourceDetail, opposed?.detail].filter(Boolean).map((part) => `; ${part}`).join("")}`,
    lastResolutionId: "",
  };
  await save({ "system.market.goods.imports": [...rowsOf(location, "imports"), order] }, [{
    type: "importOrder",
    note: `${buyer.name}: ordered ${qty}× ${itemData.name} from ${hub} hub for ${totalGp}gp`,
    actorUuid: buyer.uuid,
    gp: -totalGp,
  }]);

  await postCard(
    location,
    buyer,
    `<strong>${game.i18n.format(`${LANG}.imports.orderedLine`, { buyer: buyer.name, qty, name: itemData.name, location: location.name })}</strong><br>${
      game.i18n.format(`${LANG}.imports.paid`, { total: totalGp })}`,
  );
  Hooks.callAll(HOOKS.IMPORT_ORDERED, { location, buyer, itemName: itemData.name, qty, totalGp });
  return { ok: true, totalGp, etaDays: daysUntil(plan.arrivalTime, t), ...(grid.fallback ? { gridFallback: true } : {}), ...(capWaived != null ? { capWaived } : {}) };
}

/** Pay an order at this market, the act's step "coin": with coin on hand, or coin kept here. */
const paidHere = ({ location, judge, step }, buyer, gp, reason, named) =>
  step("coin", () => adapter.spendGold(buyer, gp, game.i18n.format(`${LANG}.${reason}`, named), { to: location, at: location, within: location, judge }), `${buyer.name}, ${gp}gp`);

/** One of the market's goods lists as plain rows, ready to change and write back. */
const rowsOf = (location, list) => (location.system.market.goods[list] ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));

/**
 * Commission an item's construction (RR §IV.11): the item is a project of
 * its base cost, built at the chosen worker's construction rate; the wages
 * for the duration are paid up front and the finished goods deliver at
 * completion through the same due-work sweep as imports.
 * @param {Turn} turn
 */
async function commission({ location, request: payload, judge, step, save }) {
  const { worker, resolutionId } = payload;
  const qty = wholeQty(payload.qty);
  const asked = await orderedGood(location, payload);
  if (asked.error) return asked;
  const { buyer, entry, itemData, costGp, magic } = asked;
  // A magic item is a spellcaster's research, never a craftsman's project (JJ 131).
  if (magic) return err("magicCommission");

  const rateRow = findRow(optTable("construction", "wageAndConstructionRates")?.rows ?? [], (r) => r.worker === worker);
  if (!rateRow) return err("noRates");
  const plan = commissionPlan({ costCp: Math.round(costGp * 100) * qty, rateRow });
  // A calendar with no month has no wage to state: refuse rather than charge a guess.
  if (!plan || plan.wagesCp == null) return err("noRates");
  const wagesGp = toGp(plan.wagesCp);
  if (!(await paidHere({ location, judge, step }, buyer, wagesGp, "commissions.payReason", { qty, name: itemData.name }))) return err("insufficientGold");

  const t = now();
  const order = {
    id: resolutionId,
    buyerUuid: buyer.uuid,
    itemKey: itemKeyOf(itemData.name),
    itemName: itemData.name,
    sourceUuid: entry.uuid,
    qty,
    worker,
    wagesCp: plan.wagesCp,
    placedTime: t,
    completionTime: t + plan.days * secondsPerDay(),
    status: "building",
    lastResolutionId: "",
  };
  await save({ "system.market.goods.commissions": [...rowsOf(location, "commissions"), order] }, [{
    type: "commission",
    note: `${buyer.name}: commissioned ${qty}× ${itemData.name} (${worker}, ${plan.days} days, ${wagesGp}gp wages)`,
    actorUuid: buyer.uuid,
    gp: -(Number(wagesGp) || 0),
  }]);
  await postCard(
    location,
    buyer,
    `<strong>${game.i18n.format(`${LANG}.commissions.placedLine`, { buyer: buyer.name, qty, name: itemData.name, days: plan.days })}</strong><br>${
      game.i18n.format(`${LANG}.imports.paid`, { total: wagesGp })}`,
  );
  return { ok: true, days: plan.days, wagesGp };
}

/**
 * Post a directed search: a standing ask for one specific item the merchant
 * keeps looking for. Re-examined at each new market month's availability by
 * the due-work sweep; a find is announced, never auto-bought.
 * @param {Turn} turn
 */
async function postSearch({ location, request: { buyerUuid, itemName, sourceUuid = "", qty: rawQty, resolutionId }, save }) {
  const qty = wholeQty(rawQty);
  const buyer = await actorAt(buyerUuid);
  if (!buyer) return err("noBuyer");
  const searches = rowsOf(location, "searches");
  const entry = await listedSource({ sourceUuid, itemName });
  if (!entry) return err("noSource");
  const itemKey = itemKeyOf(entry.data.name);
  const partyId = partyOf(buyer).id;
  if (searches.some((o) => o.status === "active" && o.itemKey === itemKey && o.partyId === partyId)) return err("alreadySearching");
  const t = now();
  const search = {
    id: resolutionId,
    partyId,
    buyerUuid: buyer.uuid,
    itemKey,
    itemName: entry.data.name,
    sourceUuid: entry.uuid,
    qty,
    createdTime: t,
    // This month's shelves were already in view when the search was posted;
    // the first fresh look is next month's roll.
    lastRolledMonth: marketMonthStart(t),
    status: "active",
  };
  await save({ "system.market.goods.searches": [...searches, search] }, [{ type: "search", note: `${buyer.name}: searching for ${qty}× ${entry.data.name}`, actorUuid: buyer.uuid, gp: 0 }]);
  return { ok: true };
}

/**
 * Withdraw a directed search.
 * @param {Turn} turn
 */
async function cancelSearch({ location, request: { searchId }, save }) {
  const searches = rowsOf(location, "searches");
  const search = searches.find((o) => o.id === searchId);
  if (!search) return err("noSearch");
  search.status = "cancelled";
  await save({ "system.market.goods.searches": searches });
  return { ok: true };
}

/* ------------------------- the due-work sweep ------------------------- */

/**
 * Settle all that has come due at one market. Idempotent: a resolved row
 * changes its status with the write that settles it, and a sweep with nothing
 * due writes no place. The parts run in this order: the till replenishes
 * before anything spends from it, search days raise the caps the searches
 * read, and what moves coin comes before the deliveries, each saved before
 * the next.
 * @param {Turn} turn
 */
async function sweep(turn) {
  const { location } = turn;
  const t = now();
  let resolved = 0;
  for (const [what, settle] of Object.entries(DUE)) {
    try {
      resolved += Number(await settle(turn, t)) || 0;
    } catch (error) {
      // Coin or goods have moved: the act stops here, and the writer tells the Judges what it was.
      if (underWay(turn)) throw error;
      console.error(`${MODULE_ID} | a market's ${what} could not be settled for ${location.name}`, error);
    }
  }
  return { ok: true, resolved };
}

/** Whether coin or goods of this turn have moved and no write of the market's has said so yet. */
const underWay = ({ location, request: { resolutionId } }) => location.system.market.marketLog.some((row) => row.type === BEGUN && row.ref === resolutionId);

/** What comes due at a market, in the order it is settled; each part answers how much it settled. */
const DUE = Object.freeze({
  "till": ({ location }) => refreshTill(location).then(() => 0),
  "search days": ({ location }, t) => resolveSearchDayActions(location, t),
  "spell services": ({ location }, t) => resolveSpellWork(location, t),
  "magic commissions": ({ location }, t) => resolveEnchanting(location, t),
  "standing dues": ({ location }, t) => settleStanding(location, t),
  "ventures": sweepVentures,
  "imports": sweepImports,
  "commissions": sweepCommissions,
  "searches": sweepSearches,
});

/** The clock a write of the sweep's ran at. */
const stamp = (t) => ({ "system.market.goods.lastProcessedTime": t });

/** The market's own write of a part, stamped. It is no step: one that fails with nothing moved is the next sweep's, and nobody is told. */
const saveSwept = ({ location }, t, lists, rows) =>
  writeInTurn(location, { ...Object.fromEntries(Object.entries(lists).map(([list, value]) => [`system.market.goods.${list}`, value])), ...stamp(t) }, rows.map((row) => ({ time: t, ...row })));

/** Venture actions: dedicated days resolve once their day has passed. */
async function sweepVentures(turn, t) {
  const rows = [];
  const lists = await processVentureActions(turn.location, rows, t);
  if (!lists) return 0;
  await saveSwept(turn, t, lists, rows);
  return 1;
}

/** The orders of a list that a sweep hands over at `t`: imports that arrive safe, and finished commissions. */
const arrivals = (imports, t) => dueImports(imports, t).filter((order) => !order.lost);
const finished = (commissions, t) => commissions.filter((o) => o.status === "building" && Number(o.completionTime) <= t);

/** Imports: arrivals deliver, losses reveal, both on their rolled dates. */
async function sweepImports(turn, t) {
  const { location } = turn;
  const orders = rowsOf(location, "imports");
  const due = dueImports(orders, t);
  const lost = due.filter((order) => order.lost);
  if (lost.length) {
    for (const order of lost) order.status = "lostRevealed";
    await saveSwept(turn, t, { imports: orders }, lost.map((order) => ({ type: "importLost", note: `${order.qty}× ${order.itemName}: lost in transit (${order.rollDetail})`, actorUuid: order.buyerUuid ?? "", gp: 0 })));
    for (const order of lost) {
      const buyer = await actorAt(order.buyerUuid);
      if (buyer) await postCard(location, buyer, `<strong>${game.i18n.format(`${LANG}.imports.lostLine`, { qty: order.qty, name: order.itemName })}</strong>`);
      Hooks.callAll(HOOKS.IMPORT_RESOLVED, { location, order });
    }
  }
  for (const order of arrivals(orders, t)) {
    if (await handOver(turn, t, { list: "imports", orders, order, type: "importArrived", did: "arrived", line: "imports.arrivedLine" })) Hooks.callAll(HOOKS.IMPORT_RESOLVED, { location, order });
  }
  return due.length;
}

/** Commissions: finished builds deliver. */
async function sweepCommissions(turn, t) {
  const orders = rowsOf(turn.location, "commissions");
  const built = finished(orders, t);
  for (const order of built) await handOver(turn, t, { list: "commissions", orders, order, type: "commissionDone", did: "finished", line: "commissions.doneLine" });
  return built.length;
}

/**
 * Hand one order's goods to its buyer. The order is settled with the mark that
 * goes on the ledger before the goods move, so goods that did not arrive whole
 * are the Judges' to look at and never come twice. Answers false where nobody
 * or nothing is left to deliver, which the ledger says.
 */
async function handOver(turn, t, { list, orders, order, type, did, line }) {
  const { location, keep, step, save } = turn;
  const { qty, itemName: name, status } = order;
  const [buyer, entry] = [await actorAt(order.buyerUuid), await orderedSource(order)];
  order.status = "delivered";
  if (!entry || !buyer) {
    await saveSwept(turn, t, { [list]: orders }, [{ type, note: `${qty}× ${name}: ${did} but undeliverable (missing ${buyer ? "source item" : "buyer"})` }]);
    return false;
  }
  keep({ [`system.market.goods.${list}`]: orders });
  try {
    await step("goods", () => deliverGoods(buyer, { entry, qty }), `${buyer.name}, ${qty}× ${name}`);
  } catch (error) {
    // The mark could not be written, so nothing was sent: the order still stands.
    if (!underWay(turn)) order.status = status;
    throw error;
  }
  await save(stamp(t), [{ type, note: `${buyer.name}: ${qty}× ${name} ${did}`, actorUuid: buyer.uuid, gp: 0 }]);
  await postCard(location, buyer, `<strong>${game.i18n.format(`${LANG}.${line}`, { buyer: buyer.name, qty, name, location: location.name })}</strong>`);
  return true;
}

/**
 * Directed searches: re-examine the active ones against a fresh market month.
 * Rolls land in the shared goods rows (the searcher's own %-find first, then
 * the town's stock), so a find here is the same find the buy flow will honor.
 */
async function sweepSearches(turn, t) {
  const { location } = turn;
  const monthStart = marketMonthStart(t);
  const searches = rowsOf(location, "searches");
  const due = searches.filter((search) => search.status === "active" && Number(search.lastRolledMonth) < monthStart);
  if (!due.length) return 0;
  const goods = goodsOf(location);
  const found = [];
  let rolled = false;
  for (const search of due) {
    search.lastRolledMonth = monthStart;
    const buyer = await actorAt(search.buyerUuid);
    const entry = buyer ? await orderedSource(search) : null;
    if (!entry) continue;
    // A sweep acts for the searching party, so the band is the one a player reads.
    const seenGp = costSeenFrom(entry.data, entry.variations ?? [], { gm: false });
    const { magic, baseGp } = magicBasisOf(entry.data, seenGp);
    const state = await resolveMonthlyAvailability(location, goods, {
      itemData: entry.data,
      bandValueGp: magic ? baseGp : seenGp,
      magic,
      trader: buyer,
      direction: "bought",
    });
    if (state.error) continue;
    rolled = true;
    if (state.room.remaining < Math.max(1, search.qty)) continue;
    search.status = "found";
    found.push({ search, buyer });
  }
  const { ledger, existenceRolls, totals, partyMonths } = goods;
  await saveSwept(turn, t, { searches, ...(rolled ? { ledger, existenceRolls, totals, partyMonths } : {}) },
    found.map(({ search, buyer }) => ({ type: "searchFound", note: `${search.qty}× ${search.itemName}: found for ${buyer.name}`, actorUuid: buyer.uuid, gp: 0 })));
  for (const { search, buyer } of found) await postCard(location, buyer, `<strong>${game.i18n.format(`${LANG}.searches.foundLine`, { qty: search.qty, name: search.itemName, location: location.name })}</strong>`);
  return found.length;
}

/** The characters a sweep pays or hands goods to, as the documents it writes: with no Judge connected, only a seat that owns them all sweeps. */
async function sweptFor(location) {
  const t = now();
  const days = (location.system.market.goods.spells?.days ?? []).filter(({ resolveTime }) => resolveTime <= t);
  const orders = [...arrivals(rowsOf(location, "imports"), t), ...finished(rowsOf(location, "commissions"), t)];
  return Promise.all([...orders.map(({ buyerUuid }) => buyerUuid), ...days.map(({ actorUuid }) => actorUuid)].map(actorAt));
}

/* ------------------------- the acts ------------------------- */

const alone = () => Promise.resolve([]);

/** Whose search it is, or the market where they are gone. */
const searcherOf = async (location, { searchId }) => [(await actorAt(rowsOf(location, "searches").find((o) => o.id === searchId)?.buyerUuid)) ?? location];

defineActs({
  "marketsImports.order": { rules: marketSets.trade, writes: traderIn("buyerUuid"), steps: ["coin"], refuses: reachRule("buyerUuid"), run: orderImport },
  "marketsImports.commission": { rules: marketSets.commission, writes: traderIn("buyerUuid"), steps: ["coin"], refuses: reachRule("buyerUuid"), run: commission },
  "marketsImports.search": { writes: alone, yours: traderIn("buyerUuid"), refuses: reachRule("buyerUuid"), run: postSearch },
  "marketsImports.cancelSearch": { writes: alone, yours: searcherOf, run: cancelSearch },
  "marketsImports.sweep": { rules: marketSets.sweep, writes: sweptFor, yours: (location) => Promise.resolve([location]), run: sweep },
});

/** Order an import on this seat, which is the market's writer, for the user the request names. */
export const placeImportOrder = (location, payload) => performHere("marketsImports.order", location, payload);

/** Commission an item on this seat, as `placeImportOrder` orders. */
export const placeCommission = (location, payload) => performHere("marketsImports.commission", location, payload);

/** Post a directed search on this seat, as `placeImportOrder` orders. */
export const createItemSearch = (location, payload) => performHere("marketsImports.search", location, payload);

/** Withdraw a directed search on this seat, as `placeImportOrder` orders. */
export const cancelItemSearch = (location, request) => performHere("marketsImports.cancelSearch", location, request);

/** Order an import from any seat; the seat tells its user of a waived cap. */
export const performImportOrder = async (location, payload) => noteCapWaived(await perform("marketsImports.order", location, payload));

/** Commission an item from any seat. */
export const performCommission = (location, payload) => perform("marketsImports.commission", location, payload);

/** Post a directed search from any seat. */
export const performItemSearch = (location, payload) => perform("marketsImports.search", location, payload);

/** Withdraw a directed search from any seat. */
export const performSearchCancel = (location, payload) => perform("marketsImports.cancelSearch", location, payload);

/** Settle all that has come due at one market, from any seat: `{resolved}`, with the `error` of a sweep that did not run or stopped. */
export async function processImports(location) {
  const { resolved = 0, error } = (await perform("marketsImports.sweep", location)) ?? {};
  return error ? { resolved, error } : { resolved };
}

/** Every market location's due work (the GM time-hook target). */
export async function processAllImports() {
  const type = `${MODULE_ID}.location`;
  for (const actor of game.actors.filter((a) => a.type === type && a.system.hasMarket)) await performHere("marketsImports.sweep", actor);
}

/** GM-client watcher: resolve due orders whenever world time advances. */
export function registerImportWatcher() {
  onTimeAdvanced(() => processAllImports());
}
