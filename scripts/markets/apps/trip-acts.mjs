// @ts-check
/**
 * What the presses, drops and fields of a caravan's trip pages do. Each answers
 * the engine's own answer, `{error}` where it was refused, for the window to say.
 */
import { actorSocket } from "../../lib/actor-socket.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { deliverDrop } from "../../lib/bundles.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { passOf } from "../../lib/greyed.mjs";
import { askBoard, asksBoard } from "../../lib/throw-dialog.mjs";
import { handOver } from "../../lib/storage.mjs";
import { openAtTab } from "../../lib/open-at-tab.mjs";
import { attach } from "../../lib/attachment.mjs";
import { actorOfUuid, makeLoc, numOrNull } from "../../lib/util.mjs";
import { PARTY_TYPE } from "../../lib/formation-kind.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { routeActorDrop } from "../../vehicles/drop-dialog.mjs";
import { LANG, MODULE_ID } from "../constants.mjs";
import { marketSets } from "../rules.mjs";
import { tenth } from "../rules/caravan-trip.mjs";
import { performCarriage } from "../engine/carriage.mjs";
import { formation } from "../engine/caravan-party.mjs";
import { changeDay, clockPassed, moveByHand, nextDay } from "../engine/caravan-day.mjs";
import { carriageOn, partiesSeen, performCaravan, traderOf } from "../engine/caravan-trips.mjs";
import { LEAVE_SWITCH, leavingsAt } from "../engine/setting-out.mjs";
import { askFigures, typedOver } from "./figures-form.mjs";
import { planCarriage } from "./carriage-desk.mjs";
import { dueOn, roomiest, tripBoard } from "./trip-pages.mjs";

/**
 * @typedef {import("./trip-pages.mjs").Trip} Trip
 * @typedef {import("../engine/caravan-trips.mjs").Answer} Answer
 * @typedef {import("../engine/caravan-party.mjs").Being} Being
 * @typedef {import("../../lib/document-socket.mjs").Socket} Socket
 * @typedef {Being & {documentName?: string, parent?: unknown}} Dropped
 */

const TRIP_PREFIX = `${LANG}.trip`;
const loc = makeLoc(TRIP_PREFIX);
const STONE_PARTS = 6;
const CP_PER_GP = 100;

const uuidOf = (/** @type {Trip} */ { caravan }) => caravan.actor.uuid;
const change = (/** @type {Trip} */ trip, /** @type {NonNullable<Parameters<typeof performCaravan>[0]["change"]>} */ changes) => performCaravan({ partyUuid: uuidOf(trip), act: "change", change: changes });

/** @type {(uuid: string) => {actor: Being, party: import("../engine/caravan-party.mjs").Party} | null} the party an actor is, or marches with */
function partyFor(uuid) {
  return partiesSeen().find(({ actor, party }) => actor.uuid === uuid || formation.realMembers(party).some((member) => formation.getMemberActor(member)?.uuid === uuid)) ?? null;
}

/**
 * The caravan's socket on a route: a party, or anyone of it, dropped here goes on the trip.
 * @param {string} routeId
 * @param {Trip | null} trip
 * @param {(uuid: string, answer: Answer) => unknown} done told which caravan is open now
 * @returns {Socket}
 */
export function caravanSocket(routeId, trip, done) {
  return {
    takes: (doc) => partyFor(doc.uuid) !== null, refusal: loc("notAParty"),
    choices: () => partiesSeen().filter(({ party }) => game.user.isGM || formation.userOwnsMember(party, game.user)).map(({ actor, party }) => ({ uuid: actor.uuid, name: party.name, img: actor.img })),
    write: async (uuid) => {
      if (!uuid) return done("", trip ? await performCaravan({ partyUuid: uuidOf(trip), act: "drop" }) : {});
      const held = partiesSeen().find(({ actor }) => actor.uuid === partyFor(uuid)?.actor.uuid);
      if (!held) return undefined;
      // A party already on this route is only brought to the front.
      return done(held.actor.uuid, held.trip?.routeId === routeId ? {} : await performCaravan({ partyUuid: held.actor.uuid, act: "plan", routeId }));
    },
  };
}

