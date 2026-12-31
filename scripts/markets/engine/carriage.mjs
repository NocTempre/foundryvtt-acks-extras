// @ts-check
/**
 * Passenger and cargo carriage at a market (RR pp. 378-382): the trips
 * announced there, what each day of asking turns up, the contract its shippers
 * or travellers answer with, and the fee, part on loading and the rest on
 * delivery. Rows live on `goods.trips`; a day of asking waits in the venture's
 * own queue (`engine/ventures.mjs`), whose sweep hands it to `resolveTripDay`.
 */
import { MODULE_ID, LANG, ITEM_FLAG } from "../constants.mjs";
import * as adapter from "../../henchmen/acks-adapter.mjs";
import { now } from "../../henchmen/time.mjs";
import { inGoodsTurn } from "../../lib/goods-turn.mjs";
import { defineActs, performAside } from "../../lib/market-acts.mjs";
import { judgeDeclares, senderOwns } from "../../lib/sockets.mjs";
import { actorAt, makeLoc } from "../../lib/util.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { averageMonthDays, secondsPerDay } from "../../lib/world-time.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { holdOf } from "../../vehicles/hold.mjs";
import { networkOptions, parseStones, pickNetworkOption } from "../rules/arbitrage.mjs";
import { CONTRACT_RESULTS, fareCp, offerStateOf, planParts, scepticStanding, tripStanding } from "../rules/carriage.mjs";
import { typedCp } from "./by-hand.mjs";
import { asMarket, err, personHere, pressOf, TRADE, unlessPassed } from "./caster-market.mjs";
import { boardingLine, noteCargo, visitHere } from "./handled-goods.mjs";
import { networkSteps } from "./network.mjs";
import { partyOf } from "./parties.mjs";
import { impactLimits, printedError } from "./printed.mjs";
import { carriageImpact, carriageTerms, characteristicsFor, charterBackTimes, charterCheck, passengerRations } from "./printed-trade.mjs";
import { postCard } from "./receipt.mjs";
import { routeItems } from "./steady-routes.mjs";
import { traderIn } from "./trade.mjs";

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
 * @typedef {import("../rules/steady-route.mjs").Standing} Standing
 * @typedef {import("../rules/carriage.mjs").Miles} Miles
 * @typedef {{id: string, kind: string, actorUuid: string, time: number, detail: string, amount: number, less: number, state: string, cutPct: number, agent: boolean, taken: number, feeCp: number, paidCp: number, holdUuid: string}} Offer
 * @typedef {{id: string, partyId: string, actorUuid: string, destination: string, destinationUuid: string, destClass: number | null, miles: Miles, departTime: number, flags: string[], hardHexes: number, adjust: number, charterSt: number, charterBack: boolean, status: string, deliveredTime: number, offers: Offer[]}} Trip
 * @typedef {{impact: number, effectiveClass: number, rawImpact: number, impactCap: number, networkMode: string, cargoSt: number, entered: boolean}} Venture
 * @typedef {{uuid: string, name: string, type: string, createEmbeddedDocuments: (kind: string, rows: object[]) => Promise<unknown>, deleteEmbeddedDocuments: (kind: string, ids: string[]) => Promise<unknown>, items: Iterable<{id: string, getFlag: (scope: string, key: string) => {tripId?: string} | undefined}>}} Hold
 */

const CARRIAGE_PREFIX = `${LANG}.carriage`;
const loc = makeLoc(CARRIAGE_PREFIX);
const esc = (/** @type {string} */ text) => foundry.utils.escapeHTML(text);

/** The facts of a plan a form ticks, as `rules/carriage.mjs` names them. */
export const PLAN_FLAGS = Object.freeze(["inRange", "unknown", "easyWays", "riverNotSea", "roadNotRiver", "roadNotSea", "recent"]);

const LOAD_IMG = "icons/containers/chest/chest-reinforced-steel-brown.webp";

/** The sixths of a stone an item's weight is stored in. */
const SIXTHS = 6;

/** The table each printed figure of carriage is read from, for a refusal's words. */
const unread = () => {
  if (!carriageImpact()) return "carriageImpactProse";
  return carriageTerms() ? "" : "carriageTermsProse";
};

/** @type {(location: unknown) => Trip[]} */
export const tripsOf = (location) => {
  const { market } = asMarket(location).system;
  const { trips = [] } = /** @type {{trips?: Trip[]}} */ (/** @type {unknown} */ (market?.goods ?? {}));
  return foundry.utils.deepClone([...trips]);
};

/** @type {(trips: Trip[]) => Record<string, unknown>} */
const tripsNow = (trips) => ({ "system.market.goods.trips": trips });

/**
 * What a trip's plan does to impact, part by part.
 * @param {Trip} trip
 * @param {number} t the day it is asked on
 * @returns {{key: string, value: number}[] | null} null where the figures are not imported
 */
