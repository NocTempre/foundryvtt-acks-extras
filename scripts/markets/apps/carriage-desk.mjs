// @ts-check
/**
 * The Ventures tab's Carriage view (RR pp. 378-382): the trips the acting
 * trader has announced here, what their days of asking turned up and what may
 * be done about each, and the trips due at this market from elsewhere.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { askOne } from "../../lib/ask.mjs";
import { DASH, gpLabel, gpText } from "../../lib/figure-text.mjs";
import { onPress, passedBy, passOf } from "../../lib/greyed.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { asksBoard, mayEditThrows } from "../../lib/throw-dialog.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { daysUntil } from "../../lib/world-time.mjs";
import { LOCATION_TYPE } from "../../lib/place-kind.mjs";
import { contractPage } from "../engine/carriage-contract.mjs";
import { loadStones, offerFeeCp, upFrontCp, performCarriage, PLAN_FLAGS, proofOf, rationsLine, standingFor, tripParts, tripsOf } from "../engine/carriage.mjs";
import { marketKnownTo } from "../engine/known-market.mjs";
import { suggestedMiles } from "../engine/market-miles.mjs";
import { printedError, rangeOfTradeFor } from "../engine/printed.mjs";
import { err } from "../engine/market-writes.mjs";
import { refusalText, whyShut } from "../engine/refusal.mjs";
import { awayRule } from "../engine/why-not.mjs";
import { routeItems } from "../engine/steady-routes.mjs";
import { performVentureAction } from "../engine/ventures.mjs";
import { marketSets } from "../rules.mjs";
import { askDay, typedOver } from "./figures-form.mjs";
import { askMarketForm } from "./market-form.mjs";

const loc = makeLoc(LANG);
const CP_PER_GP = 100;

/** The ways a trip's miles are counted by. */
const WAYS = /** @type {const} */ (["road", "river", "sea"]);

/**
 * @typedef {import("../engine/carriage.mjs").Trip} Trip
 * @typedef {import("../engine/carriage.mjs").Offer} Offer
 * @typedef {import("../engine/carriage.mjs").Venture} Venture
 * @typedef {import("./venture-entry.mjs").Holder} Holder
 * @typedef {{uuid: string, label: string, selected: boolean}} Hold
 * @typedef {{kind: string, tripId: string, left: {days: number, hours: number | null}}} QueuedDay
 * @typedef {{uuid: string, name: string, img: string, type: string, system: {marketClass: number | null, market: object | null}}} Place
 * @typedef {{actor: Place, element: HTMLElement, render: () => unknown}} CarriageSheet
 * @typedef {{trader: Holder | null, venture: Venture | null, queued: QueuedDay[], isGM: boolean, hold?: {used: number, total: number}}} View
 * @typedef {Partial<Record<string, unknown>> & {destinationUuid?: string, destination?: string, destClass?: string | number, daysAway?: number, miles?: Partial<Record<"road" | "river" | "sea", number>>, flags?: Record<string, boolean>, hardHexes?: number, adjust?: number, charterSt?: number, charterBack?: boolean}} PlanForm
 */

/** @type {(place: never, day: object) => Promise<object | undefined>} */
const postDay = performVentureAction;

/** @type {() => Place[]} */
const markets = () => /** @type {Place[]} */ (/** @type {unknown} */ ([...game.actors])).filter(({ type, system }) => type === LOCATION_TYPE && system.market !== null);

/** @type {(offer: Offer) => string} */
const amountOf = ({ kind, amount, taken, state }) => loc(`carriage.amount.${kind}`, { n: state === "taken" ? taken : amount });

/**
 * An offer's row: what it holds, how it stands, and what may be done.
 * @param {Trip} trip
 * @param {Offer} offer
 * @param {Place} place
 * @param {View} view
 * @returns {object}
 */
function offerRow(trip, offer, place, { trader, isGM }) {
  const { id, state, detail, cutPct, feeCp } = offer;
  const agreed = state === "agreed";
  const fee = state === "taken" ? feeCp : offerFeeCp(trip, offer, offer.amount);
  const proof = state === "proof" && trader ? proofOf(/** @type {never} */ (place), trip, /** @type {never} */ (trader)) : "";
  return {
    id,
    amount: amountOf(offer),
    detail,
    state: loc(`carriage.state.${state}`),
    tone: /** @type {Record<string, string>} */ ({ asked: "warn", proof: "warn", refused: "neg" })[state] ?? "",
    fee: agreed || state === "taken" ? gpLabel(fee / CP_PER_GP) : "",
    cut: cutPct > 0 ? loc("carriage.cut", { pct: cutPct }) : "",
    open: state === "open",
    asked: state === "asked",
    proof: state === "proof",
    proofKnown: proof ? loc(`carriage.proof.${proof}`) : "",
    whyProof: proof || isGM ? "" : whyShut(err("proofJudge")),
    agreed,
  };
}

