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
import { loadData } from "./trade-goods.mjs";
import { MODULE_ID, LANG, ITEM_FLAG, STABLED_FLAG } from "../constants.mjs";
import {
  parseStones,
  parseTollCpPerSt,
  marketImpact,
  assessmentOutcome,
  pendingDuplicate,
  cancelVerdict,
  leaveMarket,
  planLoadDraw,
  NETWORK_MODES,
  ventureKey,
  inVenture,
  entryConflict,
  vehiclesEntered,
  gatherDay,
  tidyStones,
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
import { leftSince } from "./caravan-company.mjs";
import { stockProvider } from "../../lib/storage.mjs";
import { tradeFavour, scarceRefusal, solicitDay, unreadFor } from "./trade-terms.mjs";
import { stayOwed, stayStart, STABLED_AS } from "../rules/stay.mjs";
import { marketKnownTo } from "./known-market.mjs";
import { toGp } from "../rules/pricing.mjs";
import { GATE_TOLLS } from "../rules/gate-toll.mjs";
import { mayEditThrows } from "../../lib/throw-dialog.mjs";
import { requesterOf, senderOwns } from "../../lib/sockets.mjs";
import { defineActs, perform, performHere } from "../../lib/market-acts.mjs";
import { err, outOfReach, unlessPassed } from "./market-writes.mjs";
import { actorAt, actorOfUuid, isPrimaryGM } from "../../lib/util.mjs";
import { postCard } from "./receipt.mjs";
import { postSmuggling } from "./smuggling-card.mjs";
import { roundHalfEven } from "../../lib/hp-logic.mjs";
import { coinReach } from "../../lib/money.mjs";
import { inGoodsTurn } from "../../lib/goods-turn.mjs";
import { dayOfWorldTime, nextMonthStart, secondsPerDay } from "../../lib/world-time.mjs";
import { now } from "../../henchmen/time.mjs";
import { ensureMarketClass } from "../../henchmen/rules/availability.mjs";
import { marketSets } from "../rules.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { partyOf, partyMembers } from "./parties.mjs";
import { marketMonthStart, reachRule, storedTime, traderIn } from "./trade.mjs";
import { dedicatedDay } from "./dedicated-day.mjs";
import { expertiseOf } from "./expertise.mjs";
import { impactLimits, assessmentBands, assessmentReveals, priceShifts, printedError } from "./printed.mjs";
import { demandFor, goodsFor, mayTrade, merchandiseFor } from "./merchandise.mjs";
import { characteristicsFor, entryQuote, gateTollOf, settleToll, settleTariff, extraCpOf, stayCpPerDayOf, stabledAsOf } from "./gate.mjs";
import { writeReport } from "./trade-objects.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { holdOf } from "../../vehicles/hold.mjs";
import { quantityOf, storageFlagOf } from "../../lib/storage-logic.mjs";
import { stackCountOf } from "../../lib/item-model.mjs";
import { placesReady } from "../../lib/place.mjs";
import { costAfter, keepCost, meanCostCp, soldCostCp } from "./load-cost.mjs";
import { ensureMerchPrice, monthPriceOf, priceRollsItself } from "./month-price.mjs";
import { loadDrawUpdates, loadStacks } from "./manifest.mjs";

/**
 * @template {object} Asked
 * @typedef {Omit<import("../../lib/market-acts.mjs").Turn, "location" | "request"> & {location: Actor.Implementation, request: Asked & {resolutionId: string, requestUserId?: string | null}}} TurnFor
 */

/** The days a carrier asks for cargo or passengers on, each for one announced trip. */
const TRIP_DAYS = new Set(["shippers", "travellers"]);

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

/** The refusals of such a day that are rules; any other is a figure or a trip that is not there. */
const IDLE_RULES = new Set(["carrierJeered", "noRumorPower", "rumorsUnknown", "rumorsHeard"]);

/**
 * Why a day beside the arbitrage may not be posted, or null: a trip's asking, or a day of rumors.
 * @param {unknown} location
 * @param {unknown} actor
 * @param {{kind: string, tripId: string}} day
 */
function idleDay(location, actor, day) {
  if (day.kind === "rumors") return rumorDayRefusal(location, /** @type {never} */ (actor));
  return TRIP_DAYS.has(day.kind) ? tripDayRefusal(location, /** @type {never} */ (actor), day) : null;
}

/**
 * Log a day that came to nothing, and tell the trader and the Judge why: `reason` is a key under
 * `ventures.failed`. The action is spent.
 */
async function failDay(location, actor, action, log, reason) {
  log.push({ time: now(), type: "ventureFailed", note: `${actor.name}: ${action.kind} could not resolve`, actorUuid: actor.uuid, gp: 0 });
  const esc = foundry.utils.escapeHTML;
  const say = (key, data = {}) => game.i18n.format(`${LANG}.ventures.failed.${key}`, { name: esc(actor.name), good: esc(merchandiseFor(action.category)?.label ?? action.category), ...data });
  await postCard(location, actor, `<strong>${say("title")}</strong><br>${say(`act.${action.kind}`)}: ${say(reason)}`);
}

/** Stones of one merchandise category a holder carries as loads (one unit per stone, across every stack). */
export function loadsHeld(holder, category, traderUuid = holder?.uuid ?? null) {
  return loadStacks(holder, category, traderUuid).reduce((sum, i) => sum + Math.max(0, stackCountOf(i) ?? 0), 0);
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
 *
 * A gate the purse falls short of keeps what was thrown at it: the month's
 * prices, the toll and the rates.
 * @param {TurnFor<{kind: string, actorUuid: string, category?: string, tripId?: string, networkMode?: string, cargoSt?: number, vehicleUuids?: string[],
 *   roll?: {natural?: number, total?: number} | null, bribeGp?: number, forSale?: object[], smuggled?: object[], sneak?: boolean, mode?: string, tollGp?: number | null, tariffGp?: number | null,
 *   stayAt?: string, animals?: object, stabled?: object, leftOut?: string[], useClass?: number | null, useImpact?: number | null}>} turn `useClass` and `useImpact` are a standing typed over the worked one
 */
async function postDay({ location, request: payload, judge, dice, keep, step, save }) {
  await placesReady(location);
  await ensureMarketClass(location);
  const { kind, actorUuid, category = "", tripId = "", cargoSt = 0, vehicleUuids = [], requestUserId = null, resolutionId, roll = null, bribeGp = 0, networkMode = "auto", forSale = [], smuggled = [], sneak = false, mode = "party", stayAt = "berth", animals = {}, stabled = {}, useClass = null, useImpact = null, tollGp = null, tariffGp = null, leftOut = [] } = payload;
  const actor = await actorAt(actorUuid);
  if (!actor) return err("noBuyer");
  const { goods } = location.system.market;
  const actions = clone(goods.actions);
  const t = now();
  const monthStart = marketMonthStart(t);
  const party = partyOf(actor);
  const key = keyFor(location, actor, monthStart, actions);
  if (pendingDuplicate(actions, { kind, actorUuid: actor.uuid, category, tripId, venture: key })) return err("duplicatePending");
  // Refused now, before the toll is taken, rather than spent as a day that cannot resolve.
  const unread = venturePrerequisite(kind);
  if (unread) return printedError(unread);
  const sought = kind === "solicit" ? merchandiseFor(category) : null;
  const untold = sought ? unreadFor(location, actor, sought) : "";
  if (untold) return printedError(untold);
  const idle = idleDay(location, actor, { kind, tripId });
  const refusal = IDLE_RULES.has(idle?.error) ? unlessPassed(location, idle) : idle;
  if (refusal) return refusal;

  let tollCp = 0;
  let tariff = null;
  let privilege = null;
  let gate = null;
  let tollPaid = null;
  let typedCharges = "";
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
    const again = unlessPassed(location, twice ? err("vehicleEntered", { vehicle: twice.name }) : null);
    if (again) return again;
    // Entering declares what the party brings: the vehicles, plus any other
    // capacity (porters, pack animals) stated as a number, the goods declared
    // for sale and those smuggled, or a party sneaking in. The gate assesses
    // the book's charges on it.
    const declared = { vehicles: brought.docs, otherSt: cargoSt, forSale, smuggled, sneak, separately: entrants > 0, stayAt, animals, stabled, leftOut, requestUserId };
    gate = entryQuote(location, actor, declared);
    if (gate.error) return gate;
    // A city's duty is on this month's price of each load; a price the month
    // has not rolled is rolled now, and kept with the entry; where prices do
    // not roll themselves, a load without one is charged no duty.
    const unpriced = [...new Set((gate.duty?.lines ?? []).filter((l) => l.kind !== "item" && l.valueCp === null).map((l) => l.category))];
    if (unpriced.length) {
      const merchPrices = clone(goods.merchPrices);
      const known = merchPrices.length;
      for (const category of unpriced) await monthPriceOf(location, { category }, merchPrices, monthStart);
      if (merchPrices.length > known) {
        keep({ "system.market.goods.merchPrices": merchPrices });
        gate = entryQuote(location, actor, { ...declared, prices: merchPrices });
        if (gate.error) return gate;
      }
    }
    capacitySt = gate.capacitySt;
    privilege = gate.privilege;
    const [typedToll, typedTariff] = [byHand(tollGp, requestUserId), byHand(tariffGp, requestUserId)];
    // One slot for all of a trader's throws at this gate, so an entry that goes through leaves none of them behind.
    const kept = await dice(["gate", actor.uuid, monthStart].join("|"), () => Promise.resolve(/** @type {Record<string, number>} */ ({})));
    const thrown = async (what, formula) => (kept[`${what}|${formula}`] ??= (await new Roll(formula).evaluate()).total);
    tollPaid = typedToll === null ? await settleToll(gate, thrown) : { tollCp: Math.round(typedToll * 100), roll: null };
    tollCp = tollPaid.tollCp;
    tariff = typedTariff === null ? await settleTariff(gate, thrown) : { totalCp: Math.round(typedTariff * 100), rolls: [] };
    typedCharges = [typedToll === null ? "" : "toll", typedTariff === null ? "" : "tariff"].filter(Boolean).join(" and ");
    // One payment for all of it, so a purse that falls short pays none.
    const dueCp = tollCp + tariff.totalCp + extraCpOf(gate);
    const throws = cityThrows(gate, { tollRoll: tollPaid.roll, tariff });
    const reason = gate.toll
      ? `${game.i18n.localize(`${LANG}.ventures.gateToll.reason`)}${throws ? ` (${throws})` : ""}`
      : game.i18n.localize(`${LANG}.ventures.${tariff.totalCp > 0 ? "tollTariffReason" : "tollReason"}`);
    if (await payHere({ location, judge, step }, actor, dueCp > 0 ? toGp(dueCp) : null, reason) === false) return err("insufficientGold");
  } else {
    if (kind !== "rumors" && !ventureOf(location, key.partyId, monthStart, key.entrantUuid)?.entered) return err("notEntered");
    if (kind === "solicit" && !merchandiseFor(category)) return err("noCategory");
    const barred = kind === "solicit" ? unlessPassed(location, powerRule(actor, merchandiseFor(category))) : null;
    if (barred) return barred;
    if (bribe > 0 && !(await payHere({ location, judge, step }, actor, bribe, game.i18n.localize(`${LANG}.ventures.bribeReason`)))) return err("insufficientGold");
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
    id: resolutionId,
    kind,
    partyId: party.id,
    actorUuid: actor.uuid,
    category,
    tripId,
    cargoSt: kind === "enter" ? capacitySt : 0,
    vehicleUuids: brought.uuids,
    postedTime: t,
    resolveTime: nextDayEnd(actions, { ...dedicatedDay(), actorUuid: actor.uuid, now: t }),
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
  const paidGp = toGp(gate ? tollCp + tariffCp + extraCpOf(gate) : 0) + bribe;
  // An entry's payment is itemized (toll, tariff, any charge a Judge's hook
  // added) beside what was smuggled, so the ledger keeps them apart.
  const paidNote = gate ? gateNote(gate, { tollCp, tariffCp, tollRoll: tollPaid?.roll ?? null, tariff }) : paidGp > 0 ? ` (${paidGp}gp paid)` : "";
  await save({ "system.market.goods.actions": [...actions, action] }, [{
    type: "ventureAction",
    note: `${actor.name}: ${kind}${entrants > 0 ? " separately" : ""}${category ? ` (${category})` : ""} posted${paidNote}`,
    actorUuid: actor.uuid,
    gp: -paidGp,
  }]);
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
 * @param {TurnFor<{actionId?: string}>} turn
 */
async function withdrawDay({ location, request: { actionId, requestUserId = null }, save }) {
  const actions = clone(location.system.market.goods.actions);
  const action = actions.find((a) => a.id === actionId);
  const user = requesterOf(requestUserId);
  const ownsActor = (uuid) => Boolean(actorOfUuid(uuid)?.testUserPermission?.(user, "OWNER"));
  const verdict = cancelVerdict(action, { isGM: Boolean(user?.isGM), ownsActor });
  if (verdict !== "ok") return err(verdict);
  action.status = "cancelled";
  closeDayGap(actions, action, { ...dedicatedDay(), now: now() });
  const actor = actorOfUuid(action.actorUuid);
  await save({ "system.market.goods.actions": actions }, [{
    type: "ventureCancelled",
    note: `${actor?.name ?? action.actorUuid}: ${action.kind}${action.category ? ` (${action.category})` : ""} withdrawn, nothing refunded`,
    actorUuid: action.actorUuid,
    gp: 0,
  }]);
  return { ok: true };
}

/**
 * Take a sum for the place from a trader's purse, the step "coin".
 * @param {Pick<TurnFor<object>, "location" | "judge" | "step">} turn
 * @param {Actor} actor
 * @param {number | null} gp null where nothing is due
 * @param {string} reason
 * @returns {Promise<boolean | null>} false where the purse falls short, null where nothing was due
 */
const payHere = ({ location, judge, step }, actor, gp, reason) =>
  step("coin", () => (gp === null ? Promise.resolve(null) : adapter.spendGold(actor, gp, reason, { to: location, at: location, within: location, judge })), gp === null ? "" : `${actor.name}, ${gp}gp`);

/** @type {(row: {stayCpPerDay?: number, staySettled?: boolean} | null | undefined, typed: number | null) => boolean} whether leaving a visit is paid for: not where the gate recorded no fee (waived, or stored with no stay charge) and no hand typed one */
const owesStay = (row, typed) => Boolean(row) && !row.staySettled && ((row.stayCpPerDay ?? 0) > 0 || typed !== null);

/**
 * Take what a visit's stay has come to from the character leaving, and settle
 * it on the row.
 * @param {TurnFor<object>} turn
 * @param {Actor} actor
 * @param {{stayCpPerDay?: number, enteredTime: number, stayFromTime?: number | null, staySettled?: boolean} | null | undefined} row changed in place
 * @param {{t: number, typed: number | null}} ask `typed` a sum a hand put over the one owed
 */
async function payStay(turn, actor, row, { t, typed }) {
  if (!owesStay(row, typed)) {
    await payHere(turn, actor, null, "");
    return { stay: null };
  }
  const stay = stayOwed({ cpPerDay: row.stayCpPerDay, arrivalDay: dayOfWorldTime(stayStart(row)), departureDay: dayOfWorldTime(t) });
  if (typed !== null) stay.cp = Math.round(typed * 100);
  const paid = await payHere(turn, actor, toGp(stay.cp), game.i18n.localize(`${LANG}.ventures.stayReason`));
  if (!paid) return { stay: null, refusal: err("stayShort", { gp: toGp(stay.cp), days: stay.days }) };
  Object.assign(row, { stayDays: stay.days, stayPaidCp: stay.cp, staySettled: true });
  return { stay };
}

/** @typedef {{uuids: string[], payerUuid: string, vehicleUuids: string[], stayCpPerDay: number}} Parting who goes, and what the visit is left with */

/** @type {(row: object, parting: Parting | null, at: {t: number, paid: boolean}) => void} a visit that goes on for those who stay: who pays for it, the vehicles left and their fee, from tomorrow where today is paid */
function goOnWithout(row, parting, { t, paid }) {
  if (!parting) return;
  const { payerUuid, vehicleUuids, stayCpPerDay } = parting;
  Object.assign(row, { payerUuid, vehicleUuids, stayCpPerDay }, paid ? { staySettled: false, stayDays: 0, stayPaidCp: 0, stayFromTime: t + secondsPerDay() } : {});
}

/** @type {(parting: Parting | null) => string} how the ledger says a visit was left */
const leftWords = (parting) => (parting ? "set out from the market, where the visit goes on" : "left the market");

/** The rule against leaving: goods still being handled, or a stay to pay from away. */
function leaveRule(location, { actorUuid, stayGp = null, requestUserId = null }) {
  const actor = actorOfUuid(actorUuid);
  if (!actor) return null;
  const { ventures } = location.system.market.goods;
  const t = now();
  const monthStart = marketMonthStart(t);
  const key = keyFor(location, actor, monthStart);
  const owes = owesStay(visitOf(ventures, key, monthStart), byHand(stayGp, requestUserId));
  return stillLoading(ventures, key, monthStart, t) ?? (owes ? outOfReach(actor, location) : null);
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
 *
 * `given.parting` is setting out's (`setting-out.mjs`): some of the party go, and the visit goes on for the rest.
 * @param {TurnFor<{actorUuid?: string, stayGp?: number | null}>} turn
 */
async function leaveVisit(turn) {
  const { location, request: { actorUuid, stayGp = null, requestUserId = null }, given, save } = turn;
  const parting = /** @type {Parting | null} */ (given.parting ?? null);
  const { goods } = location.system.market;
  const actor = await actorAt(actorUuid);
  if (!actor) return err("noBuyer");
  const t = now();
  const monthStart = marketMonthStart(t);
  const state = { ventures: clone(goods.ventures), actions: clone(goods.actions), solicitations: clone(goods.solicitations) };
  const key = keyFor(location, actor, monthStart);
  const result = leaveMarket(state, { ...key, monthStart, only: parting?.uuids });
  if (result.error) return err(result.error);
  const row = visitOf(state.ventures, key, monthStart);
  const { stay, refusal } = await payStay(turn, actor, row, { t, typed: byHand(stayGp, requestUserId) });
  if (refusal) return refusal;
  goOnWithout(row, parting, { t, paid: Boolean(stay) });
  await save({
    "system.market.goods.ventures": state.ventures,
    "system.market.goods.actions": state.actions,
    "system.market.goods.solicitations": state.solicitations,
  }, [{
    type: "ventureLeft",
    note: `${actor.name}: ${leftWords(parting)}${stay ? `, stay of ${stay.days} day${stay.days === 1 ? "" : "s"} ${toGp(stay.cp)}gp paid` : ""}, nothing refunded${result.cancelledIds.length ? ` (withdrawn: ${result.cancelledIds.join(", ")})` : ""}`,
    actorUuid: actor.uuid,
    gp: stay ? -toGp(stay.cp) : 0,
  }]);
  return { ok: true, cancelled: result.cancelledIds.length, stay: stay ? { days: stay.days, gp: toGp(stay.cp) } : null };
}

/** The rule against trading a good that needs a power the trader lacks, or null. */
const powerRule = (actor, merch) => (mayTrade(actor, merch) ? null : err("needsPower", { good: merch.label, name: actor.name }));

/** The truth: the market's true demand modifier for a category (0 unset). */
const trueDm = (goods, category) => demandFor(goods, category);

/**
 * What the passing of time does to a market's rents, loans, investments, guildhouses and prices, run in the due-work sweep.
 * @param {import("./market-writes.mjs").Market} location
 * @param {number} t
 * @returns {Promise<number>} how much was settled
 */
export async function settleStanding(location, t) {
  const ended = await endShifts(location, t);
  await ensureMarketClass(location);
  const holdings = ended + (await settleRents(location, t)) + (await settleLoans(location, t)) + (await settleInvestments(location, t)) + (await settleGuildhouses(location, t));
  return holdings + (await settlePrices(location, t, ensureMerchPrice));
}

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
  if (due.length) {
    await ensureMarketClass(location);
    return resolveDueDays(location, log, t, { goods, actions, due, ventures, monthStart });
  }
  if (!settled) return null;
  return { actions, ventures, merchPrices: clone(goods.merchPrices), solicitations: clone(goods.solicitations) };
}

/**
 * The resolution of the venture days that are due, from tables the sweep has
 * loaded: the lists to write. `state` is `processVentureActions`' reading of the
 * market: its goods, the cloned `actions` and `ventures`, the `due` days and the
 * month.
 * @param {import("./market-writes.mjs").Market} location
 * @param {import("../../lib/market-acts.mjs").LogRow[]} log
 * @param {number} t
 * @param {{goods: Record<string, object[]>, actions: object[], due: {category: string, entrantUuid?: string, [key: string]: unknown}[], ventures: Record<string, unknown>[], monthStart: number}} state
 */
async function resolveDueDays(location, log, t, { goods, actions, due, ventures, monthStart }) {
  const merchPrices = clone(goods.merchPrices);
  const solicitations = clone(goods.solicitations);
  const trips = tripsOf(location);

  for (const action of due) {
    action.status = "done";
    const actor = await actorAt(action.actorUuid);
    if (!actor) continue;
    if (leftSince(actor, location, storedTime(action.postedTime, t))) {
      await failDay(location, actor, action, log, "left");
      continue;
    }

    if (action.kind === "enter") {
      const ch = characteristicsFor(location.system.marketClass);
      if (!ch) {
        await failDay(location, actor, action, log, "unread");
        continue;
      }
      const limits = impactLimits();
      if (!limits) {
        await failDay(location, actor, action, log, "unread");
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
        await failDay(location, actor, action, log, "unread");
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
      // The report gives where each good stands, never the market's own part of it apart (RR p. 373).
      const believe = (category, dm, label) => beliefs.push({ category, dm, own: null, label });
      // A partial picture is goods of the trader's choosing, and a false one
      // must look the same: both leave picks on the report, and the trader's
      // choice writes each good awaiting the Judge (`chooseGoods`).
      let picks = 0;
      let expertise = null;
      if (outcome === "success") {
        for (const m of catalog) believe(m.key, trueDm(goods, m.key), m.label);
      } else if (outcome === "partial" || outcome === "false") {
        picks = Math.min(catalog.length, (await new Roll(reveals.goodsDie).evaluate()).total);
      } else if (outcome === "expertise") {
        // The goods the assessor's trades name are filled in; which others a
        // trade covers is the Judge's to say, on the report.
        expertise = expertiseOf(actor, catalog, reveals.expertRanks);
        for (const m of expertise.found) believe(m.key, trueDm(goods, m.key), m.label);
      }
      // ONE report per assessment that learned anything, left goods to choose or
      // asked for expertise; the false outcome is stored as it fell, and every surface
      // shows a non-GM a partial.
      let reportLink = "";
      if (beliefs.length || picks || expertise) {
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
            : game.i18n.format(`${LANG}.ventures.assessed.${outcome === "false" ? "partial" : outcome}`, { n: beliefs.length })}${
          expertise ? `<br>${expertise.line(reportLink)}` : ""
        }`,
      );
    }

    if (action.kind === "rumors") {
      const row = await resolveRumorDay(location, actor, t);
      if (row) log.push(row);
      else await failDay(location, actor, action, log, "unread");
    }

    if (TRIP_DAYS.has(action.kind)) {
      const venture = ventures.find((v) => inVenture(v, { partyId: action.partyId, entrantUuid: action.entrantUuid ?? "" }) && Number(v.monthStartTime) === monthStart);
      const known = marketKnownTo(location, actor, { at: storedTime(action.postedTime, t) });
      const row = await resolveTripDay(location, actor, { kind: action.kind, trips, tripId: action.tripId, venture, known, t, use: usedBy(action) });
      if (row) log.push(row);
      else await failDay(location, actor, action, log, venture?.entered ? "trip" : "left");
    }

    if (action.kind === "solicit") {
      const key = { partyId: action.partyId, entrantUuid: action.entrantUuid ?? "" };
      const venture = visitOf(ventures, key, monthStart);
      const merch = merchandiseFor(action.category);
      if (!merch) {
        await failDay(location, actor, action, log, "good");
        continue;
      }
      if (!priceShifts()) {
        await failDay(location, actor, action, log, "unread");
        continue;
      }
      // The action is spent as it resolves: a day begun in an earlier market
      // month counts for that month, whether or not the visit went on, and
      // leaves its failed row, as does one that finds no entered venture.
      if (!venture?.entered || marketMonthStart(Number(action.resolveTime) - dedicatedDay().length) !== monthStart) {
        await failDay(location, actor, action, log, venture?.entered ? "month" : "left");
        continue;
      }
      // Every figure below reads by the market's class.
      const trueClass = location.system.marketClass;
      if (trueClass == null) {
        await failDay(location, actor, action, log, "class");
        continue;
      }
      const price = await monthPriceOf(location, action, merchPrices, monthStart);
      if (!price && priceRollsItself()) {
        await failDay(location, actor, action, log, "unread");
        continue;
      }
      const opened = solicitDay(location, actor, { good: merch, venture, known: marketKnownTo(location, actor, { at: storedTime(action.postedTime, t) }), use: usedBy(action) });
      const srow = gatherDay({ solicitations, key, category: action.category, monthStart, opened });
      log.push({
        time: t,
        type: "ventureSolicited",
        note: `${actor.name}: solicited ${action.category} (+${opened.gained} st${price ? ` @ ${toGp(price.priceCp)}gp/st` : ""}${opened.used === "base" ? "" : `; network: ${opened.used}`})`,
        actorUuid: actor.uuid,
        gp: 0,
      });
      await postCard(
        location,
        actor,
        `<strong>${game.i18n.format(`${LANG}.ventures.solicitedLine`, { name: actor.name, label: merch.label })}</strong><br>${
          price
            ? game.i18n.format(`${LANG}.ventures.${srow.stones < 1 ? "solicitedPart" : "solicitedDetail"}`, { stones: srow.stones, price: toGp(price.priceCp) })
            : game.i18n.format(`${LANG}.ventures.solicitedUnpriced`, { stones: srow.stones })
        }${opened.lines}`,
      );
    }
  }

  return { actions, ventures, merchPrices, solicitations, trips };
}

/** The class and impact a queued day was posted with by hand; null for each the sweep works out. */
const usedBy = (action) => ({ cls: action.useClass ?? null, imp: action.useImpact ?? null });

/**
 * Trade merchandise against a solicitation: buy loads in, or sell loads out,
 * at the month's market price, or the one the trader haggled it to. The loads go into, or come out of, the
 * trader's own packs or one of the vehicles the party entered with
 * (`holdUuid`): a buyer loads into their own transport (RR §VIII.6). A
 * vehicle's hold refuses a purchase it has no room for, at the same line its
 * sheet's bar turns red.
 * @param {TurnFor<{actorUuid: string, category: string, stones: number | string, direction: string, holdUuid?: string, unitGp?: number | null}>} turn
 */
async function tradeLoads({ location, request: payload, judge, step, save }) {
  await ensureMarketClass(location);
  const { actorUuid, category, stones: rawStones, direction, holdUuid = "", unitGp = null, requestUserId = null } = payload;
  const stones = Math.max(1, Math.floor(Number(rawStones) || 1));
  const actor = await actorAt(actorUuid);
  if (!actor) return err("noBuyer");
  const { goods } = location.system.market;

  const t = now();
  const monthStart = marketMonthStart(t);
  const key = keyFor(location, actor, monthStart);
  const venture = ventureOf(location, key.partyId, monthStart, key.entrantUuid);
  if (!venture?.entered) return err("notEntered");

  const solicitations = clone(goods.solicitations);
  // A load the Judge trades unsolicited leaves no solicitation behind, so its row is never put on the list.
  const srow = solicitations.find((s) => inVenture(s, key) && s.category === category && Number(s.monthStartTime) === monthStart) ?? { stones: 0 };
  const unsought = unlessPassed(location, Math.floor(srow.stones) < stones ? err("notSolicited", { remaining: Math.floor(srow.stones) }) : null);
  if (unsought) return unsought;

  let hold = /** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor));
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
    const full = unlessPassed(location, room != null && free < stones ? err("noRoom", { remaining: Math.max(0, free), hold: hold.name }) : null);
    if (full) return full;
  }

  const work = warehouseWork(location, { actorUuid, stones, direction, stored });
  const { feeCp } = work;
  const refusal = work.refusal?.error === "noRoom" ? unlessPassed(location, work.refusal) : work.refusal;
  if (refusal) return refusal;

  const merchPrices = clone(goods.merchPrices);
  const price = merchPrices.find((p) => p.category === category && p.monthStartTime === monthStart);
  const merch = merchandiseFor(category);
  if (!merch) return err("noCategory");
  if (!price) return err("noMonthPrice", { good: merch.label });
  const barred = unlessPassed(location, powerRule(actor, merch));
  if (barred) return barred;
  const stepCp = Math.max(1, Math.round((Number(merch.priceStepGp) || 0) * 100));

  // What the trader's haggling left standing this month (engine/haggling.mjs).
  const haggled = haggleOf(goods.haggles, { actorUuid: String(actor.uuid), category, monthStart });
  const outraged = unlessPassed(location, haggled?.state === "outraged" ? err("negotiationOutrage") : null);
  if (outraged) return outraged;
  const scarce = srow.scarce ? scarceRefusal(location, merch, direction, srow.way) : "";
  const notNow = unlessPassed(location, scarce ? err(scarce, { good: merch.label }) : null);
  if (notNow) return notNow;
  const favoured = tradeFavour(location, actor, merch);
  const typed = unitGp !== null && Number.isFinite(unitGp) && mayEditThrows(requesterOf(requestUserId));
  const unitCp = typed ? Math.max(0, Math.round(unitGp * 100)) : tradedCp({ priceCp: price.priceCp, stepCp, row: haggled, direction, favour: favoured.favour });
  const negotiationLine = haggled?.state === "agreed" ? game.i18n.localize(`${LANG}.ventures.haggle.state.agreed`) : null;

  // A warehouse's workers are paid out of the same coin as the goods, so a load worth less than their work earns nothing to pay out.
  if (direction !== "buy" && feeCp > 0 && unitCp * stones <= feeCp) return err("workersCost", { gp: toGp(feeCp), worth: toGp(unitCp * stones) });
  const totalGp = toGp(direction === "buy" ? unitCp * stones + feeCp : Math.max(0, unitCp * stones - feeCp));
  const label = merch.label;

  const costGp = direction === "buy" ? null : toGp(soldCostCp(meanCostCp(stacks, merch), stones));
  const boughtCp = costAfter(stacks, merch, { stones, unitCp });
  const who = /** @type {string} */ (actor.name);
  const coinText = `${who}, ${totalGp}gp`;
  const loadText = `${hold.name}, ${stones} st ${label}`;
  if (direction === "buy") {
    const paid = await step("coin", () => adapter.spendGold(actor, totalGp, game.i18n.format(`${LANG}.ventures.buyReason`, { stones, label }), { to: location, at: location, within: location, judge }), coinText);
    if (!paid) return err("insufficientGold");
    // Merchandise loads: one stack per category, one unit per stone — joining
    // a stack nobody else's stamp is on.
    const load = loadData({
      label,
      category,
      stones,
      cost: Number(merch.pricePerStoneGp) || 0,
      description: game.i18n.format(`${LANG}.ventures.loadDescription`, { label, location: location.name }),
    });
    const boughtInto = async () => {
      const held = loadStacks(hold, category, actor.uuid);
      const carried = held.find((i) => !storageFlagOf(i)) ?? held[0] ?? null;
      if (carried) await carried.update({ [quantityOf(carried)?.path ?? "system.quantity"]: (stackCountOf(carried) ?? 0) + stones });
      else await hold.createEmbeddedDocuments("Item", [load]);
    };
    // `stockProvider` takes the goods turn itself.
    await step("goods", async () => {
      await (stored ? stockProvider(location, [load], { ownerUuid: actor.uuid, ownerName: actor.name }) : inGoodsTurn(boughtInto));
      await keepCost(hold, loadStacks(hold, category, actor.uuid), boughtCp);
    }, loadText);
  } else {
    // The loads leave the hold only once the coin has landed.
    const earned = await step("coin", () => adapter.grantGold(actor, totalGp, { from: location, at: location, allowMint: true, within: location, judge }), coinText);
    if (!earned) return err("payoutRefused");
    await step("goods", () => inGoodsTurn(async () => {
      // Drawn from the rows as they stand now; a hold left short since the check gives what it has.
      const held = loadStacks(hold, category, actor.uuid);
      const rows = held.map((i) => ({ id: i.id, qty: stackCountOf(i) }));
      const drawn = planLoadDraw(rows, Math.min(stones, planLoadDraw(rows, 0).held));
      if (drawn.updates.length) await hold.updateEmbeddedDocuments("Item", loadDrawUpdates(held, drawn.updates));
      if (drawn.deletes.length) await hold.deleteEmbeddedDocuments("Item", drawn.deletes);
    }), loadText);
  }

  srow.stones = tidyStones(Math.max(0, srow.stones - stones));
  const wornLine = await wearPrice(location, price, { direction, stepCp, day: dayOfWorldTime(t) });
  const ventures = clone(goods.ventures);
  const loadingLine = noteHandled(visitOf(ventures, key, monthStart), stones, { t, stored, lot: { kind: direction, actorUuid: actor.uuid, category, label, valueCp: unitCp * stones, holdUuid: hold.uuid } });
  await save({
    "system.market.goods.solicitations": solicitations,
    "system.market.goods.merchPrices": merchPrices,
    "system.market.goods.ventures": ventures,
  }, [{
    type: "ventureTrade",
    note: `${who}: ${direction === "buy" ? "bought" : "sold"} ${stones} st ${category} @ ${toGp(unitCp)}gp/st = ${totalGp}gp${stored ? ` (warehouse, workers ${toGp(feeCp)}gp)` : ""}${inVehicle ? ` (${direction === "buy" ? "into" : "from"} ${hold.name})` : ""}`,
    actorUuid: actor.uuid,
    gp: direction === "buy" ? -totalGp : totalGp,
    costGp,
    category,
    stones: direction === "buy" ? -stones : stones,
  }]);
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

/* ------------------------- the acts ------------------------- */

const documentAt = (uuid) => (uuid ? fromUuid(uuid).catch(() => null) : null);
/** The trader, and what they bring through the gate or load; the market itself, whose warehouse may be the hold, is not named. */
const withHolds = async (location, { actorUuid, vehicleUuids = [], holdUuid = "" }) =>
  Promise.all([actorAt(actorUuid), ...[...vehicleUuids, holdUuid].filter((uuid) => uuid !== location.uuid).map(documentAt)]);
const day = { rules: marketSets.venture, writes: withHolds, yours: traderIn("actorUuid"), refuses: reachRule("actorUuid"), run: postDay };

defineActs({
  "marketsVenture.day": day,
  "marketsVenture.paidDay": { ...day, steps: ["coin"] },
  // Whose day may be withdrawn is read from the day itself (`cancelVerdict`).
  "marketsVenture.cancel": { rules: marketSets.venture, run: withdrawDay },
  "marketsVenture.leave": { writes: traderIn("actorUuid"), steps: ["coin"], refuses: leaveRule, run: leaveVisit },
  "marketsVenture.trade": { rules: marketSets.trade, writes: withHolds, yours: traderIn("actorUuid"), steps: ["coin", "goods"], refuses: reachRule("actorUuid"), run: tradeLoads },
});

/** The act a day is posted by: one that pays as it is posted, at the gate or a bribe, names its coin. */
const dayAct = ({ kind, bribeGp = 0 }) => (kind === "enter" || bribeGp > 0 ? "marketsVenture.paidDay" : "marketsVenture.day");

/** Post a venture's day on this seat, which is the market's writer, for the user the request names (`postDay`). */
export const postVentureAction = (location, payload) => performHere(dayAct(payload), location, payload);

/** Post a venture's day from any seat. */
export const performVentureAction = (location, payload) => perform(dayAct(payload), location, payload);

/** Withdraw a queued day on this seat, as `postVentureAction` posts one. */
export const cancelVentureAction = (location, request) => performHere("marketsVenture.cancel", location, request);

/** Withdraw a queued day from any seat. */
export const performVentureCancel = (location, request) => perform("marketsVenture.cancel", location, request);

/** Leave the market on this seat; `given` is `leaveVisit`'s. */
export const leaveVentureMarket = (location, request, given) => performHere("marketsVenture.leave", location, request, given);

/** Leave the market as the acting trader's party, from any seat. */
export const performVentureLeave = (location, request) => perform("marketsVenture.leave", location, request);

/** Trade merchandise on this seat (`tradeLoads`). */
export const tradeMerchandise = (location, payload) => performHere("marketsVenture.trade", location, payload);

/** Trade merchandise from any seat. */
export const performVentureTrade = (location, payload) => perform("marketsVenture.trade", location, payload);