export function tripParts(trip, t = now()) {
  const figures = carriageImpact();
  const has = (/** @type {string} */ flag) => trip.flags.includes(flag);
  return figures && planParts({
    destClass: trip.destClass, hardHexes: trip.hardHexes, adjust: trip.adjust, daysAway: Math.max(0, Math.round((trip.departTime - t) / secondsPerDay())),
    inRange: has("inRange"), unknown: has("unknown"), easyWays: has("easyWays"), riverNotSea: has("riverNotSea"), roadNotRiver: has("roadNotRiver"), roadNotSea: has("roadNotSea"), recent: has("recent"),
  }, figures);
}

/** @type {(cls: number) => {baselineCargo?: string, consignments?: string, passengers?: string} | null} */
const classRow = (cls) => characteristicsFor(cls);

/** @type {(cell: string | undefined) => number} */
const stonesOf = (cell) => parseStones(cell);

/**
 * The market class and impact a trip is asked at: the venture's own or its network's best, moved by the plan.
 * @param {Market} location
 * @param {Trip} trip
 * @param {{actor: Person, venture: Venture, known: boolean, t?: number}} o `known` is whether the carrier had been here before this visit
 * @returns {Standing | null}
 */
export function standingFor(location, trip, { actor, venture, known, t = now() }) {
  const parts = tripParts(trip, t);
  const limits = impactLimits();
  const trueClass = location.system.marketClass;
  if (!parts || !limits || trueClass === null) return null;
  const cell = (/** @type {number} */ cls, /** @type {"baselineCargo" | "consignments"} */ key) => stonesOf(classRow(cls)?.[key]);
  const cap = venture.impactCap || venture.impact;
  const shift = parts.reduce((sum, { value }) => sum + value, 0);
  const impactAt = (/** @type {number} */ cls) => Math.min(cap, Math.round(venture.cargoSt / Math.max(1, cell(cls, "baselineCargo"))));
  const moved = (/** @type {Standing} */ at) => tripStanding(at, { shift, cap, impactAt });
  const base = { cls: venture.effectiveClass || trueClass, imp: venture.impact };
  const steps = known ? /** @type {{classStep: number, impactStep: number}} */ (networkSteps(/** @type {never} */ (actor))) : { classStep: 0, impactStep: 0 };
  const options = networkOptions({ impact: base.imp, effectiveClass: base.cls, rawImpact: venture.rawImpact, trueClass, cap, ...steps });
  const stonesAt = (/** @type {number} */ cls, /** @type {number} */ imp) => {
    const at = moved({ cls, imp });
    return cell(at.cls, "consignments") * at.imp;
  };
  return moved(pickNetworkOption({ base, ...options, mode: venture.networkMode, stonesAt }));
}

/**
 * What a class offers a carrier in a day: stones of cargo, or heads thrown for.
 * @param {string} kind
 * @param {Standing} at
 * @returns {Promise<{amount: number, detail: string}>}
 */
async function onOffer(kind, { cls, imp }) {
  const row = classRow(cls);
  if (kind === "shippers") {
    const stones = stonesOf(row?.consignments);
    return { amount: stones * imp, detail: `${stones} × ${imp}` };
  }
  const formula = (row?.passengers ?? "0").replaceAll(/[×x]/gu, "*").replace(/^(?<sum>.+[-+]\s*\d+)\s*\*/u, "($<sum>) *");
  const roll = await new Roll(`(${formula}) * ${imp}`).evaluate();
  return { amount: Math.max(0, roll.total), detail: `${roll.formula} → ${roll.total}` };
}

/** @type {(offer: Partial<Offer> & {kind: string, actorUuid: string, time: number, amount: number}) => Offer} */
const newOffer = (offer) => ({ id: foundry.utils.randomID(), detail: "", less: 0, state: "open", cutPct: 0, agent: false, taken: 0, feeCp: 0, paidCp: 0, holdUuid: "", ...offer });

/** @type {(trip: Partial<Trip> & {id: string, partyId: string, actorUuid: string, destination: string, departTime: number}) => Trip} */
const newTrip = (trip) => ({ destinationUuid: "", destClass: null, miles: { road: 0, river: 0, sea: 0 }, flags: [], hardHexes: 0, adjust: 0, charterSt: 0, charterBack: false, status: "open", deliveredTime: 0, offers: [], ...trip });

/** @type {(actorUuid: string, time: number, amount: number) => Offer} */
const charterOffer = (actorUuid, time, amount) => newOffer({ kind: "charter", actorUuid, time, amount, state: "agreed" });