/**
 * A trip's row: its plan, the impact it is asked at and why, and its offers.
 * @param {Trip} trip
 * @param {Place} place
 * @param {View} view
 * @returns {object}
 */
function tripRow(trip, place, view) {
  const { trader, venture, queued, isGM } = view;
  const at = trader && venture?.entered ? standingFor(/** @type {never} */ (place), trip, { actor: /** @type {never} */ (trader), venture, known: marketKnownTo(/** @type {never} */ (place), /** @type {never} */ (trader)) }) : null;
  const parts = (tripParts(trip) ?? []).map(({ key, value }) => `${loc(`carriage.part.${key}`)} ${signed(value)}`);
  const charter = trip.charterSt > 0;
  const days = queued.filter(({ tripId }) => tripId === trip.id);
  const taken = trip.offers.filter(({ state }) => state === "taken");
  return {
    id: trip.id,
    name: trip.destination,
    leaves: loc("carriage.leaves", { days: Math.max(0, daysUntil(trip.departTime)) }),
    facts: [
      ...(at && !charter ? [{ label: loc("carriage.impactLabel"), value: String(at.imp), chip: loc("trade.classLabel", { n: at.cls }), tip: [...parts, citeOf("mercantile", "carriageImpactProse")].filter(Boolean).join(" · ") }] : []),
      { label: loc("carriage.milesLabel"), value: WAYS.filter((way) => trip.miles[way] > 0).map((way) => loc(`carriage.miles.${way}`, { n: trip.miles[way] })).join(", ") || DASH, tip: loc("carriage.milesTip") },
      { label: loc("carriage.classLabel"), value: trip.destClass === null ? DASH : loc("trade.classLabel", { n: trip.destClass }), tip: loc("carriage.destClassTip") },
    ],
    days: days.map(({ kind, left: { days: n, hours } }) => `${loc(`ventures.kind.${kind}`)}, ${hours === null ? loc("imports.etaDays", { days: n }) : loc("imports.etaHours", { hours })}`),
    asks: at && !charter ? ["shippers", "travellers"].filter((kind) => days.every((day) => day.kind !== kind)).map((kind) => ({ kind, label: loc(`carriage.ask.${kind}`), tip: loc("carriage.askTip") })) : [],
    offers: trip.offers.map((offer) => offerRow(trip, offer, place, view)),
    canEdit: !taken.length,
    whyDrop: taken.length ? whyShut(err("tripTaken")) : "",
    canDeliver: taken.length > 0 && isGM,
    owed: gpLabel(owedCp(trip) / CP_PER_GP),
  };
}

/** @type {(trip: Trip) => number} */
const owedCp = ({ offers }) => offers.filter(({ state }) => state === "taken").reduce((sum, { feeCp, paidCp }) => sum + feeCp - paidCp, 0);

/**
 * What the Carriage view draws.
 * @param {Place} place
 * @param {View} view
 * @returns {object}
 */
export function carriageContext(place, view) {
  const { trader } = view;
  const mine = (/** @type {Trip} */ { actorUuid, status }) => status === "open" && actorUuid === trader?.uuid;
  const { used = 0, total = 0 } = view.hold ?? {};
  return {
    hold: total > 0 ? { pct: Math.min(100, Math.round((used / total) * 100)), line: loc("carriage.holdLeft", { left: gpText(Math.max(0, Math.floor(total - used))), total: gpText(Math.floor(total)) }) } : null,
    canPlan: trader !== null,
    entered: Boolean(view.venture?.entered),
    trips: tripsOf(place).filter(mine).map((trip) => tripRow(trip, place, view)),
    due: markets().filter(({ uuid }) => uuid !== place.uuid).flatMap((from) =>
      tripsOf(from).filter((trip) => mine(trip) && trip.destinationUuid === place.uuid && owedCp(trip) > 0)
        .map((trip) => ({ id: trip.id, from: from.uuid, name: from.name, owed: gpLabel(owedCp(trip) / CP_PER_GP), loads: trip.offers.filter(({ state }) => state === "taken").map(amountOf).join(", ") }))),
  };
}