/** Bring a wagon, a beast or a person into the caravan; one dropped with wagons there is asked for a place aboard. */
export const moverSocket = (/** @type {Trip} */ trip, /** @type {() => unknown} */ done) => /** @type {Socket} */ (actorSocket({
  takes: (doc) => /** @type {Dropped} */ (/** @type {unknown} */ (doc)).documentName === "Actor" && /** @type {Dropped} */ (/** @type {unknown} */ (doc)).type !== PARTY_TYPE, refusal: loc("notAMover"), types: ["character", "monster", VEHICLE_TYPE],
  write: async (uuid) => {
    const actor = /** @type {Being | null} */ (/** @type {unknown} */ (actorOfUuid(uuid)));
    if (actor) await formation.requestBringIn(trip.caravan.party, actor);
    const wagon = actor && actor.type !== VEHICLE_TYPE ? roomiest(trip) : null;
    if (actor && wagon) {
      const pick = /** @type {{role: string, station: string | null, kind: string | null} | null} */ (await routeActorDrop(/** @type {never} */ (wagon), /** @type {never} */ (actor)));
      if (pick) await attach(/** @type {never} */ (actor), /** @type {never} */ (wagon), pick.role, { station: pick.station, kind: pick.kind });
    }
    return done();
  },
}));

/** Load goods onto the wagon with the most room: moved off whoever carries them, new where nobody does. */
export const cargoSocket = (/** @type {Trip} */ trip, /** @type {() => unknown} */ done) => /** @type {Socket} */ ({
  takes: (doc) => /** @type {Dropped} */ (/** @type {unknown} */ (doc)).documentName === "Item" && roomiest(trip) !== null, refusal: loc("notGoods"),
  write: async (_uuid, doc) => {
    const [item, wagon] = [/** @type {Dropped} */ (/** @type {unknown} */ (doc)), /** @type {never} */ (roomiest(trip))];
    if (item.parent instanceof Actor) await handOver(/** @type {never} */ (item.parent), wagon, /** @type {never} */ ([{ id: item.id }]));
    else await deliverDrop(wagon, /** @type {never} */ (item));
    return done();
  },
});

/** Who trades for the caravan: one of its own people. */
export const traderSocket = (/** @type {Trip} */ trip, /** @type {(answer: Answer) => unknown} */ done) => /** @type {Socket} */ (actorSocket({
  types: ["character"], refusal: loc("notInCaravan"),
  takes: (doc) => partyFor(/** @type {Dropped} */ (/** @type {unknown} */ (doc)).uuid)?.actor.uuid === uuidOf(trip), fits: (actor) => partyFor(/** @type {string} */ (actor.uuid))?.actor.uuid === uuidOf(trip),
  write: async (uuid) => done(await change(trip, { trader: uuid })),
}));

/** Write the stone a load weighs: a trade good by its count, a load carried for others by its weight. */
async function weigh(/** @type {string} */ key, /** @type {number} */ stones) {
  const [holder = "", id = ""] = key.split("|", 2);
  const item = /** @type {Being | null} */ (/** @type {unknown} */ (actorOfUuid(holder)))?.items.get(id);
  const { merchandise = false } = /** @type {{merchandise?: boolean}} */ (item?.flags["acks-extras"]?.["markets"] ?? {});
  await item?.update(merchandise ? { "system.quantity": Math.round(stones) } : { "system.weight6": Math.round(stones * STONE_PARTS) });
}

/** @type {(raw: string | null) => number | null} a figure typed, never under nothing; null where the field is empty */
const figureOf = (raw) => {
  const n = /** @type {number | null} */ (numOrNull(raw));
  return n === null ? null : Math.max(0, n);
};

/**
 * The writers of the trip pages' fields, each told what was typed, null for the worked figure again.
 * @param {Trip} trip
 * @param {{raw: string, key: string}} typed
 * @returns {Record<string, () => Promise<Answer | undefined | void>>}
 */