/**
 * Whether somebody asks for the whole caravan or fleet, thrown each day of
 * asking (RR p. 381). It is a trip of its own, to a place the Judge names.
 * @param {Market} location
 * @param {Person} actor
 * @param {{imp: number, cargoSt: number, t: number, trip: Trip}} o
 * @returns {Promise<Trip | null>}
 */
async function charterAsked(location, actor, { imp, cargoSt, t, trip: { partyId, departTime } }) {
  const check = charterCheck();
  if (!check) return null;
  const roll = await new Roll(`${check.die} + ${imp}`).evaluate();
  if (roll.total < check.target) return null;
  const far = await new Roll(check.distanceDie).evaluate();
  const road = far.total * check.distanceMiles;
  await postCard(location, actor, `<strong>${loc("charterLine", { name: esc(actor.name), miles: road, stones: cargoSt })}</strong><br>${loc("charterRoll", { roll: roll.total, target: check.target })}`);
  return newTrip({ id: foundry.utils.randomID(), partyId, actorUuid: actor.uuid, destination: loc("charterPlace", { miles: road }), departTime, miles: { road, river: 0, sea: 0 }, charterSt: cargoSt, offers: [charterOffer(actor.uuid, t, cargoSt)] });
}

/**
 * End a day of asking for a trip: what the market offers, and a charter where one is thrown.
 * @param {unknown} place
 * @param {unknown} trader
 * @param {{kind: string, trips: Trip[], tripId: string, venture: Venture | undefined, known: boolean, t: number, use?: {cls: number | null, imp: number | null}}} day `trips` is the sweep's own copy, written into; `use` a class or impact typed over the worked one
 * @returns {Promise<LogRow | null>} the ledger's row, or null where the trip, the entry or a figure is missing
 */
export async function resolveTripDay(place, trader, { kind, trips, tripId, venture, known, t, use = { cls: null, imp: null } }) {
  const trip = trips.find(({ id, status }) => id === tripId && status === "open");
  const location = asMarket(place);
  const actor = /** @type {Person} */ (trader);
  const worked = trip && venture?.entered ? standingFor(location, trip, { actor, venture, known, t }) : null;
  const at = worked && { cls: use.cls ?? worked.cls, imp: use.imp ?? worked.imp };
  const terms = carriageTerms();
  if (!trip || !venture || !at || !terms) return null;
  const { amount, detail } = await onOffer(kind, at);
  const less = await onOffer(kind, scepticStanding(at, terms.scepticDrop));
  trip.offers.push(newOffer({ kind, actorUuid: actor.uuid, time: t, amount, less: Math.min(amount, less.amount), detail, state: amount > 0 ? "open" : "declined" }));
  const parts = (tripParts(trip, t) ?? []).map(({ key, value }) => `${loc(`part.${key}`)} ${value > 0 ? "+" : ""}${value}`).join(", ");
  await postCard(location, actor, `<strong>${loc(`found.${kind}`, { name: esc(actor.name), n: amount, destination: esc(trip.destination) })}</strong><br>${loc("foundHow", { cls: at.cls, imp: at.imp, detail })}${parts ? `<br>${parts}` : ""}`);
  const charter = await charterAsked(location, actor, { imp: at.imp, cargoSt: venture.cargoSt, t, trip });
  if (charter) trips.push(charter);
  return { time: t, type: "carriageAsked", note: `${actor.name}: ${kind} for ${trip.destination}, ${amount} (${detail})`, actorUuid: actor.uuid, gp: 0 };
}

/**
 * Why a day of asking may not be posted, or null: no such trip, a figure not
 * imported, or shippers and travellers here still telling of a jeering refusal.
 * @param {unknown} place
 * @param {{uuid: string}} actor
 * @param {{kind: string, tripId: string}} day
 * @returns {Answer | null}
 */
export function tripDayRefusal(place, actor, { kind, tripId }) {
  const missing = unread();
  if (missing) return printedError(missing);
  const trips = tripsOf(place);
  if (trips.find(({ id }) => id === tripId)?.status !== "open") return err("noTrip");
  const month = /** @type {number} */ (averageMonthDays());
  const since = now() - month * (carriageTerms()?.barMonths ?? 0) * secondsPerDay();
  const barred = trips.some(({ offers }) => offers.some((offer) => offer.kind === kind && offer.state === "refused" && offer.actorUuid === actor.uuid && offer.time > since));
  return barred ? err("carrierJeered") : null;
}

/**
 * Announce a trip, or change one nothing has been taken on for yet.
 * @param {MarketTurn<Request & {actorUuid: string, trip: Partial<Trip> & {destination: string, daysAway: number}}>} turn
 * @returns {Promise<Answer>}
 */