/**
 * Run a write of the desk and redraw, showing a refusal's words.
 * @param {CarriageSheet} sheet
 * @param {Promise<object | undefined>} work
 * @param {string} [done] the line shown when it lands
 */
export async function report(sheet, work, done = "") {
  const answer = /** @type {{error?: string} | undefined} */ (await work);
  if (!answer) return;
  if (answer.error) {
    const text = refusalText(answer.error, answer);
    if (text) notifyGuidance("warn", text);
    return;
  }
  if (done) ui.notifications.info(done);
  sheet.render();
}

/**
 * The facts of a new plan this world can tell: a market in range of trade, and a trip there lately.
 * @param {Place} place
 * @param {Trip} trip
 * @param {Holder} trader
 * @returns {string[]}
 */
function knownFlags(place, trip, trader) {
  const range = rangeOfTradeFor(place.system.marketClass ?? "");
  const { road, river, sea } = trip.miles;
  const water = river + sea;
  const inRange = range !== null && road + water > 0 && road <= range.road && water <= range.water;
  const recent = proofOf(/** @type {never} */ (place), trip, /** @type {never} */ (trader)) === "trip";
  return [...(inRange ? ["inRange"] : []), ...(recent ? ["recent"] : [])];
}

/**
 * The trip a trader most likely announces next: back the way of the last one delivered here, the last one
 * announced from here again, or to the other end of a steady trade route.
 * @param {Place} place
 * @param {Holder} trader
 * @returns {{trip: Partial<Trip>, line: string} | null}
 */
function nextTrip(place, trader) {
  const mine = (/** @type {Place} */ from) => tripsOf(from).filter(({ actorUuid, charterSt }) => actorUuid === trader.uuid && charterSt === 0);
  const back = markets().filter(({ uuid }) => uuid !== place.uuid).flatMap((from) => mine(from).filter(({ status, destinationUuid }) => status === "delivered" && destinationUuid === place.uuid)
    .map((trip) => ({ ...trip, destinationUuid: from.uuid, destination: from.name, destClass: from.system.marketClass })));
  const last = [...mine(place).filter(({ destinationUuid }) => destinationUuid), ...back].toSorted((a, b) => b.departTime - a.departTime)[0];
  if (last) {
    const { destinationUuid, destination, destClass, miles, flags, hardHexes, adjust } = last;
    return { trip: { destinationUuid, destination, destClass, miles, flags: flags.filter((flag) => flag !== "recent"), hardHexes, adjust }, line: loc("carriage.nextLast", { destination }) };
  }
  const end = routeItems(/** @type {never} */ (trader)).filter(({ system }) => system.markets.includes(place.uuid)).flatMap(({ system }) => system.markets).find((uuid) => uuid !== place.uuid);
  const market = markets().find(({ uuid }) => uuid === end);
  return market ? { trip: { destinationUuid: market.uuid, destination: market.name, destClass: market.system.marketClass, flags: [] }, line: loc("carriage.nextRoute", { destination: market.name }) } : null;
}

/**
 * The miles to a market of the world where a form was left with none.
 * @param {Place} place
 * @param {Place | undefined} market
 * @param {import("../engine/carriage.mjs").Trip["miles"]} miles
 * @returns {import("../engine/carriage.mjs").Trip["miles"]}
 */
function milesTo(place, market, miles) {
  const far = market && WAYS.every((way) => miles[way] === 0) ? suggestedMiles(place, market) : null;
  return far ? { ...miles, [far.water ? "sea" : "road"]: far.miles } : miles;
}

/**
 * The plan a form was answered with. A market of the world gives its own name, class and miles where none was typed.
 * @param {Place} place
 * @param {PlanForm} data
 * @returns {Partial<Trip> & {destination: string, daysAway: number}}
 */
function planFrom(place, data) {
  const market = markets().find(({ uuid }) => uuid === data.destinationUuid);
  const named = data.destination?.trim() ?? "";
  const cls = Number(data.destClass) || market?.system.marketClass;
  return {
    destinationUuid: market?.uuid ?? "",
    destination: named === "" ? market?.name ?? "" : named,
    destClass: cls ?? null,
    miles: milesTo(place, market, { road: Number(data.miles?.road), river: Number(data.miles?.river), sea: Number(data.miles?.sea) }),
    flags: PLAN_FLAGS.filter((flag) => data.flags?.[flag]),
    hardHexes: Math.trunc(Number(data.hardHexes)),
    adjust: Math.trunc(Number(data.adjust)),
    charterSt: Math.trunc(Number(data.charterSt)),
    charterBack: Boolean(data.charterBack),
    daysAway: Number(data.daysAway),
  };
}