export function tripWriters(trip, { raw, key }) {
  const value = figureOf(raw);
  const kind = (/** @type {object} */ said) => change(trip, { kind: { key, ...said } });
  // A pace of nothing would never arrive, so it reads as the worked one.
  const pace = value === 0 ? null : value;
  return {
    pace: () => change(trip, { pace }),
    moverPace: () => change(trip, { mover: { uuid: key, miles: pace } }),
    kindGround: () => kind({ ground: raw || null }),
    kindRoad: () => kind({ road: raw || null }),
    kindMiles: () => kind({ miles: value }),
    kindPace: () => kind({ perDay: pace }),
    dayKind: async () => {
      await formation.setDayKind(trip.caravan.party.id, raw, { override: true });
    },
    dayMiles: () => changeDay(uuidOf(trip), { at: Number(key), miles: value ?? 0 }),
    dayNote: () => changeDay(uuidOf(trip), { at: Number(key), note: raw }),
    aboard: () => (value === null ? Promise.resolve() : weigh(key, value)),
  };
}

/** Put the caravan at a stage of its trip by hand. */
export const setStage = (/** @type {Trip} */ trip, /** @type {string} */ stage) => change(trip, { stage: /** @type {import("../engine/caravan-trips.mjs").Stage} */ (stage) });

/** Turn the trip round: one under way goes back the miles it came, with its log. */
export const swapEnds = (/** @type {Trip} */ trip) => change(trip, { from: trip.ends[1].uuid });

/**
 * The Judge's board over leaving the market set out from: who leaves, and what their stay costs, for each visit there.
 * @param {Trip} trip
 * @returns {Promise<import("../engine/setting-out.mjs").Typed[] | null>} null when the caravan stays
 */
async function askLeaving({ caravan: { party }, ends: [from] }) {
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["venture"]).load();
  const visits = leavingsAt(from, party);
  if (!visits.length) return [];
  const answers = await askFigures({
    title: loc("leaveBoard", { market: from.name }), label: loc("setOut"), icon: "fa-solid fa-play",
    hint: visits.map(({ days, visit, queued }) => loc("stayHint", { days, gp: gpText(visit.stayCpPerDay / CP_PER_GP), queued: queued.join("; ") || "—" })).join(" "),
    fields: visits.flatMap(({ leavers, payer, cp }, at) => [
      { name: `leave${at}`, label: loc("leaves", { names: leavers.map(({ name }) => name).join(", ") }), check: true, value: "1" },
      { name: `stay${at}`, label: loc("staySum", { name: payer.name }), type: "number", min: 0, value: cp / CP_PER_GP },
    ]),
  });
  return answers && visits.map(({ key, cp }, at) => {
    const stayGp = typedOver(answers[`stay${at}`]);
    return { key, goes: Boolean(answers[`leave${at}`]), stayGp: stayGp === cp / CP_PER_GP ? null : stayGp };
  });
}

/** Set out: the trip is under way, and who goes leaves the market. The Judge's right click opens the board of that. */
export async function setOut(/** @type {Trip} */ trip, /** @type {Event} */ event) {
  const asks = asksBoard(event) && game.user.isGM && automationOn(LEAVE_SWITCH) && trip.caravan.trip.stage === "planning";
  const leave = asks ? await askLeaving(trip) : [];
  return leave ? performCaravan({ partyUuid: uuidOf(trip), act: "setOut", leave }) : {};
}

/**
 * Open the last market where its gate is paid, as the caravan's own trader where this seat may act for them.
 * @param {Trip} trip
 */
export async function openGate({ caravan: { party, trip }, ends: [from, to] }) {
  const { sheet } = /** @type {{sheet: import("../../lib/open-at-tab.mjs").TabbedWindow & {_ventureDrafts?: Map<string, unknown>}}} */ (/** @type {unknown} */ (to));
  const trader = traderOf(party, trip, from);
  if (trader && automationOn("marketsFillGate") && actingActors().some(({ uuid }) => uuid === trader.uuid)) {
    const { settings } = /** @type {{settings: {set: (scope: string, key: string, value: string) => Promise<unknown>}}} */ (/** @type {unknown} */ (game));
    await settings.set(MODULE_ID, "marketsActingTrader", trader.uuid);
    sheet._ventureDrafts?.delete(trader.uuid);
  }
  await openAtTab(sheet, "ventures");
}