async function writePlan({ location, request: { actorUuid, trip: plan, requestUserId = null, resolutionId = "" }, save }) {
  const { person, refusal } = await personHere(location, actorUuid, requestUserId);
  if (!person) return refusal;
  const { id = "", daysAway, ...fields } = plan;
  if (!fields.destination.trim()) return err("noDestination");
  const trips = tripsOf(location).filter(({ status, deliveredTime }) => status === "open" || isRecent(deliveredTime));
  const held = trips.find((trip) => trip.id === id);
  if (held?.offers.some(({ state }) => state === "taken")) return err("tripTaken");
  const t = now();
  const departTime = t + Math.max(0, daysAway) * secondsPerDay();
  const { charterSt = 0 } = fields;
  if (held) {
    Object.assign(held, fields, { departTime });
    for (const offer of held.offers) if (offer.kind === "charter") offer.amount = charterSt;
  } else {
    const offers = charterSt > 0 ? [charterOffer(actorUuid, t, charterSt)] : [];
    trips.push(newTrip({ ...fields, id: resolutionId || foundry.utils.randomID(), partyId: String(partyOf(/** @type {never} */ (person)).id), actorUuid, departTime, offers }));
  }
  await save(tripsNow(trips), [{ type: "carriagePlanned", note: `${person.name}: trip to ${fields.destination}`, actorUuid, gp: 0 }]);
  return { ok: true };
}

/** @type {(time: number) => boolean} whether a delivery is still recent enough to speak for its carrier */
const isRecent = (time) => now() - time <= (carriageImpact()?.recentDays ?? 0) * secondsPerDay();

/**
 * The proof of good faith a carrier's own record gives (RR p. 379), or "" where only the Judge can say.
 * @param {Market} location
 * @param {Trip} trip
 * @param {Person} actor
 * @returns {string}
 */
export function proofOf(location, trip, actor) {
  const ends = [location.uuid, trip.destinationUuid];
  if (trip.destinationUuid && routeItems(actor).some(({ system }) => ends.every((uuid) => system.markets.includes(uuid)))) return "route";
  const lately = (/** @type {unknown} */ place, /** @type {string} */ to) =>
    tripsOf(place).some((row) => row.actorUuid === actor.uuid && row.status === "delivered" && row.destinationUuid === to && isRecent(row.deliveredTime));
  const back = trip.destinationUuid ? fromUuidSync(trip.destinationUuid, { strict: false }) : null;
  return back && lately(location, trip.destinationUuid) && lately(back, location.uuid) ? "trip" : "";
}

/**
 * The offer a request names, with its trip and the character it was made to, where the asking seat may answer it.
 * @param {Market} location
 * @param {Request & {tripId: string, offerId: string}} request
 * @returns {Promise<{refusal: Answer} | {refusal: null, trips: Trip[], trip: Trip, offer: Offer, actor: Person}>}
 */
async function offerNamed(location, { tripId, offerId, requestUserId = null }) {
  const trips = tripsOf(location);
  const trip = trips.find(({ id }) => id === tripId);
  const offer = trip?.offers.find(({ id }) => id === offerId);
  if (!trip || !offer) return { refusal: err("noTrip") };
  const { person, refusal } = await personHere(location, offer.actorUuid, requestUserId);
  return person ? { refusal: null, trips, trip, offer, actor: person } : { refusal };
}

/**
 * Keep what the contract's roll came to, and take the bribe it was made with.
 * @param {MarketTurn<Request & {tripId: string, offerId: string, result: string, total: number, bribeGp?: number}>} turn
 * @returns {Promise<Answer>}
 */
async function writeContract({ location, request: { result, total, bribeGp = 0, ...request }, save }) {
  const named = await offerNamed(location, request);
  if (named.refusal) return named.refusal;
  const { trips, trip, offer, actor } = named;
  if (offer.state !== "open" || !CONTRACT_RESULTS.includes(result)) return err("notPending");
  const judge = judgeDeclares(request.requestUserId ?? null);
  const paid = bribeGp > 0 ? await adapter.spendGold(/** @type {never} */ (actor), bribeGp, loc("bribeReason"), /** @type {never} */ ({ to: location, at: location, within: location, judge })) : true;
  if (!paid) return err("insufficientGold");
  sceptical(offer, result === "sceptical");
  Object.assign(offer, { state: offerStateOf(result), agent: offer.kind === "shippers" && result !== "enthusiastic" });
  await save(tripsNow(trips), [{ type: "carriageAnswer", note: `${actor.name}: ${offer.kind} for ${trip.destination} answered ${result} (${total})`, actorUuid: actor.uuid, gp: -bribeGp }]);
  return { ok: true };
}

/**
 * Leave an offer at what reluctant shippers or travellers bring, at the reduced rate.
 * @param {Offer} offer
 * @param {boolean} on
 */
function sceptical(offer, on) {
  if (on) Object.assign(offer, { amount: offer.less, cutPct: carriageTerms()?.rateCut ?? 0, state: "agreed" });
}

