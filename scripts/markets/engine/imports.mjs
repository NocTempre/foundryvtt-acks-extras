/* global game, foundry, Hooks, Roll, fromUuid */
/**
 * Merchant importing (RR 124): order goods from a local or a regional hub,
 * paid up front, after the wait the imported market rules give that hub; on
 * the printed transit result the goods are lost and the payment forfeit.
 *
 * The order's fate is rolled AT PLACEMENT and stays hidden until due, so
 * resolution is deterministic under clock adjustments. Hubs are abstract in
 * v1 — availability checks run against the source class per order, with no
 * source-market ledger (ROADMAP).
 */
import { MODULE_ID, LANG, HOOKS } from "../constants.mjs";
import { priceBandOf, cellFor, itemKeyOf } from "../rules/availability.mjs";
import { getSetting } from "../settings.mjs";
import { toGp, bargainWinner, merchantFigures } from "../rules/pricing.mjs";
import { magicBasisOf, capVerdict } from "../rules/goods.mjs";
import { importPlan, dueImports, hubClass, HUBS } from "../rules/imports.mjs";
import { opposedBargain, pricedByHand, waitByHand } from "./by-hand.mjs";
import { bargaining, hubWait, marketRules, printedError } from "./printed.mjs";
import { commissionPlan } from "../rules/commissions.mjs";
import { registerHandler, executeAsGM, judgeDeclares, senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { actorAt } from "../../lib/util.mjs";
import { serializeMarketWrite } from "./market-writes.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { postCard } from "./receipt.mjs";
import { placesReady } from "../../lib/place.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets, refuseAnswer } from "../rules.mjs";
import { getTable } from "../../henchmen/rules/tables.mjs";
import { findRow, optTable } from "../../lib/tables.mjs";
import { now, onTimeAdvanced } from "../../henchmen/time.mjs";
import { daysUntil, secondsPerDay } from "../../lib/world-time.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { effectiveMarketClass } from "../../henchmen/engine/recruitment.mjs";
import { listedSource, orderedSource } from "./catalog-sources.mjs";
import { resolveEnchanting } from "./magic-commission.mjs";
import { partyOf } from "./parties.mjs";
import { resolveSpellWork } from "./spell-services.mjs";
import { processVentureActions, settleStanding } from "./ventures.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import {
  TRADE_TYPES,
  deliverGoods,
  isMasterwork,
  buyQuote, profiteersAt,
  marketMonthStart,
  resolveMonthlyAvailability,
  resolveSearchDayActions,
  bandGridFor,
  goodsOf,
  awayFromMarket,
  noteCapWaived,
  unitCostFor,
} from "./trade.mjs";
import { costSeenFrom } from "../../equipment/item-sheet/price-ledger.mjs";

const err = (error, data = {}) => ({ error, ...data });

const d100 = async () => (await new Roll("1d100").evaluate()).total;

/**
 * Place an import order: pay now, arrival (or hidden loss) already decided.
 * The hub is `payload.hub` ("local" or "regional"; anything else is local).
 * How far each hub shifts the market class, how long it takes and which
 * transit result loses the goods are printed figures read from the imported
 * market rules. Runs inside the market's write chain; a relayed request acts
 * for its user, who must own the buyer. An order over the month's cap that the
 * world's setting allows reports `capWaived` (the room that was left).
 */
export const placeImportOrder = marketSets.trade.command((location, payload) => {
  return serializeMarketWrite(location, () => writeImportOrder(location, payload));
}, { refuse: refuseAnswer });