/** Take a wagon, mount or walker out of the caravan, with everyone it carries. */
export async function takeOut(/** @type {Trip} */ { caravan: { party }, journey }, /** @type {string} */ uuid) {
  for (const { id } of journey.movers.find(({ actor }) => actor.uuid === uuid)?.members ?? []) await formation.requestTakeOut(formation.getFormation(party.id) ?? party, id);
}

/** @type {(trip: Trip, event: Event) => Promise<Answer>} Walk the next day, or open its board on a right click. */
export async function walkOn(trip, event) {
  if (!asksBoard(event)) return nextDay(uuidOf(trip));
  const said = /** @type {{miles: number | null, throws: boolean, clock: boolean} | null} */ (await askBoard({
    title: loc("dayBoard", { name: trip.caravan.party.name }), content: await tripBoard("day", { miles: "", hint: loc("dayHint"), throws: true, clock: !clockPassed(trip.caravan) }),
    read: (valueOf) => ({ miles: figureOf(valueOf("miles")), throws: Boolean(valueOf("throws")), clock: Boolean(valueOf("clock")) }),
    once: { icon: "fa-solid fa-dice", label: loc("nextDay"), class: "acks-btn--roll" },
  }));
  // The board is the Judge's own word, so it goes on where a press stops.
  return said ? nextDay(uuidOf(trip), { ...said, past: true }) : {};
}

/** Ask how far along its way the caravan stands, and put it there. */
export async function placeByHand(/** @type {Trip} */ trip) {
  const said = /** @type {number | null} */ (await askBoard({
    title: loc("moveTitle", { name: trip.caravan.party.name }), content: await tripBoard("move", { miles: tenth(trip.journey.done), hint: loc("moveHint", { market: trip.ends[0].name, miles: tenth(trip.journey.whole) }) }),
    read: (valueOf) => figureOf(valueOf("miles")), once: { icon: "fa-solid fa-hand", label: loc("move") },
  }));
  return said === null ? {} : moveByHand(uuidOf(trip), said);
}

/** Open the first market's Carriage view, with a trip to the last announced there where none is. */
export async function findCargo(/** @type {Trip} */ { caravan: { party, trip }, ends: [from, to], route }) {
  const trader = traderOf(party, trip, from);
  const { sheet } = /** @type {{sheet: Parameters<typeof planCarriage>[0] & import("../../lib/open-at-tab.mjs").TabbedWindow & {_ventureView?: string}}} */ (/** @type {unknown} */ (from));
  if (trader && !carriageOn(party, [from, to]).length) await planCarriage(sheet, /** @type {never} */ (trader), { destinationUuid: to.uuid, destination: to.name, destClass: to.system.marketClass ?? null, miles: { road: route.water ? 0 : route.miles, river: 0, sea: route.water ? route.miles : 0 } });
  sheet._ventureView = "carriage";
  await openAtTab(sheet, "ventures");
}

/**
 * Unload and settle: every carriage aboard for the last market is delivered, for the rest of its fee.
 * @param {Trip} trip
 * @param {Record<string, number>} rests the rest of a fee as typed over, by its carriage
 * @param {Event} event the Judge's right click goes past what refuses a delivery
 * @returns {Promise<Answer>}
 */
export async function settle(trip, rests, event) {
  for (const { id } of dueOn(trip)) {
    const answer = /** @type {Answer | undefined} */ (await performCarriage(/** @type {never} */ (trip.ends[0]), "deliver", { tripId: id, restGp: rests[id] ?? null, ...passOf(event) }));
    if (answer?.error) return answer;
  }
  return trip.caravan.trip.stage === "arrived" ? {} : setStage(trip, "arrived");
}