/**
 * Ask for a trip's plan, filled in from the trip it most likely repeats, and announce or change it.
 * @param {CarriageSheet} sheet
 * @param {Holder} trader
 * @param {Trip} [trip] the one being changed
 * @param {Partial<Trip> | null} [seed] where a new one goes, when that is known already
 */
async function plan(sheet, trader, trip, seed = null) {
  const place = sheet.actor;
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["rangeOfTrade"]).load();
  const next = trip || seed ? null : nextTrip(place, trader);
  const shown = trip ?? seed ?? next?.trip;
  const bound = markets().find(({ uuid }) => uuid === shown?.destinationUuid);
  const miles = milesTo(place, bound, shown?.miles ?? { road: 0, river: 0, sea: 0 });
  const data = /** @type {PlanForm | null} */ (
    await askMarketForm({
      title: loc(trip ? "carriage.editTitle" : "carriage.planTitle", { market: place.name }),
      template: `modules/${MODULE_ID}/templates/markets/carriage-plan.hbs`,
      context: {
        trip: shown,
        isNew: !trip,
        next: next?.line ?? "",
        markets: markets().filter(({ uuid }) => uuid !== place.uuid).map((market) => ({ uuid: market.uuid, name: market.name, miles: suggestedMiles(place, market)?.miles ?? 0, selected: market.uuid === shown?.destinationUuid })),
        daysAway: trip ? Math.max(0, daysUntil(trip.departTime)) : "",
        ways: WAYS.map((way) => ({ way, label: loc(`carriage.way.${way}`), value: miles[way] })),
        flags: PLAN_FLAGS.map((flag) => ({ flag, label: loc(`carriage.part.${flag}`), on: shown?.flags?.includes(flag) ?? false })),
        cite: citeOf("mercantile", "carriageImpactProse"),
      },
      label: loc(trip ? "carriage.save" : "carriage.announce"),
      icon: "fas fa-route",
      size: "form",
      why: () => awayRule(place, trader.uuid),
    })
  );
  if (!data) return;
  const answered = planFrom(place, data);
  if (!trip) answered.flags = [...new Set([...(answered.flags ?? []), ...knownFlags(place, /** @type {Trip} */ (answered), trader)])];
  await report(sheet, performCarriage(place, "plan", { actorUuid: trader.uuid, trip: { ...answered, id: trip?.id ?? "" }, resolutionId: foundry.utils.randomID(), ...passedBy(data) }), trip ? "" : loc("carriage.announced"));
}

/** @type {(sheet: CarriageSheet, trader: Holder, to: Partial<Trip>) => Promise<void>} Announce a new trip to a market already picked. */
export const planCarriage = (sheet, trader, to) => plan(sheet, trader, undefined, to);

/**
 * Ask how much of an offer is taken and where it goes, and take it.
 * @param {CarriageSheet} sheet
 * @param {Trip} trip
 * @param {Offer} offer
 * @param {Hold[]} holds
 */
async function take(sheet, trip, offer, holds) {
  const { amount, kind } = offer;
  const data = /** @type {{amount?: number, feeGp?: string, holdUuid?: string, foodDays?: number, passes?: boolean} | null} */ (
    await askMarketForm({
      title: loc("carriage.takeTitle", { destination: trip.destination }),
      template: `modules/${MODULE_ID}/templates/markets/carriage-take.hbs`,
      context: {
        holds,
        amount,
        label: loc(`carriage.kind.${kind}`),
        summary: loc("carriage.takeSummary", { all: amountOf(offer), stones: loadStones(offer, amount), fee: offerFeeCp(trip, offer, amount) / CP_PER_GP, paid: upFrontCp(offerFeeCp(trip, offer, amount)) / CP_PER_GP }),
        rations: kind === "travellers" ? rationsLine(amount) : "",
        cite: citeOf("mercantile", "carriageTermsProse"),
        mayEdit: mayEditThrows(game.user),
      },
      label: loc("carriage.take"),
      icon: "fas fa-wagon-covered acks-extras-gi--old-wagon",
      why: (asked) => awayRule(sheet.actor, trip.actorUuid) ?? (Number(asked["amount"]) > amount ? err("tooMuchOffered", { remaining: amount }) : null),
    })
  );
  if (!data) return;
  await report(sheet, performCarriage(sheet.actor, "take", { tripId: trip.id, offerId: offer.id, amount: Number(data.amount), feeGp: data.feeGp ? Number(data.feeGp) : null, holdUuid: data.holdUuid ?? "", foodDays: Math.max(0, data.foodDays ?? 0), passes: data.passes }));
}