/**
 * Answer what the shippers or travellers ask: the proof or the assurances given (`yes`), or not.
 * @param {MarketTurn<Request & {tripId: string, offerId: string, yes: boolean}>} turn
 * @returns {Promise<Answer>}
 */
async function writeAnswer({ location, request: { yes, ...request }, save }) {
  const named = await offerNamed(location, request);
  if (named.refusal) return named.refusal;
  const { trips, trip, offer, actor } = named;
  if (offer.state === "agreed") offer.state = yes ? "agreed" : "declined";
  else if (offer.state === "proof") {
    // Whether proof the carrier's record doesn't give is good is the Judge's own answer (RR p. 379), so no rule is passed.
    if (yes && !judgeDeclares(request.requestUserId ?? null) && !proofOf(location, trip, actor)) return err("proofJudge");
    offer.state = yes ? "agreed" : "asked";
  } else if (offer.state === "asked") {
    offer.state = "agreed";
    sceptical(offer, !yes);
  } else return err("notPending");
  await save(tripsNow(trips));
  return { ok: true };
}

/**
 * What an offer pays for the amount taken, by the trip's miles.
 * @param {Trip} trip
 * @param {{kind: string, cutPct: number}} offer
 * @param {number} amount
 * @returns {number} coppers
 */
export function offerFeeCp({ miles, charterBack }, { kind, cutPct }, amount) {
  const terms = carriageTerms();
  const trips = kind === "charter" && charterBack ? charterBackTimes() : 1;
  return terms && trips ? fareCp({ kind, amount, miles, cutPct }, terms) * trips : 0;
}

/**
 * The stones an offer's load takes in the hold: cargo by the stone, a traveller or a shippers' agent as a passenger.
 * @param {{kind: string, agent: boolean}} offer
 * @param {number} amount
 * @returns {number}
 */
export function loadStones({ kind, agent }, amount) {
  const head = carriageTerms()?.passengerStone ?? 0;
  if (kind === "charter") return 0;
  return kind === "travellers" ? amount * head : amount + (agent ? head : 0);
}

/**
 * Where a load may go: the carrier's own packs, or a vehicle the asking seat owns with room for it.
 * @param {{location: Market, uuid: string, actor: Person, stones: number, requestUserId: string | null}} o
 * @returns {Promise<{hold: Hold, refusal: null} | {hold: null, refusal: Answer}>}
 */
async function holdNamed({ location, uuid, actor, stones, requestUserId }) {
  const hold = /** @type {Hold | null} */ (await actorAt(uuid || actor.uuid));
  if (hold?.uuid === actor.uuid) return { hold, refusal: null };
  if (hold?.type !== VEHICLE_TYPE) return { hold: null, refusal: err("noVehicle") };
  if (!senderOwns(requestUserId, /** @type {never} */ (hold))) return { hold: null, refusal: err("notYourHold", { hold: hold.name }) };
  const { free } = /** @type {{free: number | null}} */ (holdOf(/** @type {never} */ (hold)));
  const refusal = unlessPassed(location, free !== null && Math.floor(free) < stones ? err("noRoom", { remaining: Math.max(0, Math.floor(free)), hold: hold.name }) : null);
  return refusal ? { hold: null, refusal } : { hold, refusal: null };
}

/**
 * Pay a carrier from the market's shippers and travellers.
 * @param {Market} place
 * @param {Person} actor
 * @param {number} cp
 * @param {string | null} requestUserId
 * @returns {Promise<boolean>}
 */
const payCarrier = async (place, actor, cp, requestUserId) =>
  cp <= 0 || Boolean(await adapter.grantGold(/** @type {never} */ (actor), cp / 100, /** @type {never} */ ({ from: place, at: place, allowMint: true, within: place, judge: judgeDeclares(requestUserId) })));

/** @type {(feeCp: number) => number} the coppers of a fee paid on loading */
export const upFrontCp = (feeCp) => Math.round(feeCp * (carriageTerms()?.upFront ?? 0));

/**
 * Take on an offer: its load goes into the hold and the printed share of its fee is paid (RR p. 380).
 * @param {MarketTurn<Request & {tripId: string, offerId: string, amount: number, feeGp?: number | null, holdUuid?: string, foodDays?: number}>} turn `feeGp` a fee typed over the figured one, `foodDays` the days of travel to buy the travellers' food for
 * @returns {Promise<Answer>}
 */
