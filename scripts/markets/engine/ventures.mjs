/* global game, ui, foundry, Hooks, Roll, fromUuid, fromUuidSync */
/**
 * Arbitrage ventures (RR §VIII.6), time-queued: entering the market,
 * assessing supply and demand, and soliciting buyers or sellers are each a
 * DEDICATED DAY — posted now, resolved by the due-work sweep once their day
 * has passed. Trading merchandise spends what a resolved solicitation
 * opened, at the month's rolled market price, or the one the trader haggled it to
 * (`engine/haggling.mjs`). A mercantile network in a known market reads each
 * solicitation one class larger or at more impact (`engine/network.mjs`);
 * steady trade routes are future work (ROADMAP).
 */
import { MODULE_ID, LANG, ITEM_FLAG, STABLED_FLAG } from "../constants.mjs";
import {
  parseStones,
  parseTollCpPerSt,
  marketImpact,
  assessmentOutcome,
  merchMarketPriceCp,
  pendingDuplicate,
  cancelVerdict,
  leaveMarket,
  planLoadDraw,
  NETWORK_MODES,
  ventureKey,
  inVenture,
  entryConflict,
  vehiclesEntered,
} from "../rules/arbitrage.mjs";
import { haggleOf, tradedCp } from "../rules/haggle.mjs";
import { closeDayGap, nextDayEnd, visitOf } from "../rules/venture-days.mjs";
import { byHand } from "./by-hand.mjs";
import { resolveTripDay, tripDayRefusal, tripsOf } from "./carriage.mjs";
import { settleLoans } from "./capital.mjs";
import { settleGuildhouses } from "./guildhouses.mjs";
import { endShifts } from "./class-shifts.mjs";
import { settleInvestments } from "./investments.mjs";
import { rumorDice } from "./printed-trade.mjs";
import { resolveRumorDay, rumorDayRefusal } from "./rumors.mjs";
import { continueVisits } from "./visits.mjs";
import { settlePrices, wearPrice } from "./price-drift.mjs";
import { countedSpace, noteHandled, settleRents, stillLoading, warehouseWork } from "./warehouses.mjs";
import { isProvider, stockProvider } from "../../lib/storage.mjs";
import { tradeFavour, scarceRefusal, solicitDay, unreadFor } from "./trade-terms.mjs";
import { stayOwed, stayStart, STABLED_AS } from "../rules/stay.mjs";
import { marketKnownTo } from "./known-market.mjs";
import { toGp } from "../rules/pricing.mjs";
import { GATE_TOLLS } from "../rules/gate-toll.mjs";
import { mayEditThrows } from "../../lib/throw-dialog.mjs";
import { registerHandler, executeAsGM, judgeDeclares, requesterOf, senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { serializeMarketWrite } from "./market-writes.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { actorAt, actorOfUuid, isPrimaryGM } from "../../lib/util.mjs";
import { postCard } from "./receipt.mjs";
import { roundHalfEven } from "../../lib/hp-logic.mjs";
import { coinReach } from "../../lib/money.mjs";
import { inGoodsTurn } from "../../lib/goods-turn.mjs";
import { worldSeason } from "../../formation/season.mjs";
import { dayOfWorldTime, nextMonthStart, secondsPerDay } from "../../lib/world-time.mjs";
import { now } from "../../henchmen/time.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets, refuseAnswer, refuseQuiet } from "../rules.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { partyOf, partyMembers } from "./parties.mjs";
import { marketMonthStart, storedTime, awayFromMarket } from "./trade.mjs";
import { rankOf } from "../../lib/capabilities.mjs";
import { impactLimits, assessmentBands, assessmentReveals, priceShifts, printedError } from "./printed.mjs";
import { demandFor, goodsFor, mayTrade, merchandiseFor, ownDemandFor } from "./merchandise.mjs";
import { characteristicsFor, entryQuote, gateTollOf, settleToll, settleTariff, extraCpOf, stayCpPerDayOf, stabledAsOf } from "./gate.mjs";
import { writeReport } from "./trade-objects.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { holdOf } from "../../vehicles/hold.mjs";
import { quantityOf, storageFlagOf } from "../../lib/storage-logic.mjs";
import { stackCountOf } from "../../lib/item-model.mjs";
import { placesReady } from "../../lib/place.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { alreadyWritten } from "./market-ledger.mjs";
import { costAfter, keepCost, meanCostCp } from "./load-cost.mjs";

/** The days a carrier asks for cargo or passengers on, each for one announced trip. */
const TRIP_DAYS = new Set(["shippers", "travellers"]);

const err = (error, data = {}) => ({ error, ...data });

const clone = (rows) => (rows ?? []).map((r) => r.toObject?.() ?? foundry.utils.deepClone(r));

/**
 * The imported table a dedicated day's kind cannot resolve without, when it is
 * unread: entering needs the impact limits, assessing its result bands,
 * soliciting the monthly price shifts. Null when the day can go ahead.
 */
function venturePrerequisite(kind) {
  if (kind === "enter" && !impactLimits()) return "impactProse";
  if (kind === "assess" && !(assessmentBands() && assessmentReveals())) return "assessmentProse";
  if (kind === "solicit" && !priceShifts()) return "priceShiftProse";
  if (kind === "rumors" && !rumorDice()) return "rumorProse";
  return null;
}

/**
 * Why a day beside the arbitrage may not be posted, or null: a trip's asking, or a day of rumors.
 * @param {unknown} location
 * @param {unknown} actor
 * @param {{kind: string, tripId: string, judge: boolean}} day
 */
function idleDay(location, actor, day) {
  if (day.kind === "rumors") return rumorDayRefusal(location, /** @type {never} */ (actor), day.judge);
  return TRIP_DAYS.has(day.kind) ? tripDayRefusal(location, /** @type {never} */ (actor), day) : null;
}

/**
 * Log a day that could not resolve because a table it reads is absent. The
 * action is spent; the market log carries one failed row and nothing is
 * posted.
 */
function logUnresolved(actor, action, log, t) {
  log.push({ time: t, type: "ventureFailed", note: `${actor.name}: ${action.kind} could not resolve`, actorUuid: actor.uuid, gp: 0 });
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

/** Stones of one merchandise category a holder carries as loads (one unit per stone, across every stack). */
export function loadsHeld(holder, category, traderUuid = holder?.uuid ?? null) {
  return loadStacks(holder, category, traderUuid).reduce((sum, i) => sum + Math.max(0, stackCountOf(i) ?? 0), 0);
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

/**
 * The vehicles a venture entered with, as documents — where its loads are
 * bought into and sold from. A vehicle deleted since drops out.
 */
export function ventureVehicles(venture) {
  return (venture?.vehicleUuids ?? []).map((uuid) => fromUuidSync(uuid)).filter((a) => a?.type === VEHICLE_TYPE);
}

/**
 * The vehicles a trader declares at entry, checked: each must be a vehicle the
 * requesting seat owns. The gate weighs what they bring (`entryQuote`).
 */
async function enteringVehicles(uuids, requestUserId) {
  const user = requesterOf(requestUserId);
  const out = { uuids: [], names: [], docs: [] };
  for (const uuid of new Set((uuids ?? []).filter(Boolean))) {
    const doc = await fromUuid(uuid).catch(() => null);
    if (doc?.type !== VEHICLE_TYPE) return err("noVehicle");
    if (!user?.isGM && !doc.testUserPermission(user, "OWNER")) return err("notYourVehicle");
    out.uuids.push(doc.uuid);
    out.names.push(doc.name);
    out.docs.push(doc);
  }
  return out;
}

/**
 * One venture row for the month, if any: the party's, or with `entrantUuid`
 * the row of the party's character who entered separately.
 */
export function ventureOf(location, partyId, monthStart = marketMonthStart(), entrantUuid = "") {
  return (location.system.market?.goods?.ventures ?? []).find((v) => inVenture(v, { partyId, entrantUuid }) && Number(v.monthStartTime) === monthStart);
}

/** The venture an actor acts in at a market this month (`ventureKey`), read from the location's rows. */
function keyFor(location, actor, monthStart, actions = location.system.market?.goods?.actions) {
  return ventureKey({ ventures: location.system.market?.goods?.ventures, actions }, { partyId: partyOf(actor).id, actorUuid: actor.uuid, monthStart });
}

/**
 * The venture row an actor acts in this month, if any: their party's, or
 * their own where the party's characters entered separately (`ventureKey`).
 * Reading venture state for a character goes through this; `ventureOf` reads
 * a row by its party.
 */
export function ventureFor(location, actor, monthStart = marketMonthStart()) {
  if (!actor) return undefined;
  const key = keyFor(location, actor, monthStart);
  return ventureOf(location, key.partyId, monthStart, key.entrantUuid);
}

/** How a good smuggled past the gate reads on a card: its label, how much, and whose it is. */
const smuggledText = (row) => `${row.label} (${row.kind === "item" ? row.stones : `${row.stones} st`}, ${row.holderName})`;

/**
 * How a city gate's throws read: the toll's, in gp, and the duty's, as a
 * percent, each as formula and total. Empty for the class's way, whose toll
 * is not thrown and whose tariff names its tiers.
 */
function cityThrows(gate, { tollRoll, tariff }) {
  if (!gate?.toll) return "";
  return [tollRoll ? `toll ${tollRoll.formula} → ${tollRoll.total}gp` : "", ...(tariff?.rolls ?? []).map((r) => `duty ${r.formula} → ${r.total}%`)].filter(Boolean).join("; ");
}

/**
 * The ledger's account of a gate: what was charged and paid, and what was
 * smuggled past it. `settled` carries the settled toll and tariff (`tollCp`,
 * `tariffCp`, `tollRoll`, `tariff`); a city gate's note names its throws.
 */
function gateNote(gate, settled) {
  const { tollCp, tariffCp } = settled;
  const paidCp = tollCp + tariffCp + extraCpOf(gate);
  const throws = cityThrows(gate, settled);
  const charges = [
    gate.sneaked
      ? "sneaked in"
      : gate.privilege
        ? "ruler's privilege"
        : gate.toll
          ? `toll ${toGp(tollCp)}gp, duty ${toGp(tariffCp)}gp${throws ? ` (${throws})` : ""}`
          : `toll ${toGp(tollCp)}gp, tariff ${toGp(tariffCp)}gp`,
    ...gate.extra.map((c) => `${c.label} ${toGp(c.cp)}gp`),
  ].join(", ");
  const paid = paidCp > 0 ? `${toGp(paidCp)}gp: ${charges} paid` : `${charges}, nothing paid`;
  return ` (${paid})${gate.smuggled.length ? ` Smuggled: ${gate.smuggled.map(smuggledText).join(", ")}.` : ""}${stayNote(gate.stay)}`;
}

/** How an animal line of a stay reads in the ledger. */
const ANIMAL_TEXT = Object.freeze({ elephant: "elephant", horse: "horse", camelDonkeyOx: "camel, donkey or ox" });

/** The ledger's account of a stay as the gate figured it: the day's fee, where, and each line's share, or the privilege that waives it. */
function stayNote(stay) {
  if (!stay?.lines?.length && !(stay?.cpPerDay > 0)) return "";
  if (stay.privilege) return " Stay: waived (ruler's privilege).";
  const lines = stay.lines.map((l) => `${l.name || `${l.count} ${ANIMAL_TEXT[l.unit] ?? l.unit}`} ${toGp(l.cp)}gp`).join(", ");
  return ` Stay: ${toGp(stay.cpPerDay)}gp a day, ${stay.at === "anchor" ? "anchored and pastured outside" : "berthed and stabled"}${lines ? ` (${lines})` : ""}, charged when the visit ends.`;
}

/**
 * Remember on each land vehicle brought how its owner stabled it this time
 * (`STABLED_FLAG`), where that differs from what it reads as now
 * (`stabledAsOf`). The entry is paid by then, so a vehicle that cannot be
 * written keeps its old reading and the entry stands.
 */
async function rememberStabling(vehicles, stabled) {
  for (const v of vehicles) {
    const as = stabled?.[v.uuid];
    if (v.system?.kind === "sea" || !STABLED_AS.includes(as) || as === stabledAsOf(v)) continue;
    try {
      await v.update({ [`flags.${MODULE_ID}.${ITEM_FLAG}.${STABLED_FLAG}`]: as });
    } catch (error) {
      console.warn(`${MODULE_ID} | how ${v.name} is stabled could not be remembered`, error);
    }
  }
}

/**
 * Tell the Judge, and the trader's owners, what the party smuggles past the
 * gate, or that it sneaks in. The attempt is the Judge's: this feature
 * throws nothing for it.
 */
async function postSmuggling(location, actor, gate) {
  if (!gate.sneaked && !gate.smuggled.length) return;
  const esc = foundry.utils.escapeHTML;
  const goods = gate.smuggled.map((row) => esc(smuggledText(row))).join(", ") || game.i18n.localize(`${LANG}.ventures.smuggledNothing`);
  await postCard(location, actor, game.i18n.format(`${LANG}.ventures.${gate.sneaked ? "sneakedLine" : "smuggledLine"}`, { name: esc(actor.name), location: esc(location.name), goods }));
}

/**
 * Post a dedicated-day venture action. Entering pays the gate NOW — toll,
 * tariff and any charge a Judge's hook adds, in one payment from the trader,
 * collected on arrival — and an assessment its bribe (the merchants pocket it
 * whatever the day brings); the rest of the day's outcome lands when the
 * sweep resolves it. An assessment arrives with the Judge's roll already made
 * on the influence page (`roll: {natural, total}`); one posted without a roll
 * is rolled bare (2d6 + Charisma) by the sweep. The same trader's same day
 * cannot wait in the queue twice.
 *
 * An entry's payload says what the party brings to the gate besides its
 * vehicles (`entryQuote`): `forSale` and `smuggled` name goods by `goodKey`,
 * `sneak` sneaks the party in, and `stayAt`, `animals` and `stabled` say
 * where its ships and animals wait, how many animals come besides the
 * vehicles' teams, and how each land vehicle is stabled; the stay's daily
 * fee is recorded, not taken, and is charged when the visit ends. Its
 * `mode` (`VENTURE_MODES`) says whether the trader enters as the party or
 * separately (RR ch. 8, Entering the Market, step 2, Parties), the party's
 * characters counted as its roster (`partyMembers`) with the trader;
 * anything else enters as the party (`entryConflict` has the refusals). A
 * vehicle already through the gate this month enters once. Every other day
 * is posted in the venture the trader acts in (`ventureKey`).
 */
export const postVentureAction = marketSets.venture.command((location, payload) => {
  return serializeMarketWrite(location, () => writeVentureAction(location, payload));
}, { refuse: refuseAnswer });

/**
 * `postVentureAction` run inside the market's write chain.
 * @param {Actor.Implementation} location
 * @param {{kind: string, actorUuid: string, category?: string, tripId?: string, requestUserId?: string | null, networkMode?: string, cargoSt?: number, vehicleUuids?: string[],
 *   resolutionId?: string, roll?: number | null, bribeGp?: number, forSale?: object[], smuggled?: object[], sneak?: boolean, mode?: string,
 *   stayAt?: string, animals?: object, stabled?: object, useClass?: number | null, useImpact?: number | null}} payload `useClass` and `useImpact` a standing typed over the worked one
 */
async function writeVentureAction(location, payload) {
  await placesReady(location);
  await ensureMarketClass(location);
  const { kind, actorUuid, category = "", tripId = "", cargoSt = 0, vehicleUuids = [], requestUserId = null, resolutionId = "", roll = null, bribeGp = 0, networkMode = "auto", forSale = [], smuggled = [], sneak = false, mode = "party", stayAt = "berth", animals = {}, stabled = {}, useClass = null, useImpact = null, tollGp = null, tariffGp = null } = payload;
  const actor = await actorAt(actorUuid);
  if (!actor) return err("noBuyer");
  const goods = location.system.market?.goods;
  if (!goods) return err("noMarket");
  if (!senderOwns(requestUserId, actor)) return err("notYours");
  const away = awayFromMarket(actor, location, requestUserId);
  if (away) return away;
  const actions = clone(goods.actions);
  const t = now();
  const monthStart = marketMonthStart(t);
  const party = partyOf(actor);
  const key = keyFor(location, actor, monthStart, actions);
  if (resolutionId && actions.some((a) => a.id === resolutionId)) return err("duplicate");
  if (pendingDuplicate(actions, { kind, actorUuid: actor.uuid, category, tripId, venture: key })) return err("duplicatePending");
  // Refused now, before the toll is taken, rather than spent as a day that cannot resolve.
  const unread = venturePrerequisite(kind);
  if (unread) return printedError(unread);
  const sought = kind === "solicit" ? merchandiseFor(category) : null;
  const untold = sought ? unreadFor(location, actor, sought) : "";
  if (untold) return printedError(untold);
  const idle = idleDay(location, actor, { kind, tripId, judge: judgeDeclares(requestUserId) });
  if (idle) return idle;

  let tollCp = 0;
  let tariff = null;
  let privilege = null;
  let gate = null;
  let tollPaid = null;
  let typedCharges = "";
  let rolledPrices = null;
  let entrants = 0;
  const bribe = kind === "assess" ? Math.max(0, Number.isFinite(bribeGp) ? bribeGp : 0) : 0;
  let capacitySt = 0;
  let brought = { uuids: [], names: [] };

  if (kind === "enter") {
    const characters = new Set([actor.uuid, ...partyMembers(party.id).map((a) => a.uuid)]).size;
    const conflict = entryConflict({ ventures: goods.ventures, actions }, { partyId: party.id, actorUuid: actor.uuid, monthStart, mode, characters });
    if (conflict.error) return err(conflict.error);
    entrants = conflict.entrants;
    brought = await enteringVehicles(vehicleUuids, requestUserId);
    if (brought.error) return brought;
    const through = vehiclesEntered({ ventures: goods.ventures, actions }, monthStart);
    const twice = brought.docs.find((v) => through.has(v.uuid));
    if (twice) return err("vehicleEntered", { vehicle: twice.name });
    // Entering declares what the party brings: the vehicles, plus any other
    // capacity (porters, pack animals) stated as a number, the goods declared
    // for sale and those smuggled, or a party sneaking in. The gate assesses
    // the book's charges on it.
    const declared = { vehicles: brought.docs, otherSt: cargoSt, forSale, smuggled, sneak, separately: entrants > 0, stayAt, animals, stabled, requestUserId };
    gate = entryQuote(location, actor, declared);
    if (gate.error) return gate;
    // A city's duty is on this month's price of each load; a price the month
    // has not rolled is rolled now, and kept with the entry.
    const unpriced = [...new Set((gate.duty?.lines ?? []).filter((l) => l.kind !== "item" && l.valueCp === null).map((l) => l.category))];
    if (unpriced.length) {
      const merchPrices = clone(goods.merchPrices);
      const known = merchPrices.length;
      for (const category of unpriced) await ensureMerchPrice(goods, merchPrices, category, location.system.marketClass, monthStart);
      if (merchPrices.length > known) {
        gate = entryQuote(location, actor, { ...declared, prices: merchPrices });
        if (gate.error) return gate;
        rolledPrices = merchPrices;
      }
    }
    capacitySt = gate.capacitySt;
    privilege = gate.privilege;
    const [typedToll, typedTariff] = [byHand(tollGp, requestUserId), byHand(tariffGp, requestUserId)];
    tollPaid = typedToll === null ? await settleToll(gate) : { tollCp: Math.round(typedToll * 100), roll: null };
    tollCp = tollPaid.tollCp;
    tariff = typedTariff === null ? await settleTariff(gate) : { totalCp: Math.round(typedTariff * 100), rolls: [] };
    typedCharges = [typedToll === null ? "" : "toll", typedTariff === null ? "" : "tariff"].filter(Boolean).join(" and ");
    // One payment for all of it, so a purse that falls short pays none.
    const dueCp = tollCp + tariff.totalCp + extraCpOf(gate);
    if (dueCp > 0) {
      const throws = cityThrows(gate, { tollRoll: tollPaid.roll, tariff });
      const reason = gate.toll
        ? `${game.i18n.localize(`${LANG}.ventures.gateToll.reason`)}${throws ? ` (${throws})` : ""}`
        : game.i18n.localize(`${LANG}.ventures.${tariff.totalCp > 0 ? "tollTariffReason" : "tollReason"}`);
      const paid = await adapter.spendGold(actor, toGp(dueCp), reason, { to: location, at: location, within: location, judge: judgeDeclares(requestUserId) });
      if (!paid) return err("insufficientGold");
    }
  } else {
    if (kind !== "rumors" && !ventureOf(location, key.partyId, monthStart, key.entrantUuid)?.entered) return err("notEntered");
    if (kind === "solicit" && !merchandiseFor(category)) return err("noCategory");
    const barred = kind === "solicit" ? powerRefusal(actor, merchandiseFor(category), requestUserId) : null;
    if (barred) return barred;
    if (bribe > 0) {
      const paid = await adapter.spendGold(actor, bribe, game.i18n.localize(`${LANG}.ventures.bribeReason`), { to: location, at: location, within: location, judge: judgeDeclares(requestUserId) });
      if (!paid) return err("insufficientGold");
    }
  }

  const natural = Number.isInteger(roll?.natural) ? roll.natural : null;
  const total = Number.isInteger(roll?.total) ? roll.total : null;
  const tariffCp = tariff?.totalCp ?? 0;
  const stayCp = stayCpPerDayOf(gate);
  const city = Boolean(gate?.toll);
  const thrown = (tariff?.rolls ?? []).map((r) => (city ? `${r.formula} → ${r.total}%` : `${r.tier} ${r.formula} → ${r.total}%`)).join(", ");
  const detail = [
    entrants > 0 ? `separately, one of ${entrants}` : "",
    brought.names.length ? `with ${brought.names.join(", ")}` : "",
    privilege ? `ruler's privilege (${privilege.name})` : "",
    tollCp > 0 ? `toll ${toGp(tollCp)}gp${tollPaid?.roll ? ` (${tollPaid.roll.formula} → ${tollPaid.roll.total}gp)` : ""}` : "",
    tariffCp > 0 ? `${city ? "duty" : "tariff"} ${toGp(tariffCp)}gp${thrown ? ` (${thrown})` : ""}` : "",
    typedCharges ? `${typedCharges} set by hand` : "",
    gate?.sneaked ? "sneaked in" : "",
    stayCp > 0 ? `stay ${toGp(stayCp)}gp a day${gate.stay.at === "anchor" ? " outside" : ""}` : "",
    ...(gate?.extra ?? []).map((c) => `${c.label} ${toGp(c.cp)}gp`),
    bribe > 0 ? `bribe ${bribe}gp` : "",
    total !== null ? `rolled ${natural} → ${total}` : "",
  ]
    .filter(Boolean)
    .join("; ");
  const action = {
    id: resolutionId || foundry.utils.randomID(),
    kind,
    partyId: party.id,
    actorUuid: actor.uuid,
    category,
    tripId,
    cargoSt: kind === "enter" ? capacitySt : 0,
    vehicleUuids: brought.uuids,
    postedTime: t,
    resolveTime: nextDayEnd(actions, { actorUuid: actor.uuid, now: t, day: secondsPerDay() }),
    status: "pending",
    detail,
    natural,
    total,
    bribeGp: bribe,
    ...(mayEditThrows(requesterOf(requestUserId)) ? { useClass, useImpact } : {}),
    networkMode: kind === "enter" && NETWORK_MODES.includes(networkMode) ? networkMode : "auto",
    tollCp: kind === "enter" ? tollCp : null,
    tariffCp,
    gateToll: kind === "enter" ? (gate?.gateToll ?? null) : null,
    privilegeUuid: privilege?.uuid ?? "",
    sneaked: Boolean(gate?.sneaked),
    entrantUuid: kind === "enter" ? (entrants > 0 ? actor.uuid : "") : key.entrantUuid,
    entrants,
    stayAt: gate?.stay?.at ?? "berth",
    stayCpPerDay: stayCp,
  };
  const log = clone(location.system.market.marketLog);
  const paidGp = toGp(gate ? tollCp + tariffCp + extraCpOf(gate) : 0) + bribe;
  // An entry's payment is itemized (toll, tariff, any charge a Judge's hook
  // added) beside what was smuggled, so the ledger keeps them apart.
  const paidNote = gate ? gateNote(gate, { tollCp, tariffCp, tollRoll: tollPaid?.roll ?? null, tariff }) : paidGp > 0 ? ` (${paidGp}gp paid)` : "";
  log.push({
    time: t,
    type: "ventureAction",
    note: `${actor.name}: ${kind}${entrants > 0 ? " separately" : ""}${category ? ` (${category})` : ""} posted${paidNote}`,
    ref: action.id,
    actorUuid: actor.uuid,
    gp: -paidGp,
  });
  await location.update({
    "system.market.goods.actions": [...actions, action],
    "system.market.marketLog": log,
    ...(rolledPrices ? { "system.market.goods.merchPrices": rolledPrices } : {}),
  });
  if (gate) {
    await rememberStabling(brought.docs, stabled);
    await postSmuggling(location, actor, gate);
  }
  return { ok: true, resolveTime: action.resolveTime };
}

/**
 * Withdraw a queued day before it resolves. What it cost stays spent: the
 * toll went to the gate, the bribe to the merchants, and neither comes back.
 * The row is kept as withdrawn, so the ledger still says the day was bought.
 */
export function cancelVentureAction(location, request = {}) {
  return serializeMarketWrite(location, () => writeVentureCancel(location, request));
}

/**
 * `cancelVentureAction` run inside the market's write chain.
 * @param {Actor.Implementation} location
 * @param {{actionId?: string, requestUserId?: string | null}} [request]
 */
async function writeVentureCancel(location, { actionId, requestUserId = null } = {}) {
  const goods = location.system.market?.goods;
  if (!goods) return err("noMarket");
  const actions = clone(goods.actions);
  const action = actions.find((a) => a.id === actionId);
  const user = requesterOf(requestUserId);
  const ownsActor = (uuid) => Boolean(actorOfUuid(uuid)?.testUserPermission?.(user, "OWNER"));
  const verdict = cancelVerdict(action, { isGM: Boolean(user?.isGM), ownsActor });
  if (verdict !== "ok") return err(verdict);
  action.status = "cancelled";
  closeDayGap(actions, action, { now: now(), day: secondsPerDay() });
  const actor = actorOfUuid(action.actorUuid);
  const log = clone(location.system.market.marketLog);
  log.push({
    time: now(),
    type: "ventureCancelled",
    note: `${actor?.name ?? action.actorUuid}: ${action.kind}${action.category ? ` (${action.category})` : ""} withdrawn, nothing refunded`,
    ref: action.id,
    actorUuid: action.actorUuid,
    gp: 0,
  });
  await location.update({
    "system.market.goods.actions": actions,
    "system.market.marketLog": log,
  });
  return { ok: true };
}

/**
 * Leave the market this month, in the venture the acting trader acts in: the
 * party's, or their own where they entered separately (`ventureKey`). What
 * the entry cost stays spent and the venture's waiting days are withdrawn
 * with it (`rules/arbitrage.mjs` `leaveMarket`); the Enter button then offers
 * a fresh declaration at a fresh toll. The Judge may leave for any party;
 * anyone else only through a trader they own.
 *
 * The visit's stay ends with it: its days (`stayOwed`) at the daily fee the
 * gate recorded, paid by the character leaving. A purse that falls short
 * refuses the leave (`stayShort`), and the party stays in the market.
 */
export function leaveVentureMarket(location, request = {}) {
  return serializeMarketWrite(location, () => writeVentureLeave(location, request));
}

/**
 * Take what a visit's stay has come to from the character leaving, and settle
 * it on the row. A visit the gate recorded no fee for (waived, or stored with
 * no stay charge) settles nothing, and one owed is not paid from away.
 * @param {Actor} location
 * @param {Actor} actor
 * @param {{stayCpPerDay?: number, enteredTime: number, stayFromTime?: number | null, staySettled?: boolean} | null | undefined} row changed in place
 * @param {{t: number, requestUserId: string | null, stayGp?: number | null}} ask `stayGp` a sum typed over the one owed
 */
async function payStay(location, actor, row, { t, requestUserId, stayGp = null }) {
  const typed = byHand(stayGp, requestUserId);
  if (!row || row.staySettled || ((row.stayCpPerDay ?? 0) <= 0 && typed === null)) return { stay: null };
  const away = awayFromMarket(actor, location, requestUserId);
  if (away) return { stay: null, refusal: away };
  const stay = stayOwed({ cpPerDay: row.stayCpPerDay, arrivalDay: dayOfWorldTime(stayStart(row)), departureDay: dayOfWorldTime(t) });
  if (typed !== null) stay.cp = Math.round(typed * 100);
  const paid = await adapter.spendGold(actor, toGp(stay.cp), game.i18n.localize(`${LANG}.ventures.stayReason`), { to: location, at: location, within: location, judge: judgeDeclares(requestUserId) });
  if (!paid) return { stay: null, refusal: err("stayShort", { gp: toGp(stay.cp), days: stay.days }) };
  Object.assign(row, { stayDays: stay.days, stayPaidCp: stay.cp, staySettled: true });
  return { stay };
}

/** `leaveVentureMarket` run inside the market's write chain. */
async function writeVentureLeave(location, { actorUuid, stayGp = null, requestUserId = null } = {}) {
  const goods = location?.system?.market?.goods;
  if (!goods) return err("noMarket");
  const actor = await actorAt(actorUuid);
  if (!actor) return err("noBuyer");
  if (!senderOwns(requestUserId, actor)) return err("notYours");
  const t = now();
  const monthStart = marketMonthStart(t);
  const state = { ventures: clone(goods.ventures), actions: clone(goods.actions), solicitations: clone(goods.solicitations) };
  const key = keyFor(location, actor, monthStart);
  const loading = judgeDeclares(requestUserId) ? null : stillLoading(state.ventures, key, monthStart, t);
  if (loading) return loading;
  const result = leaveMarket(state, { ...key, monthStart });
  if (result.error) return err(result.error);
  const row = visitOf(state.ventures, key, monthStart);
  const { stay, refusal } = await payStay(location, actor, row, { t, requestUserId, stayGp });
  if (refusal) return refusal;
  const log = clone(location.system.market.marketLog);
  log.push({
    time: t,
    type: "ventureLeft",
    note: `${actor.name}: left the market${stay ? `, stay of ${stay.days} day${stay.days === 1 ? "" : "s"} ${toGp(stay.cp)}gp paid` : ""}, nothing refunded${result.cancelledIds.length ? ` (withdrawn: ${result.cancelledIds.join(", ")})` : ""}`,
    actorUuid: actor.uuid,
    gp: stay ? -toGp(stay.cp) : 0,
  });
  await location.update({
    "system.market.goods.ventures": state.ventures,
    "system.market.goods.actions": state.actions,
    "system.market.goods.solicitations": state.solicitations,
    "system.market.marketLog": log,
  });
  return { ok: true, cancelled: result.cancelledIds.length, stay: stay ? { days: stay.days, gp: toGp(stay.cp) } : null };
}

/**
 * The refusal when a good needs a power the trader lacks, or null. A player's
 * trader is blocked; a Judge's own act goes through with a warning that says
 * what would have been refused.
 */
function powerRefusal(actor, merch, requestUserId) {
  if (mayTrade(actor, merch)) return null;
  const detail = { good: merch.label, name: actor.name };
  if (!judgeDeclares(requestUserId)) return err("needsPower", detail);
  notifyGuidance("warn", game.i18n.format(`${LANG}.ventures.powerWarning`, detail));
  return null;
}

/** The truth: the market's true demand modifier for a category (0 unset). */
const trueDm = (goods, category) => demandFor(goods, category);

/** Roll and record the month's market price for a category, if not yet. */
async function ensureMerchPrice(goods, merchPrices, category, marketClass, monthStart) {
  let row = merchPrices.find((p) => p.category === category && Number(p.monthStartTime) === monthStart);
  if (row) return row;
  if (marketClass == null) return null;
  const merch = merchandiseFor(category);
  const shifts = priceShifts();
  if (!merch || !shifts) return null;
  const basePriceCp = Math.round((Number(merch.pricePerStoneGp) || 0) * 100);
  const stepCp = Math.max(1, Math.round((Number(merch.priceStepGp) || 0) * 100));
  const roll = (await new Roll(shifts.stepDie).evaluate()).total;
  const grain = category === "grainVegetables";
  const season = grain ? worldSeason()?.key ?? null : null;
  const { priceCp, steps } = merchMarketPriceCp({
    basePriceCp,
    stepCp,
    rolled: roll,
    dm: trueDm(goods, category),
    marketClass,
    grain,
    season,
    ...shifts,
  });
  row = { category, monthStartTime: monthStart, priceCp, detail: `${shifts.stepDie} - ${shifts.stepLess}: ${roll - shifts.stepLess} → ${steps >= 0 ? "+" : ""}${steps} steps${season ? `, ${season}` : ""}` };
  merchPrices.push(row);
  return row;
}

/**
 * What the passing of time does to a market's rents, loans, investments, guildhouses and prices, run in the due-work sweep.
 * @returns {Promise<number>} how much was settled
 */
export const settleStanding = marketSets.trade.command(async (location, t) => {
  const ended = await endShifts(location, t);
  await ensureMarketClass(location);
  const holdings = ended + (await settleRents(location, t)) + (await settleLoans(location, t)) + (await settleInvestments(location, t)) + (await settleGuildhouses(location, t));
  return holdings + (await settlePrices(location, t, ensureMerchPrice));
}, { refuse: refuseQuiet });

/** The calendar day a market month that began at `monthStart` ends on; null where the calendar has no month. */
function lastDayOfMonth(monthStart) {
  const next = nextMonthStart(monthStart);
  return next == null ? null : dayOfWorldTime(next - 1);
}

/**
 * Settle the stays that a month's end closed: each visit from an earlier
 * month still standing, with a daily fee and not yet settled, is charged its
 * days through the last day of its month (`stayOwed`) from the purse of the
 * character who entered. Each row is settled once: a payer away from the
 * market, short of coin or gone is not charged, and the Judge and the
 * payer's owners are told what is owed and why, to collect or waive by
 * hand. Returns how many rows it settled.
 */
async function settleEndedStays(location, ventures, log, t, monthStart) {
  let settled = 0;
  const esc = foundry.utils.escapeHTML;
  for (const row of ventures) {
    if (!row.entered || row.staySettled || !(Number(row.stayCpPerDay) > 0) || !(Number(row.monthStartTime) < monthStart)) continue;
    const departureDay = lastDayOfMonth(Number(row.monthStartTime));
    if (departureDay == null) continue;
    const owed = stayOwed({ cpPerDay: row.stayCpPerDay, arrivalDay: dayOfWorldTime(stayStart({ enteredTime: row.enteredTime, stayFromTime: row.stayFromTime })), departureDay });
    const payer = await actorAt(row.payerUuid);
    let why = "";
    if (!payer) why = "gone";
    else if (!coinReach(payer, location).can) why = "away";
    else if (!(await adapter.spendGold(payer, toGp(owed.cp), game.i18n.localize(`${LANG}.ventures.stayReason`), { to: location, at: location, within: location }))) why = "short";
    const paidCp = why ? 0 : owed.cp;
    Object.assign(row, { stayDays: owed.days, stayPaidCp: paidCp, staySettled: true });
    settled++;
    const name = payer?.name ?? row.payerUuid;
    log.push({
      time: t,
      type: "ventureStay",
      note: `${name}: stay of ${owed.days} day${owed.days === 1 ? "" : "s"} ended with the month, ${toGp(owed.cp)}gp ${why ? `owed, not paid (${why})` : "paid"}`,
      actorUuid: payer?.uuid ?? row.payerUuid ?? "",
      gp: -toGp(paidCp),
    });
    const line = game.i18n.format(`${LANG}.ventures.${why ? `stayUnpaid.${why}` : "stayPaid"}`, { name: esc(name), location: esc(location.name), days: owed.days, gp: toGp(owed.cp) });
    await postCard(location, payer ?? location, `<strong>${line}</strong>`);
  }
  return settled;
}

/**
 * Resolve due venture actions (called from the due-work sweep), and settle
 * the stays a month's end closed (`settleEndedStays`) and carry the visits
 * still standing into the new month (`continueVisits`) on the primary GM's
 * seat, which alone takes coin unasked. Returns the updated arrays to write,
 * or null when nothing was due or settled.
 */
export async function processVentureActions(location, log, t) {
  const goods = location.system.market?.goods;
  if (!goods) return null;
  const actions = clone(goods.actions);
  const due = actions.filter((a) => a.status === "pending" && Number(a.resolveTime) <= t);
  const monthStart = marketMonthStart(t);
  const ventures = clone(goods.ventures);
  const settled = isPrimaryGM() ? (await settleEndedStays(location, ventures, log, t, monthStart)) + (await continueVisits(/** @type {never} */ (location), { ventures, log, t, monthStart })) : 0;
  // A day that is due resolves from the town's class and the trade set's tables, and enters the set; a pass with
  // none due, or that only settled stays and carried visits on, reads none. A day whose tables did not load stays pending for the next
  // pass, where it would be spent and logged as unresolved from a blank.
  if (due.length) {
    await ensureMarketClass(location);
    const resolved = await resolveDueDays(location, log, t, { goods, actions, due, ventures, monthStart });
    if (resolved) return resolved;
  }
  if (!settled) return null;
  return { actions, ventures, merchPrices: clone(goods.merchPrices), solicitations: clone(goods.solicitations) };
}

/**
 * The resolution of the venture days that are due, an entry of the trade set
 * that answers the four lists to write, or null where its tables did not load
 * and nothing was resolved. `state` is `processVentureActions`' reading of the
 * market: its goods, the cloned `actions` and `ventures`, the `due` days and the
 * month.
 */
const resolveDueDays = marketSets.trade.command(async (location, log, t, { goods, actions, due, ventures, monthStart }) => {
  const merchPrices = clone(goods.merchPrices);
  const solicitations = clone(goods.solicitations);
  const trips = tripsOf(location);

  for (const action of due) {
    action.status = "done";
    const actor = await actorAt(action.actorUuid);
    if (!actor) continue;

    if (action.kind === "enter") {
      const ch = characteristicsFor(location.system.marketClass);
      if (!ch) {
        logUnresolved(actor, action, log, t);
        continue;
      }
      const limits = impactLimits();
      if (!limits) {
        logUnresolved(actor, action, log, t);
        continue;
      }
      // A character entering separately is the venture's entrant; an entry
      // that stores no entrant entered as the party.
      const key = { partyId: action.partyId, entrantUuid: action.entrantUuid ?? "" };
      const entrants = key.entrantUuid ? Math.max(0, Math.floor(Number(action.entrants) || 0)) : 0;
      const { impact, effectiveClass, rawImpact, cap } = marketImpact({
        ...limits,
        cargoSt: action.cargoSt + countedSpace(location, key, t),
        baselineCargoSt: parseStones(ch.baselineCargo),
        marketClass: Number(location.system.marketClass),
        urbanFamilies: Number(location.system.market.urbanFamilies) || 0,
        baselineOfClass: (cls) => parseStones(characteristicsFor(cls)?.baselineCargo),
        entrants,
      });
      const existing = visitOf(ventures, key, monthStart);
      const row = existing ?? {
        partyId: action.partyId,
        entrantUuid: key.entrantUuid,
        entrants: 0,
        monthStartTime: monthStart,
        cargoSt: 0,
        vehicleUuids: [],
        impact: 0,
        effectiveClass: 0,
        tollCp: 0,
        tariffCp: 0,
        gateToll: null,
        privilegeUuid: "",
        entered: false,
        enteredTime: 0,
        rawImpact: 0,
        impactCap: 0,
        networkMode: "auto",
        stayAt: "berth",
        stayCpPerDay: 0,
        payerUuid: "",
        stayDays: 0,
        stayPaidCp: 0,
        staySettled: false,
        stayFromTime: null,
        loadedDay: null,
        handled: [],
      };
      if (!existing) ventures.push(row);
      row.entrants = entrants;
      row.cargoSt = action.cargoSt;
      row.vehicleUuids = [...(action.vehicleUuids ?? [])];
      row.impact = impact;
      row.effectiveClass = effectiveClass;
      // The gate was paid when the action was posted; the row records what it
      // took. An entry that carries no toll is figured
      // from its capacity.
      row.tollCp = Number.isInteger(action.tollCp) ? action.tollCp : roundHalfEven(parseTollCpPerSt(ch.toll) * Math.max(0, Number(action.cargoSt) || 0));
      row.tariffCp = Math.max(0, Number(action.tariffCp) || 0);
      row.gateToll = GATE_TOLLS.includes(action.gateToll) ? action.gateToll : null;
      row.privilegeUuid = action.privilegeUuid ?? "";
      row.entered = true;
      row.enteredTime = storedTime(action.postedTime, t);
      row.rawImpact = rawImpact;
      row.impactCap = cap;
      row.networkMode = NETWORK_MODES.includes(action.networkMode) ? action.networkMode : "auto";
      // A new visit's stay starts unsettled, the row reused by a party that
      // left and came back this month included; the character who entered pays it.
      row.stayAt = action.stayAt === "anchor" ? "anchor" : "berth";
      row.stayCpPerDay = Math.max(0, Math.round(Number(action.stayCpPerDay) || 0));
      row.payerUuid = action.actorUuid;
      row.stayDays = 0;
      row.stayPaidCp = 0;
      row.staySettled = false;
      row.stayFromTime = null;
      row.loadedDay = null;
      log.push({ time: t, type: "ventureEntered", note: `${actor.name}: entered the market${entrants ? ` separately, one of ${entrants}` : ""}, impact ${impact}`, actorUuid: actor.uuid, gp: 0 });
      const paid = action.sneaked
        ? game.i18n.localize(`${LANG}.ventures.paidSneaked`)
        : row.privilegeUuid
          ? game.i18n.localize(`${LANG}.ventures.paidPrivilege`)
          : game.i18n.format(`${LANG}.ventures.${(row.gateToll ?? gateTollOf(location)) === "city" ? "paidLineCity" : "paidLine"}`, { toll: toGp(row.tollCp), tariff: toGp(row.tariffCp) });
      const entered = game.i18n.format(`${LANG}.ventures.${entrants ? "enteredSeparatelyLine" : "enteredLine"}`, { name: actor.name, location: location.name, impact, n: entrants });
      const stay = row.stayCpPerDay > 0 ? `<br>${game.i18n.format(`${LANG}.ventures.stayLine`, { gp: toGp(row.stayCpPerDay), where: game.i18n.localize(`${LANG}.ventures.stayAt.${row.stayAt}`) })}` : "";
      await postCard(location, actor, `<strong>${entered}</strong><br>${paid}${stay}`);
    }

    if (action.kind === "assess") {
      // A report is written on the trade house, which only the GM's seat can
      // write; a player's client leaves the day for the GM's sweep.
      if (!game.user.isGM) {
        action.status = "pending";
        continue;
      }
      const bands = assessmentBands();
      const reveals = assessmentReveals();
      if (!bands || !reveals) {
        logUnresolved(actor, action, log, t);
        continue;
      }
      // The Judge's roll was made on the influence page when the day was
      // posted (tone, bribe and effects priced there); a bare posting is
      // rolled here with Charisma alone.
      const total = Number.isInteger(action.total) ? action.total : (await new Roll("2d6").evaluate()).total + adapter.getChaMod(actor);
      const outcome = assessmentOutcome(total, bands);
      // The goods this assessor may trade: a good that needs a power is not in the picture of one without it.
      const catalog = goodsFor(actor);
      const beliefs = [];
      const believe = (category, dm, label) => beliefs.push({ category, dm, own: ownDemandFor(/** @type {object} */ (goods), String(category)), label });
      // A partial picture is goods of the trader's choosing, and a false one
      // must look the same: both leave picks on the report, and the trader's
      // choice writes each good awaiting the Judge (`chooseGoods`).
      let picks = 0;
      if (outcome === "success") {
        for (const m of catalog) believe(m.key, trueDm(goods, m.key), m.label);
      } else if (outcome === "partial" || outcome === "false") {
        picks = Math.min(catalog.length, (await new Roll(reveals.goodsDie).evaluate()).total);
      } else if (outcome === "expertise") {
        // Expertise reveals only categories the assessor works in: an
        // Art/Craft/Profession ability at the printed ranks whose name contains the
        // category's label (or vice versa).
        for (const m of catalog) {
          const label = String(m.label).toLowerCase();
          const expert = actor.items.some((i) => {
            if (i.type !== ITEM_TYPE.ability) return false;
            const n = String(i.name).toLowerCase();
            // The merged proficiency is printed "Art/Craft (weaving)", so the
            // slash form is tried FIRST — alternation is leftmost-first, and
            // matching the bare "art" left "/craft (weaving" behind, which no
            // merchandise label contains.
            const related = n.includes(label) || label.includes(n.replace(/^(art\/craft|art|craft|profession)\s*\(?/, "").replace(/\)$/, ""));
            return related && rankOf(actor, i) >= reveals.expertRanks;
          });
          if (expert) believe(m.key, trueDm(goods, m.key), m.label);
        }
      }
      // ONE report per assessment that learned anything or left goods to
      // choose; the false outcome is stored as it fell, and every surface
      // shows a non-GM a partial.
      let reportLink = "";
      if (beliefs.length || picks) {
        const written = await writeReport({
          ownerUuid: actor.uuid,
          marketUuid: location.uuid,
          marketName: location.name,
          assessorUuid: actor.uuid,
          partyId: action.partyId,
          time: t,
          outcome,
          beliefs,
          picks,
        }).catch((error) => ({ error: String(error?.message ?? error) }));
        if (written.error) {
          // The day is kept, not spent: the sweep tries it again.
          console.error(`${MODULE_ID} | the assessment report could not be written (${written.error}) for ${actor.name} at ${location.name}`);
          action.status = "pending";
          continue;
        }
        reportLink = `@UUID[${written.item.uuid}]{${foundry.utils.escapeHTML(written.item.name)}}`;
      }
      // The ledger names the outcome as the trader is told it: a false picture reads as partial.
      log.push({
        time: t,
        type: "ventureAssessed",
        note: `${actor.name}: assessment ${outcome === "false" ? "partial" : outcome} (${picks ? `${picks} to choose` : `${beliefs.length} DMs`})`,
        actorUuid: actor.uuid,
        gp: 0,
      });
      await postCard(
        location,
        actor,
        `<strong>${game.i18n.format(`${LANG}.ventures.assessedLine`, { name: actor.name })}</strong><br>${
        // The FALSE outcome reads as a partial assessment to the party —
        // only the Judge's copy names it (2d6 detail stays GM-side).
          picks
            ? game.i18n.format(`${LANG}.ventures.assessed.choose`, { n: picks, report: reportLink })
            : game.i18n.format(`${LANG}.ventures.assessed.${outcome === "false" ? "partial" : outcome}`, { n: beliefs.length })}`,
      );
    }

    if (action.kind === "rumors") {
      const row = await resolveRumorDay(location, actor, t);
      if (row) log.push(row);
      else logUnresolved(actor, action, log, t);
    }

    if (TRIP_DAYS.has(action.kind)) {
      const venture = ventures.find((v) => inVenture(v, { partyId: action.partyId, entrantUuid: action.entrantUuid ?? "" }) && Number(v.monthStartTime) === monthStart);
      const known = marketKnownTo(location, actor, { at: storedTime(action.postedTime, t) });
      const row = await resolveTripDay(location, actor, { kind: action.kind, trips, tripId: action.tripId, venture, known, t, use: usedBy(action) });
      if (row) log.push(row);
      else logUnresolved(actor, action, log, t);
    }

    if (action.kind === "solicit") {
      const key = { partyId: action.partyId, entrantUuid: action.entrantUuid ?? "" };
      const venture = visitOf(ventures, key, monthStart);
      const merch = merchandiseFor(action.category);
      if (!merch) {
        logUnresolved(actor, action, log, t);
        continue;
      }
      if (!priceShifts()) {
        logUnresolved(actor, action, log, t);
        continue;
      }
      // The action is spent as it resolves: a day begun in an earlier market
      // month counts for that month, whether or not the visit went on, and
      // leaves its failed row, as does one that finds no entered venture.
      if (!venture?.entered || marketMonthStart(Number(action.resolveTime) - secondsPerDay()) !== monthStart) {
        logUnresolved(actor, action, log, t);
        continue;
      }
      // Every figure below reads by the market's class.
      const trueClass = location.system.marketClass;
      if (trueClass == null) {
        logUnresolved(actor, action, log, t);
        continue;
      }
      const price = await ensureMerchPrice(goods, merchPrices, action.category, trueClass, monthStart);
      if (!price) {
        logUnresolved(actor, action, log, t);
        continue;
      }
      const opened = solicitDay(location, actor, { good: merch, venture, known: marketKnownTo(location, actor, { at: storedTime(action.postedTime, t) }), use: usedBy(action) });
      const srow
        = solicitations.find((s) => inVenture(s, key) && s.category === action.category && Number(s.monthStartTime) === monthStart)
          ?? (() => {
            const fresh = { partyId: action.partyId, entrantUuid: key.entrantUuid, category: action.category, monthStartTime: monthStart, stones: 0, scarce: false };
            solicitations.push(fresh);
            return fresh;
          })();
      srow.stones += opened.gained;
      srow.scarce = opened.scarce;
      log.push({
        time: t,
        type: "ventureSolicited",
        note: `${actor.name}: solicited ${action.category} (+${opened.gained} st @ ${toGp(price.priceCp)}gp/st${opened.used === "base" ? "" : `; network: ${opened.used}`})`,
        actorUuid: actor.uuid,
        gp: 0,
      });
      await postCard(
        location,
        actor,
        `<strong>${game.i18n.format(`${LANG}.ventures.solicitedLine`, { name: actor.name, label: merch.label })}</strong><br>${
          game.i18n.format(`${LANG}.ventures.solicitedDetail`, { stones: Math.floor(srow.stones), price: toGp(price.priceCp) })
        }${opened.lines}`,
      );
    }
  }

  return { actions, ventures, merchPrices, solicitations, trips };
}, { refuse: refuseQuiet });

/**
 * Trade merchandise against a solicitation: buy loads in, or sell loads out,
 * at the month's market price, or the one the trader haggled it to. The loads go into, or come out of, the
 * trader's own packs or one of the vehicles the party entered with
 * (`holdUuid`): a buyer loads into their own transport (RR §VIII.6). A
 * vehicle's hold refuses a purchase it has no room for, at the same line its
 * sheet's bar turns red.
 */
export const tradeMerchandise = marketSets.trade.command((location, payload) => {
  return serializeMarketWrite(location, () => writeMerchandiseTrade(location, payload));
}, { refuse: refuseAnswer });

/** The class and impact a queued day was posted with by hand; null for each the sweep works out. */
const usedBy = (action) => ({ cls: action.useClass ?? null, imp: action.useImpact ?? null });

/** `tradeMerchandise` run inside the market's write chain. */
async function writeMerchandiseTrade(location, payload) {
  await ensureMarketClass(location);
  const { actorUuid, category, stones: rawStones, direction, holdUuid = "", unitGp = null, requestUserId = null, resolutionId = "" } = payload;
  const stones = Math.max(1, Math.floor(Number(rawStones) || 1));
  const actor = await actorAt(actorUuid);
  if (!actor) return err("noBuyer");
  const goods = location?.system?.market?.goods;
  if (!goods) return err("noMarket");
  if (!senderOwns(requestUserId, actor)) return err("notYours");
  const away = awayFromMarket(actor, location, requestUserId);
  if (away) return away;
  const log = clone(location.system.market.marketLog);
  if (alreadyWritten(location, resolutionId)) return err("duplicate");

  const t = now();
  const judge = judgeDeclares(requestUserId);
  const monthStart = marketMonthStart(t);
  const key = keyFor(location, actor, monthStart);
  const venture = ventureOf(location, key.partyId, monthStart, key.entrantUuid);
  if (!venture?.entered) return err("notEntered");

  const solicitations = clone(goods.solicitations);
  const srow = solicitations.find((s) => inVenture(s, key) && s.category === category && Number(s.monthStartTime) === monthStart);
  if (!srow || Math.floor(srow.stones) < stones) return err("notSolicited", { remaining: Math.floor(srow?.stones ?? 0) });

  let hold = actor;
  const stored = holdUuid === location.uuid;
  if (stored) hold = location;
  else if (holdUuid && holdUuid !== actor.uuid) {
    hold = ventureVehicles(venture).find((v) => v.uuid === holdUuid) ?? null;
    if (!hold) return err("notInVenture");
    if (!senderOwns(requestUserId, hold)) return err("notYourHold", { hold: hold.name });
  }
  const inVehicle = hold !== actor && !stored;
  const stacks = loadStacks(hold, category, actor.uuid);
  const draw = direction === "buy" ? null : planLoadDraw(stacks.map((i) => ({ id: i.id, qty: stackCountOf(i) })), stones);
  if (draw?.short) return err("noLoads", { remaining: draw.held });
  if (direction === "buy" && inVehicle) {
    // Room nobody could weigh (`holdOf`, an unweighed body aboard) refuses nothing.
    const room = holdOf(hold).free;
    const free = Math.floor(room);
    if (room != null && free < stones) return err("noRoom", { remaining: Math.max(0, free), hold: hold.name });
  }

  const { feeCp, refusal } = warehouseWork(location, { actorUuid, stones, direction, stored });
  if (refusal) return refusal;

  const merchPrices = clone(goods.merchPrices);
  const price = merchPrices.find((p) => p.category === category && p.monthStartTime === monthStart);
  const merch = merchandiseFor(category);
  if (!price || !merch) return err("noCategory");
  const barred = powerRefusal(actor, merch, requestUserId);
  if (barred) return barred;
  const stepCp = Math.max(1, Math.round((Number(merch.priceStepGp) || 0) * 100));

  // What the trader's haggling left standing this month (engine/haggling.mjs).
  const haggled = haggleOf(goods.haggles, { actorUuid: String(actor.uuid), category: String(category), monthStart });
  if (haggled?.state === "outraged" && !judge) return err("negotiationOutrage");
  const notNow = srow.scarce && !judge ? scarceRefusal(location, merch, direction) : "";
  if (notNow) return err(notNow, { good: merch.label });
  const favoured = tradeFavour(location, actor, merch);
  const typed = unitGp !== null && Number.isFinite(unitGp) && mayEditThrows(requesterOf(requestUserId));
  const unitCp = typed ? Math.max(0, Math.round(unitGp * 100)) : tradedCp({ priceCp: price.priceCp, stepCp, row: haggled, direction, favour: favoured.favour });
  const negotiationLine = haggled?.state === "agreed" ? game.i18n.localize(`${LANG}.ventures.haggle.state.agreed`) : null;

  // A warehouse's workers are paid out of the same coin as the goods.
  const totalGp = toGp(direction === "buy" ? unitCp * stones + feeCp : Math.max(0, unitCp * stones - feeCp));
  const label = merch.label;

  const costGp = direction === "buy" ? null : toGp(Math.round(meanCostCp(stacks, merch) * stones));
  const boughtCp = costAfter(stacks, merch, { stones, unitCp });
  if (direction === "buy") {
    const paid = await adapter.spendGold(actor, totalGp, game.i18n.format(`${LANG}.ventures.buyReason`, { stones, label }), { to: location, at: location, within: location, judge });
    if (!paid) return err("insufficientGold");
    // Merchandise loads: one stack per category, one unit per stone — joining
    // a stack nobody else's stamp is on.
    const load = {
      name: label,
      type: ITEM_TYPE.item,
      img: "icons/containers/bags/sack-simple-leather-brown.webp",
      system: {
        quantity: stones,
        cost: Number(merch.pricePerStoneGp) || 0,
        weight6: 6, // one stone per unit
        description: game.i18n.format(`${LANG}.ventures.loadDescription`, { label, location: location.name }),
      },
      flags: { [MODULE_ID]: { [ITEM_FLAG]: { merchandise: true, category } } },
    };
    const boughtInto = async () => {
      const held = loadStacks(hold, category, actor.uuid);
      const carried = held.find((i) => !storageFlagOf(i)) ?? held[0] ?? null;
      if (carried) await carried.update({ [quantityOf(carried)?.path ?? "system.quantity"]: (stackCountOf(carried) ?? 0) + stones });
      else await hold.createEmbeddedDocuments("Item", [load]);
    };
    // `stockProvider` takes the goods turn itself.
    await (stored ? stockProvider(location, [load], { ownerUuid: actor.uuid, ownerName: actor.name }) : inGoodsTurn(boughtInto));
    await keepCost(hold, loadStacks(hold, category, actor.uuid), boughtCp);
  } else {
    // The loads leave the hold only once the coin has landed.
    const earned = await adapter.grantGold(actor, totalGp, { from: location, at: location, allowMint: true, within: location, judge });
    if (!earned) return err("payoutRefused");
    await inGoodsTurn(async () => {
      // Drawn from the rows as they stand now; a hold left short since the check gives what it has.
      const held = loadStacks(hold, category, actor.uuid);
      const rows = held.map((i) => ({ id: i.id, qty: stackCountOf(i) }));
      const drawn = planLoadDraw(rows, Math.min(stones, planLoadDraw(rows, 0).held));
      if (drawn.updates.length) await hold.updateEmbeddedDocuments("Item", loadDrawUpdates(held, drawn.updates));
      if (drawn.deletes.length) await hold.deleteEmbeddedDocuments("Item", drawn.deletes);
    });
  }

  srow.stones -= stones;
  const wornLine = await wearPrice(location, price, { direction, stepCp, day: dayOfWorldTime(t) });
  const ventures = clone(goods.ventures);
  const loadingLine = noteHandled(visitOf(ventures, key, monthStart), stones, { t, stored, lot: { kind: direction, actorUuid: actor.uuid, category, label, valueCp: unitCp * stones, holdUuid: hold.uuid } });
  log.push({
    time: t,
    type: "ventureTrade",
    note: `${actor.name}: ${direction === "buy" ? "bought" : "sold"} ${stones} st ${category} @ ${toGp(unitCp)}gp/st = ${totalGp}gp${stored ? ` (warehouse, workers ${toGp(feeCp)}gp)` : ""}${inVehicle ? ` (${direction === "buy" ? "into" : "from"} ${hold.name})` : ""}`,
    ref: resolutionId,
    actorUuid: actor.uuid,
    gp: direction === "buy" ? -totalGp : totalGp,
    costGp,
    category,
    stones: direction === "buy" ? -stones : stones,
  });
  await location.update({
    "system.market.goods.solicitations": solicitations,
    "system.market.goods.merchPrices": merchPrices,
    "system.market.goods.ventures": ventures,
    "system.market.marketLog": log,
  });
  await postCard(
    location,
    actor,
    [
      `<strong>${game.i18n.format(`${LANG}.ventures.tradeLine.${direction}`, { name: actor.name, stones, label, location: location.name })}</strong>`,
      inVehicle ? game.i18n.format(`${LANG}.ventures.holdLine.${direction}`, { hold: hold.name }) : null,
      typed ? null : negotiationLine,
      typed ? null : favoured.line || null,
      game.i18n.format(`${LANG}.goods.${typed ? "priceByHand" : "priceLine"}`, { stones, gp: toGp(unitCp) }),
      stored ? game.i18n.format(`${LANG}.warehouse.labour`, { gp: toGp(feeCp) }) : null,
      loadingLine || null,
      wornLine || null,
      `<strong>${game.i18n.format(direction === "buy" ? `${LANG}.trade.totalLine` : `${LANG}.trade.earnedLine`, { total: totalGp })}</strong>`,
    ]
      .filter(Boolean)
      .join("<br>"),
  );
  return { ok: true, stones, unitGp: toGp(unitCp), totalGp };
}

/* ------------------------- socket relays ------------------------- */

registerHandler("marketsVentureAction", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return postVentureAction(location, payload);
});

registerHandler("marketsVentureTrade", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return tradeMerchandise(location, payload);
});

/**
 * Run a venture write on the market's one writer: the connected GM's client,
 * whoever asks. With no GM connected the seat writes here when it owns the
 * location, the trader and the hold, and otherwise the relay says no GM is
 * there. The handler it relays to runs the same function through the
 * market's chain.
 */
export async function dispatchVenture(handler, fn, location, payload) {
  if (writerElsewhere()) return executeAsGM(handler, { locationUuid: location.uuid, ...payload });
  const target = payload.actorUuid ? await fromUuid(payload.actorUuid).catch(() => null) : null;
  // A trade that loads a vehicle writes to it too, so its hold must be this
  // seat's to write before the trade may run here.
  const hold = payload.holdUuid ? await fromUuid(payload.holdUuid).catch(() => null) : null;
  const owns = (doc) => doc == null || Boolean(doc.isOwner);
  const canLocal = game.user.isGM || (location.isOwner && owns(target) && owns(hold));
  if (canLocal) return fn(location, { ...payload, requestUserId: game.user.isGM ? null : game.user.id });
  return executeAsGM(handler, { locationUuid: location.uuid, ...payload });
}

/** Local-first dispatch for posting a venture action. */
export async function performVentureAction(location, payload) {
  return dispatchVenture("marketsVentureAction", postVentureAction, location, payload);
}

registerHandler("marketsVentureCancel", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return cancelVentureAction(location, payload);
});

/** Local-first dispatch for withdrawing a queued day (the Judge, or the trader's owner through the relay). */
export async function performVentureCancel(location, payload) {
  return dispatchVenture("marketsVentureCancel", cancelVentureAction, location, payload);
}

registerHandler("marketsVentureLeave", async ({ locationUuid, ...payload }) => {
  const location = await actorAt(locationUuid);
  if (!location) return err("noMarket");
  return leaveVentureMarket(location, payload);
});

/** Local-first dispatch for leaving the market as the acting trader's party. */
export async function performVentureLeave(location, payload) {
  return dispatchVenture("marketsVentureLeave", leaveVentureMarket, location, payload);
}

/** Local-first dispatch for a merchandise trade. */
export async function performVentureTrade(location, payload) {
  return dispatchVenture("marketsVentureTrade", tradeMerchandise, location, payload);
}