/**
 * Deliver a trip for what it is owed, or for the sum typed on a right click.
 * @param {CarriageSheet} sheet
 * @param {Place} from the market the trip was announced at
 * @param {string} tripId
 * @param {Event} event
 */
async function deliver(sheet, from, tripId, event) {
  const trip = tripsOf(from).find(({ id }) => id === tripId);
  if (!trip) return;
  const typed = asksBoard(event) && mayEditThrows(game.user)
    ? await askOne({ title: loc("carriage.deliverTitle", { destination: trip.destination }), label: loc("carriage.restLabel"), type: "number", value: owedCp(trip) / CP_PER_GP, attrs: { min: 0, step: "any" }, okLabel: loc("carriage.deliver") })
    : "";
  if (typed === null) return;
  await report(sheet, performCarriage(from, "deliver", { tripId, restGp: typedOver(typed), ...passOf(event) }));
}

/**
 * Roll the contract of carriage as it stands, or open its page on a right click.
 * @param {CarriageSheet} sheet
 * @param {Holder} trader
 * @param {{tripId: string, offerId: string, passes?: boolean}} offer
 * @param {boolean} board
 */
async function contract(sheet, trader, offer, board) {
  const page = contractPage(sheet.actor, offer);
  const api = /** @type {{influence?: {open: (actor: Holder, page: object) => unknown, roll: (actor: Holder, page: object) => Promise<unknown>}}} */ (/** @type {unknown} */ (Reflect.get(globalThis, "acksExtras"))).influence;
  if (!page) {
    await report(sheet, Promise.resolve(printedError("carriageContractProse")));
    return;
  }
  await (board ? api?.open(trader, page) : api?.roll(trader, page));
}

/**
 * Wire the view after a render.
 * @param {CarriageSheet} sheet
 * @param {Holder | null} trader
 * @param {Hold[]} holds where a load may go
 */
export function bindCarriage(sheet, trader, holds) {
  const desk = sheet.element.querySelector("[data-venture-desk]");
  if (!desk || !trader) return;
  for (const bar of /** @type {NodeListOf<HTMLElement>} */ (desk.querySelectorAll("[data-hold-fill]"))) bar.style.setProperty("--acks-extras-fill", `${bar.dataset["holdFill"]}%`);
  const place = sheet.actor;
  /** @type {Record<string, (at: {trip: Trip | undefined, offer: Offer | undefined, data: DOMStringMap, board: boolean, event: Event}) => Promise<unknown> | undefined>} */
  const acts = {
    plan: ({ trip }) => plan(sheet, trader, trip),
    ask: async ({ trip, data, board, event }) => {
      const use = board && trip ? await askDay(place, trader, { tripId: trip.id }) : {};
      if (use) await report(sheet, postDay(/** @type {never} */ (place), { kind: data["kind"], tripId: trip?.id, actorUuid: trader.uuid, resolutionId: foundry.utils.randomID(), ...use, ...passOf(event) }), loc("ventures.posted"));
    },
    contract: ({ trip, offer, board, event }) => trip && offer && contract(sheet, trader, { tripId: trip.id, offerId: offer.id, ...passOf(event) }, board),
    answer: ({ trip, offer, data, event }) => report(sheet, performCarriage(place, "answer", { tripId: trip?.id, offerId: offer?.id, yes: data["yes"] === "1", ...passOf(event) })),
    take: ({ trip, offer }) => trip && offer && take(sheet, trip, offer, holds),
    deliver: ({ data, event }) => {
      const from = markets().find(({ uuid }) => uuid === (data["from"] ?? place.uuid));
      return from && deliver(sheet, from, data["trip"] ?? "", event);
    },
    drop: ({ trip, event }) => report(sheet, performCarriage(place, "drop", { tripId: trip?.id, ...passOf(event) })),
  };
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (desk.querySelectorAll("[data-carriage]"))) {
    const { dataset } = button;
    const act = dataset["carriage"] ?? "";
    onPress(button, (event) => {
      const trip = tripsOf(place).find(({ id }) => id === dataset["trip"]);
      const work = acts[act]?.({ trip, offer: trip?.offers.find(({ id }) => id === dataset["offer"]), data: dataset, board: asksBoard(event), event });
      work?.catch((/** @type {unknown} */ error) => {
        console.error(`${MODULE_ID} | a carriage act failed`, error);
      });
    }, ["ask", "contract", "deliver"].includes(act));
  }
}