async function writeTake({ location, request: { amount, feeGp = null, holdUuid = "", foodDays = 0, ...request }, save }) {
  const { requestUserId = null } = request;
  const named = await offerNamed(location, request);
  if (named.refusal) return named.refusal;
  const { trips, trip, offer, actor } = named;
  if (offer.state !== "agreed") return err("notPending");
  const count = Math.floor(amount);
  const tooMuch = err("tooMuchOffered", { remaining: offer.amount });
  const over = count < 1 ? tooMuch : unlessPassed(location, count > offer.amount ? tooMuch : null);
  if (over) return over;
  const stones = loadStones(offer, count);
  const food = foodFor(offer.kind, count, foodDays);
  const { hold, refusal } = await holdNamed({ location, uuid: holdUuid, actor, stones: stones + food.stones, requestUserId });
  if (!hold) return refusal;
  const priced = pricedOffer(trip, offer, { count, feeGp, requestUserId });
  if (!priced) return printedError("carriageCharterProse");
  const { feeCp, paidCp } = priced;
  if (!(await payFood(location, actor, food.cp, requestUserId))) return err("insufficientGold");
  if (!(await payCarrier(location, actor, paidCp, requestUserId))) return err("payoutRefused");
  const loads = loadsOf(location, trip, { kind: offer.kind, count, stones, foodStones: food.stones });
  if (loads.length) await inGoodsTurn(() => hold.createEmbeddedDocuments("Item", loads));
  const { changes, line: handled } = noteCargo(location, actor, cargoLot(trip, offer, count));
  Object.assign(offer, { state: "taken", taken: count, feeCp, paidCp, holdUuid: hold.uuid });
  await save({ ...tripsNow(trips), ...changes }, [{ type: "carriageTaken", note: `${actor.name}: took ${count} ${offer.kind} for ${trip.destination}, fee ${feeCp / 100}gp, ${paidCp / 100}gp paid${takenNote(food.cp)}`, actorUuid: actor.uuid, gp: (paidCp - food.cp) / 100 }]);
  const lines = [loc("feeLine", { fee: feeCp / 100, paid: paidCp / 100, rest: (feeCp - paidCp) / 100 }), offer.agent ? loc("agentLine") : "", ...(offer.kind === "travellers" ? aboardLines(count, foodDays, food) : []), handled];
  await postCard(location, actor, `<strong>${loc(`taken.${offer.kind}`, { name: esc(actor.name), n: count, destination: esc(trip.destination) })}</strong>${lines.filter(Boolean).map((line) => `<br>${line}`).join("")}`);
  return { ok: true };
}

/**
 * What the carrier provides its travellers each day, or "" where the figure is not imported.
 * @param {number} heads
 * @returns {string}
 */
export function rationsLine(heads) {
  const each = passengerRations();
  return each ? loc("rationsLine", { stones: heads * each.rationStone, gp: (heads * each.rationCp) / 100 }) : "";
}

/**
 * The food an offer's travellers need for a trip: none for cargo, for no days given, or while the figure is not imported.
 * @param {string} kind
 * @param {number} heads
 * @param {number} days
 * @returns {{stones: number, cp: number}}
 */
function foodFor(kind, heads, days) {
  const each = kind === "travellers" ? passengerRations() : null;
  const portions = Math.max(0, heads * days);
  return each ? { stones: Math.ceil(portions * each.rationStone), cp: Math.ceil(portions * each.rationCp) } : { stones: 0, cp: 0 };
}

/** @type {(location: Market, actor: Person, cp: number, requestUserId: string | null) => Promise<boolean>} */
const payFood = async (location, actor, cp, requestUserId) =>
  cp <= 0 || adapter.spendGold(/** @type {never} */ (actor), cp / 100, loc("foodReason"), /** @type {never} */ ({ to: location, at: location, within: location, judge: judgeDeclares(requestUserId) }));

/**
 * The card's lines for travellers taken on: their food, bought or still to find, and the time they take to board.
 * @param {number} heads
 * @param {number} days
 * @param {{stones: number, cp: number}} food
 * @returns {string[]}
 */
const aboardLines = (heads, days, food) => [food.stones > 0 ? loc("foodLine", { stones: food.stones, gp: food.cp / 100, days }) : rationsLine(heads), boardingLine(heads)];

/**
 * The Items a load taken on puts in the hold: the load itself, and the travellers' food.
 * @param {Market} location
 * @param {Trip} trip
 * @param {{kind: string, count: number, stones: number, foodStones: number}} load
 * @returns {object[]}
 */
function loadsOf(location, { id, destination }, { kind, count, stones, foodStones }) {
  const item = (/** @type {string} */ name, /** @type {number} */ weight, /** @type {string} */ description) => ({
    name, type: ITEM_TYPE.item, img: LOAD_IMG, system: { quantity: 1, cost: 0, weight6: weight * SIXTHS, description }, flags: { [MODULE_ID]: { [ITEM_FLAG]: { tripId: id } } },
  });
  return [
    ...(stones > 0 ? [item(loc(`load.${kind}`, { destination, n: count }), stones, loc("loadDescription", { from: esc(location.name), destination: esc(destination) }))] : []),
    ...(foodStones > 0 ? [item(loc("load.food", { destination }), foodStones, "")] : []),
  ];
}