/** `placeImportOrder` run inside the market's write chain. */
async function writeImportOrder(location, payload) {
  await placesReady(location);
  await ensureMarketClass(location);
  const { buyerUuid, itemName, sourceUuid = "", qty: rawQty, hub: rawHub, requestUserId = null, resolutionId = "" } = payload;
  const { merchantRanks, merchantCha } = merchantFigures(payload, judgeDeclares(requestUserId));
  const hub = Object.hasOwn(HUBS, rawHub) ? rawHub : "local";
  const qty = Math.max(1, Math.floor(Number(rawQty) || 1));

  const buyer = await actorAt(buyerUuid);
  if (!buyer) return err("noBuyer");
  if (!location?.system?.market?.goods) return err("noMarket");
  if (!senderOwns(requestUserId, buyer)) return err("notYours");
  const away = awayFromMarket(buyer, location, requestUserId);
  if (away) return away;

  const goods = location.system.market.goods;
  const existing = (goods.imports ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  if (resolutionId && existing.some((o) => o.id === resolutionId)) return err("duplicate");

  const entry = await listedSource({ sourceUuid, itemName });
  if (!entry) return err("noSource");
  const itemData = entry.data;
  if (!TRADE_TYPES.includes(itemData.type) || itemData.type === ITEM_TYPE.bundle) return err("untradeable");
  const costGp = unitCostFor(entry, requestUserId);
  if (!(costGp > 0)) return err("untradeable");
  if (isMasterwork(itemData, entry.variations) && !goods.masterworkContact) return err("masterworkGated");

  const hubRules = marketRules(["localHubShift", "regionalHubShift", "lostOnRoll"]);
  const wait = hubWait(hub);
  // A wait the calendar cannot count (no readable calendar) is no wait: refuse before the roll throws.
  if (!hubRules || !wait || !(wait.seconds > 0)) return printedError("marketRulesProse");
  const localClass = effectiveMarketClass(location, buyer);
  if (localClass == null) return err("noClass", { market: location.name });
  const sourceClass = hubClass(localClass, hub === "regional" ? hubRules.regionalHubShift : hubRules.localHubShift);
  // A magic item imports on the magic transaction grid and prices as Tower
  // stock, exactly as a local purchase of it does.
  const { magic, baseGp: magicBaseGp } = magicBasisOf(itemData, costGp);
  const grid = bandGridFor(magic);
  if (!grid) return err("tablesMissing");
  const band = priceBandOf(magic ? magicBaseGp : costGp, grid.rows);
  if (!band) return err("untradeable");
  const cell = cellFor(band, sourceClass);
  if (cell.kind === "none") return err("unavailable");

  // The importable quantity is the SOURCE market's monthly value (RR §IV.3);
  // %-cells roll one unit's existence fresh per order (abstract hub).
  let sourceDetail = "";
  let remaining = 1;
  if (cell.kind === "pct") {
    const roll = await d100();
    sourceDetail = `d100 ${roll} vs ${cell.chance}%`;
    if (roll > cell.chance) return err("hubOut", { detail: sourceDetail });
  } else {
    remaining = cell.n;
  }
  const verdict = capVerdict({ qty, remaining, enforce: Boolean(getSetting("marketsEnforceCaps")) });
  if (verdict === "exceeded") return err("capExceeded", { remaining });
  const capWaived = verdict === "waived" ? remaining : null;

  // Price as a local purchase (demand and Bargaining still apply; the hub's
  // advantage is availability, not price).
  const partyRanks = abilityRank(buyer, "Bargaining");
  const swing = !magic && partyRanks > 0 && merchantRanks > 0 ? bargaining() : null;
  const opposed = swing ? await opposedBargain({ trader: buyer, partyRanks, merchantRanks, merchantCha, rankBonus: swing.rankBonus, payload }) : null;
  const bargain = magic ? null : bargainWinner({ partyRanks, merchantRanks, opposedWinner: opposed?.winner ?? null });
  const priced = pricedByHand(buyQuote({ itemData, costGp, magic, magicBaseGp, goods, bargain, dearerPct: profiteersAt(location) }), payload);
  if (priced.error) return priced;
  const totalGp = toGp(priced.unitCp * qty);
  const paid = await adapter.spendGold(buyer, totalGp, game.i18n.format(`${LANG}.imports.payReason`, { qty, name: itemData.name }), { to: location, at: location, within: location, judge: judgeDeclares(requestUserId) });
  if (!paid) return err("insufficientGold");

  const roll = (await new Roll(wait.dice).evaluate()).total;
  const t = now();
  const plan = waitByHand(importPlan({ roll, wait, lostOnRoll: hubRules.lostOnRoll, placedTime: t }), payload, t);
  const order = {
    id: resolutionId || foundry.utils.randomID(),
    partyId: partyOf(buyer).id,
    buyerUuid: buyer.uuid,
    itemKey: itemKeyOf(itemData.name),
    itemName: itemData.name,
    sourceUuid: entry.uuid,
    qty,
    unitPriceCp: priced.unitCp,
    totalCp: priced.unitCp * qty,
    hub,
    placedTime: t,
    arrivalTime: plan.arrivalTime,
    lost: plan.lost,
    status: "ordered",
    rollDetail: `${plan.detail}${[sourceDetail, opposed?.detail].filter(Boolean).map((part) => `; ${part}`).join("")}`,
    lastResolutionId: "",
  };

  const log = (location.system.market.marketLog ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  log.push({
    time: t,
    type: "importOrder",
    note: `${buyer.name}: ordered ${qty}× ${itemData.name} from ${hub} hub for ${totalGp}gp`,
    ref: order.id,
    actorUuid: buyer.uuid,
    gp: -totalGp,
  });
  await location.update({
    "system.market.goods.imports": [...existing, order],
    "system.market.marketLog": log,
  });

  await postCard(
    location,
    buyer,
    `<strong>${game.i18n.format(`${LANG}.imports.orderedLine`, { buyer: buyer.name, qty, name: itemData.name, location: location.name })}</strong><br>${
      game.i18n.format(`${LANG}.imports.paid`, { total: totalGp })}`,
  );
  Hooks.callAll(HOOKS.IMPORT_ORDERED, { location, buyer, itemName: itemData.name, qty, totalGp });
  return { ok: true, totalGp, etaDays: daysUntil(plan.arrivalTime, t), ...(grid.fallback ? { gridFallback: true } : {}), ...(capWaived != null ? { capWaived } : {}) };
}

/**
 * Resolve every due order on one location: deliver to the buyer, or reveal
 * the loss. Idempotent — resolved rows change status; a sweep that resolved
 * something stamps `lastProcessedTime` with its write, and one that resolved
 * nothing writes no place. The sweep writes the market's venture lists with the rest, so it
 * runs on the market's one writer (the connected GM's client) and holds the
 * market's write chain from its first read to its last write.
 */
export async function processImports(location) {
  if (writerElsewhere()) {
    return (await executeAsGM("marketsProcessImports", { locationUuid: location.uuid })) ?? { resolved: 0 };
  }
  return sweepMarket(location);
}

/** `processImports` on the writer's client, inside the market's write chain. */
function sweepMarket(location) {
  return serializeMarketWrite(location, () => sweepMarketNow(location));
}

/** The sweep's body: every read of the market's documents sits inside the chain. */
async function sweepMarketNow(location) {
  const goods = location.system.market?.goods;
  if (!goods) return { resolved: 0 };
  const t = now();
  // The till replenishes with the month before anything spends from it.
  try {
    const { refreshTill } = await import("./till.mjs");
    await refreshTill(location);
  } catch (error) {
    console.warn(`${MODULE_ID} | till refresh failed for ${location.name}`, error);
  }
  // Extended-search days resolve FIRST, as their own write, so the rest of
  // the sweep (searches especially) reads the raised caps.
  let resolvedSearchDays = 0;
  try {
    resolvedSearchDays = await resolveSearchDayActions(location, t);
  } catch (error) {
    console.error(`${MODULE_ID} | search-day resolution failed for ${location.name}`, error);
  }
  // Spell days and perpetual fees write themselves, before the sweep reads the ledger.
  let resolvedSpells = 0;
  try {
    resolvedSpells = ((await resolveSpellWork(location, t)) ?? 0) + ((await resolveEnchanting(location, t)) ?? 0);
    resolvedSpells += Number((await settleStanding(location, t)) ?? 0);
  } catch (error) {
    console.error(`${MODULE_ID} | a market's spell services could not be settled`, error);
  }
  const log = (location.system.market.marketLog ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  const updates = {};
  let resolved = resolvedSearchDays + resolvedSpells;

  // Imports: arrivals deliver, losses reveal, both on their rolled dates.
  const orders = (goods.imports ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  const due = dueImports(orders, t);
  for (const order of due) {
    const buyer = await actorAt(order.buyerUuid);
    if (order.lost) {
      order.status = "lostRevealed";
      log.push({ time: t, type: "importLost", note: `${order.qty}× ${order.itemName}: lost in transit (${order.rollDetail})`, actorUuid: order.buyerUuid ?? "", gp: 0 });
      if (buyer) {
        await postCard(location, buyer, `<strong>${game.i18n.format(`${LANG}.imports.lostLine`, { qty: order.qty, name: order.itemName })}</strong>`);
      }
    } else {
      const entry = await orderedSource(order);
      if (!entry || !buyer) {
        // Nothing to deliver to — leave the record for the Judge rather than
        // silently consuming it.
        log.push({ time: t, type: "importArrived", note: `${order.qty}× ${order.itemName}: arrived but undeliverable (missing ${buyer ? "source item" : "buyer"})` });
        order.status = "delivered";
        resolved += 1;
        continue;
      }
      await deliverGoods(buyer, { entry, qty: order.qty });
      order.status = "delivered";
      log.push({ time: t, type: "importArrived", note: `${buyer.name}: ${order.qty}× ${order.itemName} arrived`, actorUuid: buyer.uuid, gp: 0 });
      await postCard(location, buyer, `<strong>${game.i18n.format(`${LANG}.imports.arrivedLine`, { buyer: buyer.name, qty: order.qty, name: order.itemName, location: location.name })}</strong>`);
    }
    resolved += 1;
    Hooks.callAll(HOOKS.IMPORT_RESOLVED, { location, order });
  }
  if (due.length) updates["system.market.goods.imports"] = orders;

  // Commissions: finished builds deliver.
  const commissions = (goods.commissions ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  const built = commissions.filter((o) => o.status === "building" && Number(o.completionTime) <= t);
  for (const order of built) {
    const buyer = await actorAt(order.buyerUuid);
    const entry = await orderedSource(order);
    order.status = "delivered";
    resolved += 1;
    if (!entry || !buyer) {
      log.push({ time: t, type: "commissionDone", note: `${order.qty}× ${order.itemName}: finished but undeliverable (missing ${buyer ? "source item" : "buyer"})` });
      continue;
    }
    await deliverGoods(buyer, { entry, qty: order.qty });
    log.push({ time: t, type: "commissionDone", note: `${buyer.name}: ${order.qty}× ${order.itemName} finished`, actorUuid: buyer.uuid, gp: 0 });
    await postCard(location, buyer, `<strong>${game.i18n.format(`${LANG}.commissions.doneLine`, { buyer: buyer.name, qty: order.qty, name: order.itemName })}</strong>`);
  }
  if (built.length) updates["system.market.goods.commissions"] = commissions;

  // Venture actions: dedicated days resolve once their day has passed.
  const ventureSweep = await processVentureActions(location, log, t);
  if (ventureSweep) {
    for (const [list, rows] of Object.entries(ventureSweep)) updates[`system.market.goods.${list}`] = rows;
    resolved += 1;
  }

  // Directed searches: a fresh market month gets a fresh look.
  const goodsWrites = { goods: goodsOf(location), dirty: false };
  const searchSweep = await processSearches(location, goodsWrites, log, t);
  if (searchSweep.changed) {
    updates["system.market.goods.searches"] = searchSweep.searches;
    resolved += searchSweep.searches.filter((o) => o.status === "found").length;
  }
  if (goodsWrites.dirty) {
    updates["system.market.goods.ledger"] = goodsWrites.goods.ledger;
    updates["system.market.goods.existenceRolls"] = goodsWrites.goods.existenceRolls;
    updates["system.market.goods.totals"] = goodsWrites.goods.totals;
    updates["system.market.goods.partyMonths"] = goodsWrites.goods.partyMonths;
  }

  // A sweep that resolved nothing writes nothing: every due check reads its own
  // stored time, so no reader needs the stamp, and a write here would touch every
  // market place on every advance.
  if (!Object.keys(updates).length) return { resolved };
  updates["system.market.goods.lastProcessedTime"] = t;
  updates["system.market.marketLog"] = log;
  await location.update(updates);
  return { resolved };
}

/**
 * Commission an item's construction (RR §IV.11): the item is a project of
 * its base cost, built at the chosen worker's construction rate; the wages
 * for the duration are paid up front and the finished goods deliver at
 * completion through the same due-work sweep as imports. Runs inside the
 * market's write chain; a relayed request acts for its user, who must own the
 * buyer.
 */
export const placeCommission = marketSets.commission.command((location, payload) => {
  return serializeMarketWrite(location, () => writeCommission(location, payload));
}, { refuse: refuseAnswer });

/** `placeCommission` run inside the market's write chain. */
async function writeCommission(location, payload) {
  const { buyerUuid, itemName, sourceUuid = "", qty: rawQty, worker, requestUserId = null, resolutionId = "" } = payload;
  const qty = Math.max(1, Math.floor(Number(rawQty) || 1));
  const buyer = await actorAt(buyerUuid);
  if (!buyer) return err("noBuyer");
  const goods = location?.system?.market?.goods;
  if (!goods) return err("noMarket");
  if (!senderOwns(requestUserId, buyer)) return err("notYours");
  const away = awayFromMarket(buyer, location, requestUserId);
  if (away) return away;
  const existing = (goods.commissions ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  if (resolutionId && existing.some((o) => o.id === resolutionId)) return err("duplicate");

  const entry = await listedSource({ sourceUuid, itemName });
  if (!entry) return err("noSource");
  const itemData = entry.data;
  if (!TRADE_TYPES.includes(itemData.type) || itemData.type === ITEM_TYPE.bundle) return err("untradeable");
  const costGp = unitCostFor(entry, requestUserId);
  if (!(costGp > 0)) return err("untradeable");
  // A magic item is a spellcaster's research, never a craftsman's project (JJ 131).
  if (magicBasisOf(itemData, costGp).magic) return err("magicCommission");
  // A masterwork is a grandmaster's work — the same contact gate (RR §IV.6).
  if (isMasterwork(itemData, entry.variations) && !goods.masterworkContact) return err("masterworkGated");

  const rateRow = findRow(optTable("construction", "wageAndConstructionRates")?.rows ?? [], (r) => r.worker === worker);
  if (!rateRow) return err("noRates");
  const plan = commissionPlan({ costCp: Math.round(costGp * 100) * qty, rateRow });
  // A calendar with no month has no wage to state: refuse rather than charge a guess.
  if (!plan || plan.wagesCp == null) return err("noRates");

  const wagesGp = toGp(plan.wagesCp);
  const paid = await adapter.spendGold(buyer, wagesGp, game.i18n.format(`${LANG}.commissions.payReason`, { qty, name: itemData.name }), { to: location, at: location, within: location, judge: judgeDeclares(requestUserId) });
  if (!paid) return err("insufficientGold");

  const t = now();
  const order = {
    id: resolutionId || foundry.utils.randomID(),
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
  const log = (location.system.market.marketLog ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  log.push({
    time: t,
    type: "commission",
    note: `${buyer.name}: commissioned ${qty}× ${itemData.name} (${worker}, ${plan.days} days, ${wagesGp}gp wages)`,
    ref: order.id,
    actorUuid: buyer.uuid,
    gp: -(Number(wagesGp) || 0),
  });
  await location.update({
    "system.market.goods.commissions": [...existing, order],
    "system.market.marketLog": log,
  });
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
 * the due-work sweep; a find is announced, never auto-bought. Runs inside the
 * market's write chain; a relayed request acts for its user, who must own the
 * buyer.
 */
export function createItemSearch(location, payload) {
  return serializeMarketWrite(location, () => writeItemSearch(location, payload));
}

/** `createItemSearch` run inside the market's write chain. */
async function writeItemSearch(location, payload) {
  const { buyerUuid, itemName, sourceUuid = "", qty: rawQty, requestUserId = null, resolutionId = "" } = payload;
  const qty = Math.max(1, Math.floor(Number(rawQty) || 1));
  const buyer = await actorAt(buyerUuid);
  if (!buyer) return err("noBuyer");
  const goods = location?.system?.market?.goods;
  if (!goods) return err("noMarket");
  if (!senderOwns(requestUserId, buyer)) return err("notYours");
  const away = awayFromMarket(buyer, location, requestUserId);
  if (away) return away;
  const existing = (goods.searches ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  if (resolutionId && existing.some((o) => o.id === resolutionId)) return err("duplicate");
  const entry = await listedSource({ sourceUuid, itemName });
  if (!entry) return err("noSource");
  const key = itemKeyOf(entry.data.name);
  if (existing.some((o) => o.status === "active" && o.itemKey === key && o.partyId === partyOf(buyer).id)) {
    return err("alreadySearching");
  }
  const t = now();
  const search = {
    id: resolutionId || foundry.utils.randomID(),
    partyId: partyOf(buyer).id,
    buyerUuid: buyer.uuid,
    itemKey: key,
    itemName: entry.data.name,
    sourceUuid: entry.uuid,
    qty,
    createdTime: t,
    // This month's shelves were already in view when the search was posted;
    // the first fresh look is next month's roll.
    lastRolledMonth: marketMonthStart(t),
    status: "active",
  };
  const log = (location.system.market.marketLog ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  log.push({ time: t, type: "search", note: `${buyer.name}: searching for ${qty}× ${entry.data.name}`, ref: search.id, actorUuid: buyer.uuid, gp: 0 });
  await location.update({
    "system.market.goods.searches": [...existing, search],
    "system.market.marketLog": log,
  });
  return { ok: true };
}

/** Cancel a directed search (its owner or the GM), inside the market's write chain. */
export function cancelItemSearch(location, request) {
  return serializeMarketWrite(location, () => writeSearchCancel(location, request));
}

/** `cancelItemSearch` run inside the market's write chain. */
async function writeSearchCancel(location, { searchId, requestUserId = null }) {
  const goods = location?.system?.market?.goods;
  if (!goods) return err("noMarket");
  const searches = (goods.searches ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  const search = searches.find((o) => o.id === searchId);
  if (!search) return err("noSearch");
  if (!senderOwns(requestUserId, await actorAt(search.buyerUuid))) return err("notYours");
  search.status = "cancelled";
  await location.update({ "system.market.goods.searches": searches });
  return { ok: true };
}

/**
 * Re-examine active searches against a fresh market month. Rolls land in
 * the shared goods rows (the searcher's own %-find first, then the town's
 * stock), so a find here is the same find the buy flow will honor.
 */
async function processSearches(location, goodsWrites, log, t) {
  const goods = location.system.market.goods;
  const monthStart = marketMonthStart(t);
  const searches = (goods.searches ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));
  let changed = false;
  for (const search of searches) {
    if (search.status !== "active" || Number(search.lastRolledMonth) >= monthStart) continue;
    search.lastRolledMonth = monthStart;
    changed = true;
    const buyer = await actorAt(search.buyerUuid);
    const entry = buyer ? await orderedSource(search) : null;
    if (!entry) continue;
    // A sweep acts for the searching party, so the band is the one a player reads.
    const seenGp = costSeenFrom(entry.data, entry.variations ?? [], { gm: false });
    const { magic, baseGp } = magicBasisOf(entry.data, seenGp);
    const state = await resolveMonthlyAvailability(location, goodsWrites.goods, {
      itemData: entry.data,
      bandValueGp: magic ? baseGp : seenGp,
      magic,
      trader: buyer,
      direction: "bought",
    });
    if (state.error) continue;
    goodsWrites.dirty = true;
    if (state.room.remaining >= Math.max(1, search.qty)) {
      search.status = "found";
      log.push({ time: t, type: "searchFound", note: `${search.qty}× ${search.itemName}: found for ${buyer.name}`, actorUuid: buyer.uuid, gp: 0 });
      await postCard(location, buyer, `<strong>${game.i18n.format(`${LANG}.searches.foundLine`, { qty: search.qty, name: search.itemName, location: location.name })}</strong>`);
    }
  }
  return { searches, changed };
}

/** Every market location's due imports (the GM time-hook target). */
export async function processAllImports() {
  const type = `${MODULE_ID}.location`;
  for (const actor of game.actors.filter((a) => a.type === type && a.system.hasMarket)) {
    try {
      await sweepMarket(actor);
    } catch (error) {
      console.error(`${MODULE_ID} | import processing failed for ${actor.name}`, error);
    }
  }
}

/** GM-client watcher: resolve due orders whenever world time advances. */
export function registerImportWatcher() {
  onTimeAdvanced(() => processAllImports());
}

/* ------------------------- socket relays ------------------------- */

registerHandler("marketsImportOrder", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return placeImportOrder(location, payload);
});

registerHandler("marketsCommission", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return placeCommission(location, payload);
});

registerHandler("marketsSearch", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return createItemSearch(location, payload);
});

registerHandler("marketsSearchCancel", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return cancelItemSearch(location, payload);
});

registerHandler("marketsProcessImports", async ({ locationUuid, requestUserId = null }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  if (!senderOwns(requestUserId, location)) return err("notYours");
  return sweepMarket(location);
});

/**
 * The order paths' dispatch: relay to the connected GM's client, whoever asks;
 * with no GM connected write here when this seat owns the location and the
 * buyer, else ask the GM. The handler it relays to runs the same function
 * through the market's chain.
 */
async function dispatch(handler, fn, location, payload, buyerUuidField = "buyerUuid") {
  if (writerElsewhere()) return executeAsGM(handler, { locationUuid: location.uuid, ...payload });
  const target = payload[buyerUuidField] ? await fromUuid(payload[buyerUuidField]).catch(() => null) : null;
  const canLocal = game.user.isGM || (location.isOwner && (target == null || Boolean(target.isOwner)));
  if (canLocal) return fn(location, { ...payload, requestUserId: game.user.isGM ? null : game.user.id });
  return executeAsGM(handler, { locationUuid: location.uuid, ...payload });
}

/** Place an import order, routed by `dispatch`; the seat tells its user of a waived cap. */
export async function performImportOrder(location, payload) {
  return noteCapWaived(await dispatch("marketsImportOrder", placeImportOrder, location, payload));
}

/** Commission an item, routed by `dispatch`. */
export async function performCommission(location, payload) {
  return dispatch("marketsCommission", placeCommission, location, payload);
}

/** Post a directed search, routed by `dispatch`. */
export async function performItemSearch(location, payload) {
  return dispatch("marketsSearch", createItemSearch, location, payload);
}

/** Cancel a directed search, routed by `dispatch`. */
export async function performSearchCancel(location, payload) {
  return dispatch("marketsSearchCancel", cancelItemSearch, location, payload);
}