/** @type {(cp: number) => string} */
const takenNote = (cp) => (cp > 0 ? `, food ${cp / 100}gp` : "");

/**
 * What an offer pays when it is taken: the fee, worked out or typed, and the share paid now. Null where the page a charter's way back is priced by is not imported.
 * @param {Trip} trip
 * @param {Offer} offer
 * @param {{count: number, feeGp: number | null, requestUserId: string | null}} asked
 * @returns {{feeCp: number, paidCp: number} | null}
 */
function pricedOffer(trip, offer, { count, feeGp, requestUserId }) {
  if (feeGp == null && offer.kind === "charter" && trip.charterBack && !charterBackTimes()) return null;
  const feeCp = typedCp(feeGp, offerFeeCp(trip, offer, count), requestUserId);
  return { feeCp, paidCp: upFrontCp(feeCp) };
}

/**
 * A trip's cargo as a lot to be handled: travellers walk aboard and are none.
 * @param {Trip} trip
 * @param {{kind: string, actorUuid: string, holdUuid?: string}} offer
 * @param {number} count
 * @returns {import("./warehouses.mjs").Lot & {stones: number}}
 */
const cargoLot = ({ destination }, { kind, actorUuid, holdUuid = "" }, count) =>
  ({ kind: "cargo", actorUuid, category: "", label: loc("load.shippers", { destination }), valueCp: 0, holdUuid, stones: kind === "travellers" ? 0 : count });

/**
 * Take a trip's loads out of the holds they were put in.
 * @param {Trip} trip
 */
async function unload(trip) {
  for (const uuid of new Set(trip.offers.map(({ holdUuid }) => holdUuid).filter(Boolean))) {
    const hold = /** @type {Hold | null} */ (/** @type {unknown} */ (await actorAt(uuid)));
    const ids = [...hold?.items ?? []].filter((item) => item.getFlag(MODULE_ID, ITEM_FLAG)?.tripId === trip.id).map(({ id }) => id);
    if (hold && ids.length) await inGoodsTurn(() => hold.deleteEmbeddedDocuments("Item", ids));
  }
}

const UNLOADED = "marketsCarriage.unloaded";

/**
 * Note a load just taken off on the visit its carrier is on. Both come from the delivery itself: a relayed press, which cannot bring them, is refused.
 * @param {MarketTurn<Request> & {given: {carrier?: Person, lot?: import("./warehouses.mjs").Lot & {stones: number}}}} turn
 * @returns {Promise<Answer>}
 */
async function unloaded({ location, given: { carrier, lot }, save }) {
  if (!carrier || !lot) return err("notYours");
  const { changes } = noteCargo(location, carrier, lot);
  if (Object.keys(changes).length) await save(changes);
  return { ok: true };
}

/**
 * Write the unloading on the destination's visit. It is an act of that market's own and is never waited on
 * here: two deliveries crossing between the same markets would wait on each other.
 * @param {Market} place
 * @param {Person} actor
 * @param {import("./warehouses.mjs").Lot & {stones: number}} lot
 */
function noteUnloading(place, actor, lot) {
  performAside(UNLOADED, place, { carrier: actor, lot }, loc("unloadingLeft", { name: actor.name, label: lot.label }));
}

/**
 * Deliver what a trip carries, for the rest of its fees. A player delivers in
 * the destination's market, once entered (RR p. 382); the Judge anywhere, and for a destination that is no place in the world.
 * @param {MarketTurn<Request & {tripId: string, restGp?: number | null}>} turn `restGp` a sum typed over the one owed
 * @returns {Promise<Answer>}
 */
async function writeDeliver({ location, request: { tripId, restGp = null, requestUserId = null }, save }) {
  const trips = tripsOf(location);
  const trip = trips.find(({ id, status }) => id === tripId && status === "open");
  const taken = trip?.offers.filter(({ state }) => state === "taken") ?? [];
  if (!trip || !taken.length) return err("noTrip");
  const found = trip.destinationUuid ? await actorAt(trip.destinationUuid) : null;
  if (!found && !judgeDeclares(requestUserId)) return err("deliverJudge");
  const place = found ? asMarket(found) : location;
  const { person: actor, refusal } = await personHere(place, trip.actorUuid, requestUserId, location);
  if (!actor) return refusal;
  const outside = unlessPassed(location, found && !visitHere(place, actor).visit ? err("notEntered") : null);
  if (outside) return outside;
  const owedCp = taken.reduce((sum, { feeCp, paidCp }) => sum + feeCp - paidCp, 0);
  const cp = typedCp(restGp, owedCp, requestUserId);
  if (!(await payCarrier(place, actor, cp, requestUserId))) return err("payoutRefused");
  const gp = cp / 100;
  await unload(trip);
  Object.assign(trip, { status: "delivered", deliveredTime: now() });
  await save(tripsNow(trips), [{ type: "carriageDelivered", note: `${actor.name}: delivered at ${trip.destination}, ${gp}gp`, actorUuid: actor.uuid, gp }]);
  const sum = (/** @type {boolean} */ heads) => taken.filter(({ kind }) => (kind === "travellers") === heads).reduce((all, offer) => all + offer.taken, 0);
  const lot = cargoLot(trip, { kind: "shippers", actorUuid: actor.uuid }, sum(false));
  const lines = [boardingLine(sum(true)), found ? noteCargo(place, actor, lot).line : ""];
  await postCard(place, actor, `<strong>${loc("deliveredLine", { name: esc(actor.name), destination: esc(trip.destination), gp })}</strong>${lines.filter(Boolean).map((line) => `<br>${line}`).join("")}`);
  if (found) noteUnloading(place, actor, lot);
  return { ok: true };
}

/**
 * Call a trip off. One with a load aboard is the Judge's to end, since part of its fees is paid.
 * @param {MarketTurn<Request & {tripId: string}>} turn
 * @returns {Promise<Answer>}
 */
async function writeDrop({ location, request: { tripId, requestUserId = null }, save }) {
  const trips = tripsOf(location);
  const trip = trips.find(({ id }) => id === tripId);
  if (!trip) return err("noTrip");
  const { person, refusal } = await personHere(location, trip.actorUuid, requestUserId);
  if (!person) return refusal;
  if (trip.status === "open" && trip.offers.some(({ state }) => state === "taken")) {
    const loaded = unlessPassed(location, err("tripTaken"));
    if (loaded) return loaded;
    await unload(trip);
  }
  await save(tripsNow(trips.filter((row) => row !== trip)), [{ type: "carriagePlanned", note: `${person.name}: trip to ${trip.destination} taken off the list`, actorUuid: person.uuid, gp: 0 }]);
  return { ok: true };
}

/** @typedef {{tripId?: string, offerId?: string, holdUuid?: string}} Named the trip, the offer and the hold a request names */

/** @type {(location: unknown, named: Named) => Trip | undefined} */
const tripNamed = (location, { tripId }) => tripsOf(location).find(({ id }) => id === tripId);

/** @type {(location: unknown, named: Named) => Promise<(Person | null)[]>} whose trip it is, or whose offer where one is named */
async function carrierOf(location, named) {
  const trip = tripNamed(location, named);
  const { actorUuid = trip?.actorUuid } = trip?.offers.find(({ id }) => id === named.offerId) ?? {};
  return [/** @type {Person | null} */ (await actorAt(actorUuid ?? ""))];
}

/** @type {(location: unknown, named: Named) => Promise<(Person | null)[]>} the carrier, and the hold a load goes into */
const loadsInto = async (location, named) => [...await carrierOf(location, named), /** @type {Person | null} */ (await actorAt(named.holdUuid ?? ""))];

/** @type {(location: unknown, named: Named) => Promise<(Person | null)[]>} the carrier, and the holds a trip's loads come out of */
const unloadsFrom = async (location, named) => [
  ...await carrierOf(location, named),
  .../** @type {(Person | null)[]} */ (await Promise.all([...new Set(tripNamed(location, named)?.offers.map(({ holdUuid }) => holdUuid))].map((uuid) => actorAt(uuid)))),
];

/** @type {(location: unknown, named: Named) => Promise<(Person | null)[]>} what `unloadsFrom` names, and the market that pays the rest and notes the unloading */
const unloadsAt = async (location, named) => [...await unloadsFrom(location, named), /** @type {Person | null} */ (await actorAt(tripNamed(location, named)?.destinationUuid ?? ""))];

defineActs({
  "marketsCarriage.plan": { rules: TRADE, writes: traderIn("actorUuid"), run: writePlan },
  "marketsCarriage.contract": { rules: TRADE, thrown: ["result", "total"], writes: carrierOf, run: writeContract },
  "marketsCarriage.answer": { rules: TRADE, writes: carrierOf, run: writeAnswer },
  "marketsCarriage.take": { rules: TRADE, yours: carrierOf, writes: loadsInto, run: writeTake },
  "marketsCarriage.deliver": { rules: TRADE, yours: carrierOf, writes: unloadsAt, run: writeDeliver },
  "marketsCarriage.drop": { rules: TRADE, yours: carrierOf, writes: unloadsFrom, run: writeDrop },
  [UNLOADED]: { rules: TRADE, run: unloaded },
});

/** Ask for a carriage act (`plan`, `contract`, `answer`, `take`, `deliver`, `drop`) from any seat. */
export const performCarriage = pressOf("marketsCarriage");
