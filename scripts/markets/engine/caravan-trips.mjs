// @ts-check
/**
 * A travel party's trip along a trade route: the record on its party actor,
 * the ground the way crosses, the miles a day its people and wagons make there
 * (RR p. 272, p. 153), and the one writer of the record. One party has one trip
 * at a time; an arrived one stays until the next is planned.
 */
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { canEnter, heldToRoad } from "../../vehicles/vehicle-speed.mjs";
import { keyedLanes } from "../../lib/lanes.mjs";
import { judgeDeclares, registerHandler, relayToGM, requesterOf } from "../../lib/sockets.mjs";
import { COUNTRY_DEFAULTS } from "../../formation/travel-state.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { MODULE_ID } from "../constants.mjs";
import { editedStretches, kindsOf, tenth, wayMiles } from "../rules/caravan-trip.mjs";
import { onCurrent, passageOf } from "../rules/route-way.mjs";
import { mayRoute } from "./steady-routes.mjs";
import { tripsOf } from "./carriage.mjs";
import { formationSets } from "../../formation/rules.mjs";
import { marketSets } from "../rules.mjs";
import { caravanOf, peopleOf, TRIP_FLAG } from "./caravan-company.mjs";
import { formation } from "./caravan-party.mjs";
import { LEAVE_SWITCH, leaveBehind } from "./setting-out.mjs";
import { holdRoute, tradeRoutes } from "./trade-routes.mjs";
import { groundsFrom } from "./route-grounds.mjs";
import { currentShift, draftOf, safeFeet } from "./way-figures.mjs";

/**
 * @typedef {import("../rules/caravan-trip.mjs").KindEdit} KindEdit
 * @typedef {import("../rules/caravan-trip.mjs").Paced} Paced
 * @typedef {import("./trade-routes.mjs").Route} Route
 * @typedef {import("./trade-routes.mjs").Place} Place
 * @typedef {import("./caravan-party.mjs").Party} Party
 * @typedef {import("./caravan-party.mjs").PartyActor} PartyActor
 * @typedef {import("./caravan-party.mjs").Being} Being
 * @typedef {import("./caravan-party.mjs").Member} Member
 * @typedef {"planning" | "underway" | "arrived"} Stage
 * @typedef {{day: number, miles: number, note: string}} TripDay `day` is the party's own count of its journey days
 * @typedef {{id: string, routeId: string, from: string, stage: Stage, trader: string, pace: number | null, paces: {uuid: string, miles: number}[], kinds: KindEdit[], days: TripDay[], used: number, start: number, turned: number, clock: {at: number, day: number} | null}} CaravanTrip `used` is the part of the open day already walked; `start` the miles along its way the caravan stood at when it last turned round, and `turned` how many days its log held then; `clock` the world's time when the party had made `day` days of its journey
 * @typedef {{actor: PartyActor, party: Party, trip: CaravanTrip}} Caravan
 * @typedef {{actor: Being, vehicle: boolean, members: Being[], seats: Member[], down: boolean, worked: number | null, typed: number | null}} Mover one wagon, mount or walker of the party, with the members it carries; `down` one the others bear, who sets no pace
 * @typedef {import("./route-grounds.mjs").RouteWay} Way
 * @typedef {{ok?: true, error?: string, from?: string, to?: string, wagon?: string, ground?: string}} Answer
 */

export const STAGES = /** @type {const} */ (["planning", "underway", "arrived"]);

/** What a trip holds before anybody has walked or typed anything. */
const FRESH = Object.freeze({ trader: "", pace: null, used: 0, start: 0, turned: 0, clock: null });

/** @type {(actor: {getFlag: (scope: string, key: string) => unknown} | null | undefined) => CaravanTrip | null} */
export function tripOf(actor) {
  const held = /** @type {CaravanTrip | undefined} */ (actor?.getFlag(MODULE_ID, TRIP_FLAG));
  return held?.routeId ? { ...FRESH, ...foundry.utils.deepClone(held) } : null;
}

const parties = () => Object.values(formation.getFormations());

/** Whether a seat may see a party's trip: the Judge, one of its own, or one who may look at the party. */
const seen = (/** @type {Party} */ party, /** @type {PartyActor} */ actor) => game.user.isGM || formation.userOwnsMember(party, game.user) || actor.testUserPermission(game.user, "OBSERVER");

/**
 * Every party of the world this seat may see, with the trip it is on, if any.
 * @returns {{actor: PartyActor, party: Party, trip: CaravanTrip | null}[]}
 */
export const partiesSeen = () => parties().flatMap((party) => {
  const actor = formation.getPartyActor(party);
  return actor && seen(party, actor) ? [{ actor, party, trip: tripOf(actor) }] : [];
});

/** @type {(routeId: string) => Caravan[]} the parties this seat may see on one route, those under way first */
export function caravansOn(routeId) {
  const order = (/** @type {Caravan} */ { trip }) => ["underway", "planning", "arrived"].indexOf(trip.stage);
  return partiesSeen().flatMap(({ trip, ...held }) => (trip?.routeId === routeId ? [{ ...held, trip }] : [])).sort((a, b) => order(a) - order(b));
}

/** @type {(route: Route, trip: Pick<CaravanTrip, "from">) => [Place, Place] | null} the markets a trip goes from and to */
export function endsOf({ owner, other }, { from }) {
  if (!other) return null;
  return other.uuid === from ? [other, owner] : [owner, other];
}

/** A party as it would march on some ground today, its own weather kept: at the march's pace unless told another. */
const onGround = (/** @type {Party} */ party, /** @type {string} */ ground, /** @type {string} */ road, kind = "march") => /** @type {Party} */ ({
  ...party, travel: { ...party.travel, override: { ...party.travel?.override, ground, road }, day: { ...formation.travelOf(party).day, kind } },
});
const onOpen = (/** @type {Party} */ party, kind = "march") => onGround(party, COUNTRY_DEFAULTS.ground, COUNTRY_DEFAULTS.road, kind);

/** @type {(party: Party, feet: number | null, driving?: boolean) => number | null} the miles a day a pace in feet makes, a skilled driver's where it is told; null where the book's figures are not imported or the automation is off */
const milesADay = (party, feet, driving = false) => (feet === null || !automationOn("marketsCaravanDays") ? null : formation.travelReadout(party, feet, { zoneIds: [], driving }).milesPerDay ?? null);

const SOME_FEET = 100;
/** @type {(party: Party) => {rests: boolean, hours: number | null, share: number}} how the party spends today: whether it stays in camp, the hours it marches, and how much of a usual day's miles they make */
export function todayOf(party) {
  const { kind } = formation.travelOf(party).day;
  if (formation.dayKinds[kind]?.travels === false) return { rests: true, hours: null, share: 0 };
  const read = (/** @type {string} */ as) => formation.travelReadout(onOpen(party, as), SOME_FEET, { zoneIds: [] });
  const [today, usual] = [read(kind), read("march")];
  return { rests: false, hours: today.budget?.hours ?? null, share: today.milesPerDay && usual.milesPerDay ? today.milesPerDay / usual.milesPerDay : 1 };
}

/** @type {(actor: Being) => Being} what carries a member of a party, or the member where nothing does */
export function moverOf(actor) {
  const root = formation.rootCarrierOf(actor);
  return root && !formation.isEngine(root) ? root : actor;
}

/** @type {(party: Party, mover: Pick<Mover, "actor" | "vehicle" | "members" | "seats">) => number | null} a mover's own pace, in feet */
const feetOf = (party, { actor, vehicle, members: [person], seats: [seat] }) => (seat && actor === person && !vehicle ? formation.memberPace(party, seat) : formation.carrierSpeedFor(actor, party));

/**
 * The miles a day one mover makes on some ground: its own beasts and driver, the ground's multiplier and then the
 * road's, a vehicle held to what the road allows (RR p. 272, p. 150). What was typed for it carries in proportion.
 * @param {Party} on the party on that ground
 * @param {Mover} mover
 * @param {{ground: string, road: string}} where
 * @returns {number | null}
 */
function madeOn(on, mover, { ground, road }) {
  const { typed, worked, vehicle, actor } = mover;
  if (!worked) return typed ?? worked;
  const feet = feetOf(on, mover);
  // Only its own beasts say how sure its footing is.
  const alone = { ...on, members: mover.seats };
  const driving = vehicle && formation.reinsOf(actor).driving;
  let made = milesADay(alone, feet, driving);
  if (vehicle && made !== null && road !== "none") made = heldToRoad(road, { on: made, off: milesADay(onGround(alone, ground, "none"), feet, driving) ?? made });
  return made === null || typed === null ? made : made * typed / worked;
}

/**
 * What moves in a party, each wagon and mount once with those it carries, and the miles it makes a day on open ground.
 * @param {Party} party
 * @param {Pick<CaravanTrip, "paces">} trip
 * @returns {Mover[]}
 */
export function moversOf(party, { paces }) {
  const open = onOpen(party);
  /** @type {Map<string, Mover>} */
  const movers = new Map();
  for (const member of formation.realMembers(party)) {
    const person = member.left ? null : formation.getMemberActor(member);
    if (!person) continue;
    const actor = moverOf(person);
    const vehicle = actor.type === VEHICLE_TYPE;
    const mover = movers.get(actor.uuid) ?? {
      actor, vehicle, members: [], seats: [], down: actor === person && formation.isCasualty(person, member), typed: paces.find(({ uuid }) => uuid === actor.uuid)?.miles ?? null,
      worked: milesADay(open, feetOf(open, { actor, vehicle, members: [person], seats: [member] })),
    };
    mover.members.push(person);
    mover.seats.push(member);
    movers.set(actor.uuid, mover);
  }
  return [...movers.values()];
}

/** @type {(party: Party, wagon: Being, adding: number) => number | null} the miles a day a wagon makes on open ground with some stone more aboard */
export const wagonPace = (party, wagon, adding) => milesADay(onOpen(party), formation.carrierSpeedFor(wagon, onOpen(party), { adding }));

/** @type {(figures: (number | null)[]) => number | null} the least of the figures known */
const slowest = (figures) => {
  const known = figures.filter((figure) => figure !== null);
  return known.length ? Math.min(...known) : null;
};

/** @type {(movers: Mover[]) => {ship: Being, draft: number} | null} the vessel of a caravan that draws the most water, of those whose draft is known */
const deepestOf = (movers) => movers.flatMap(({ actor, vehicle }) => {
  const draft = vehicle && actor.system.kind === "sea" ? draftOf(actor) : null;
  return draft === null ? [] : [{ ship: actor, draft }];
}).sort((a, b) => b.draft - a.draft)[0] ?? null;

/**
 * A trip as it stands: its way, the ground of it with the miles made there a day, and how far along it is.
 * @param {Route} route
 * @param {Caravan} caravan
 */
export function journeyOf(route, { party, trip }) {
  const { way, stretches: read } = groundsFrom(route, trip.from);
  const movers = moversOf(party, trip);
  const open = onOpen(party);
  const afloat = route.water && formation.vesselOf(party) !== null;
  const marching = movers.filter(({ down }) => !down);
  // Someone down whom nobody bears stops the whole caravan.
  const held = !afloat && movers.length > marching.length && !formation.partySpeed(open, { dark: false });
  const least = held ? 0 : slowest(marching.map(({ worked, typed }) => typed ?? worked));
  const own = afloat && movers.every(({ typed }) => typed === null) ? milesADay(party, 0) : least;
  const pace = trip.pace ?? own;
  // A pace typed over the caravan's own carries to every ground, in the same proportion.
  const factor = own && pace !== null ? pace / own : null;
  const edited = editedStretches(read, trip.kinds);
  const runs = automationOn("marketsRiverCurrent");
  const perDay = (/** @type {import("../rules/caravan-trip.mjs").Stretch} */ { key, ground, road, current, flow = "" }) => {
    const typed = trip.kinds.find((edit) => edit.key === key);
    if (typed?.perDay != null) return typed.perDay;
    if (route.water) return onCurrent(pace, { flow, shift: runs ? currentShift(current) : null });
    if (factor === null) return pace;
    // Who is slowest changes with the ground: each is worked out on it before they are compared.
    const made = slowest(marching.map((mover) => madeOn(onGround(party, ground, road), mover, { ground, road })));
    return made === null ? null : tenth(made * factor);
  };
  const paces = new Map(kindsOf(edited).map((kind) => [kind.key, perDay(kind)]));
  const stretches = /** @type {Paced[]} */ (edited.map((stretch) => ({ ...stretch, perDay: paces.get(stretch.key) ?? null, barred: !route.water && barredOn(party, stretch).length > 0 })));
  const whole = wayMiles(stretches);
  const deepest = route.water && automationOn("marketsShipDraft") ? deepestOf(movers) : null;
  const margin = safeFeet();
  // A kind typed down to no miles keeps its row, or nothing could bring it back.
  const kinds = kindsOf(read).map((kind) => {
    const typed = trip.kinds.find(({ key }) => key === kind.key) ?? { key: kind.key };
    return { ...kind, ground: typed.ground ?? kind.ground, road: typed.road ?? kind.road, miles: typed.miles ?? kind.miles, perDay: paces.get(kind.key) ?? null, typed, passage: deepest && passageOf({ depth: kind.depth ?? null, draft: deepest.draft, safeFeet: margin }) };
  });
  const shut = kinds.some(({ passage, miles }) => miles > 0 && passage === "blocked");
  return { way, movers, worked: own, pace, kinds, stretches, whole, afloat, deepest, shut, done: Math.min(whole, trip.start + wayMiles(trip.days.slice(trip.turned))) };
}

/** @typedef {ReturnType<typeof journeyOf>} Journey */

/** @type {(party: Party, on: {ground: string, road: string}) => Being[]} the vehicles of the party that cannot cross this ground without a road */
export const barredOn = (party, { ground, road }) => [...new Set(peopleOf(party).map(moverOf))].filter(({ type, system }) => type === VEHICLE_TYPE && !canEnter(system, ground, { road: road !== "none" }).ok);

/** @type {(days: TripDay[]) => number} the days a log covers: a caravan that turned round has two rows for that one */
export const daysIn = (days) => new Set(days.map(({ day }) => day)).size;

/** @type {(way: Way) => number | null} the miles between two encounter throws on a way, by the country it sets out in */
export function throwsEvery({ scene, points: [first] }) {
  const territory = scene && first ? formation.countryAt(scene, first).territory : null;
  return formation.cadenceFor(territory ?? COUNTRY_DEFAULTS.territory, scene).miles ?? null;
}

/**
 * Who trades for the caravan: the one put in, else one of its people with cargo taken on here, with a trader's power, or the first of them.
 * @param {Party} party
 * @param {CaravanTrip} trip
 * @param {Place | null} from
 * @returns {Being | null}
 */
export function traderOf(party, trip, from) {
  const people = peopleOf(party).filter(({ type }) => type === "character");
  const announced = new Set(from ? tripsOf(from).filter(({ status }) => status === "open").map(({ actorUuid }) => actorUuid) : []);
  return people.find(({ uuid }) => uuid === trip.trader) ?? people.find(({ uuid }) => announced.has(uuid)) ?? people.find((person) => mayRoute(/** @type {never} */ (person))) ?? people[0] ?? null;
}

/** The carriage announced at a trip's first market for its last one, by the caravan's own people. */
export const carriageOn = (/** @type {Party} */ party, /** @type {[Place, Place]} */ [from, to]) => {
  const people = new Set(peopleOf(party).map(({ uuid }) => uuid));
  return tripsOf(from).filter(({ status, destinationUuid, actorUuid }) => status === "open" && destinationUuid === to.uuid && people.has(actorUuid));
};

/** @type {(route: Route, from: string) => CaravanTrip} */
const freshTrip = ({ id, owner }, from) => ({ id: foundry.utils.randomID(), routeId: id, from: from || owner.uuid, stage: "planning", ...FRESH, paces: [], kinds: [], days: [] });

/** What an owner of one of the party may change besides the Judge, while the trip is planned. */
const OWNERS = new Set(["from", "trader"]);

/** @type {(row: object) => boolean} whether a typed row still says anything over the worked figures */
const says = (row) => Object.entries(row).some(([key, value]) => key !== "key" && key !== "uuid" && value != null);

/**
 * The record with a change laid over it. Rows of a list are changed by their own key and go once they say nothing.
 * @param {CaravanTrip} trip
 * @param {Partial<CaravanTrip> & {kind?: KindEdit, mover?: {uuid: string, miles: number | null}, log?: Partial<TripDay> & {at: number}}} change
 * @returns {CaravanTrip}
 */
export function changedTrip(trip, { kind, mover, log, ...own }) {
  const next = { ...trip, ...own };
  if (kind) next.kinds = [...trip.kinds.filter(({ key }) => key !== kind.key), { ...trip.kinds.find(({ key }) => key === kind.key), ...kind }].filter(says);
  if (mover) next.paces = [...trip.paces.filter(({ uuid }) => uuid !== mover.uuid), ...(mover.miles === null ? [] : [{ uuid: mover.uuid, miles: mover.miles }])];
  if (log) next.days = trip.days.map((day, at) => (at === log.at ? { ...day, ...(log.miles === undefined ? {} : { miles: log.miles }), ...(log.note === undefined ? {} : { note: log.note }) } : day));
  // The way back crosses the same ground, so what was typed over it stays. Under way, so do the days behind it.
  if (own.from && own.from !== trip.from) Object.assign(next, trip.stage === "underway" ? { turned: trip.days.length } : { days: [], used: 0, start: 0, turned: 0, stage: "planning" });
  return next;
}

/** The queue of writes to each party's trip: each reads the trip as the write before left it. */
const trips = keyedLanes();

/** @type {(actor: PartyActor, change: (trip: CaravanTrip) => CaravanTrip) => Promise<unknown>} change a party's trip on its turn, or nothing where it has none by then */
export const rewriteTrip = (actor, change) => trips(actor.uuid, async () => {
  const trip = tripOf(actor);
  if (trip) await writeTrip(actor, change(trip));
});

/** @type {(actor: PartyActor, trip: CaravanTrip) => Promise<unknown>} */
const writeTrip = (actor, trip) => actor.setFlag(MODULE_ID, TRIP_FLAG, trip);

/** @type {(trip: CaravanTrip | null, act: string, change: object) => boolean} whether an owner who is not the Judge may do this */
function openToOwners(trip, act, change) {
  if (act === "plan") return trip?.stage !== "underway";
  if (act === "drop") return trip?.stage !== "underway";
  if (trip?.stage !== "planning") return false;
  return act === "setOut" || Object.keys(change).every((key) => OWNERS.has(key));
}

/** @type {(id: string) => Route | undefined} */
const routeBy = (id) => tradeRoutes().find((route) => route.id === id);

/** @type {(trip: CaravanTrip) => [Place, Place] | null} */
const endsOfTrip = (trip) => {
  const route = routeBy(trip.routeId);
  return route ? endsOf(route, trip) : null;
};

/**
 * The caravan a trader has come to a market in.
 * @param {{uuid: string}} trader
 * @param {{uuid: string}} market
 * @returns {{name: string, people: Being[]} | null}
 */
export function arrivedWith(trader, market) {
  const caravan = caravanOf(trader);
  if (caravan?.trip.stage !== "arrived") return null;
  const trip = tripOf(formation.getPartyActor(caravan.party));
  return trip && endsOfTrip(trip)?.[1].uuid === market.uuid ? { name: caravan.party.name, people: caravan.people } : null;
}

/** Put a party's trip on a route, unless it is under way on another. */
async function planOn(/** @type {PartyActor} */ actor, /** @type {CaravanTrip | null} */ trip, /** @type {{routeId: string, from: string}} */ { routeId, from }) {
  const route = routeBy(routeId);
  if (!route?.other) return { error: "routeIncomplete" };
  if (trip?.stage === "underway" && trip.routeId !== routeId) {
    const on = routeBy(trip.routeId);
    return { error: "caravanAway", from: on?.owner.name ?? "", to: on?.other?.name ?? "" };
  }
  await holdRoute(routeId);
  await writeTrip(actor, freshTrip(route, from));
  return /** @type {const} */ ({ ok: true });
}

/** @type {(caravan: Caravan, next: CaravanTrip) => CaravanTrip} a changed trip, which starts from where the caravan stands if it turned round on its way */
function turnedAt({ trip, ...held }, next) {
  const route = trip.stage === "underway" && next.from !== trip.from ? routeBy(trip.routeId) : null;
  if (!route) return next;
  const { whole, done } = journeyOf(route, { ...held, trip });
  return { ...next, start: tenth(whole - done) };
}

/** @type {(caravan: {actor: PartyActor, party: Party, trip: CaravanTrip | null}, asked: {act: string, change: object, requestUserId: string | null}) => string | null} why a player's word on a trip is not taken */
function ownersRefusal({ actor, party, trip }, { act, change, requestUserId }) {
  if (!formation.userOwnsMember(party, requesterOf(requestUserId))) return "tripNotYours";
  if (!openToOwners(trip, act, change)) return "tripJudge";
  const route = act === "setOut" ? trip && routeBy(trip.routeId) : undefined;
  return route && trip && journeyOf(route, { actor, party, trip }).shut ? "tooShallow" : null;
}

/** @type {(party: Party, trip: CaravanTrip, asked: Parameters<typeof leaveBehind>[2]) => ReturnType<typeof leaveBehind>} leave the market a planned trip sets out from; what refuses it refuses the trip */
async function leftMarket(party, trip, asked) {
  const market = trip.stage === "planning" && automationOn(LEAVE_SWITCH) ? endsOfTrip(trip)?.[0] : null;
  return market ? leaveBehind(market, party, asked) : null;
}

/**
 * Write a party's trip on the one seat that does: `plan` it on a route, `change` it, `setOut`, or `drop` it.
 * @param {{partyUuid: string, act: string, routeId?: string, from?: string, change?: Parameters<typeof changedTrip>[1], leave?: import("./setting-out.mjs").Typed[], requestUserId?: string | null}} asked
 * @returns {Promise<Answer>}
 */
async function writeCaravan(asked) {
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["rangeOfTrade"]).load();
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["party"]).load();
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["way"]).load();
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["venture"]).load();
  return trips(asked.partyUuid, writeNow, asked);
}

/** @type {typeof writeCaravan} `writeCaravan`, on the party's turn */
async function writeNow({ partyUuid, act, routeId = "", from = "", change = {}, leave = [], requestUserId = null }) {
  const party = parties().find((held) => formation.getPartyActor(held)?.uuid === partyUuid);
  const actor = party ? formation.getPartyActor(party) : null;
  if (!party || !actor) return { error: "noCaravan" };
  const trip = tripOf(actor);
  const error = judgeDeclares(requestUserId) ? null : ownersRefusal({ actor, party, trip }, { act, change, requestUserId });
  if (error) return { error };
  if (act === "drop") {
    await actor.unsetFlag(MODULE_ID, TRIP_FLAG);
    return { ok: true };
  }
  if (act === "plan") return planOn(actor, trip, { routeId, from });
  if (!trip) return { error: "noCaravan" };
  const kept = act === "setOut" ? await leftMarket(party, trip, { typed: leave, requestUserId }) : null;
  if (kept) return kept;
  await writeTrip(actor, act === "setOut" ? { ...trip, stage: "underway", clock: { at: game.time.worldTime, day: formation.travelOf(party).dayCount } } : turnedAt({ actor, party, trip }, changedTrip(trip, change)));
  return { ok: true };
}

registerHandler("marketsCaravan", (payload) => writeCaravan(/** @type {Parameters<typeof writeCaravan>[0]} */ (payload)));

/** @type {(asked: Omit<Parameters<typeof writeCaravan>[0], "requestUserId">) => Promise<Answer>} `writeCaravan` from any seat */
export async function performCaravan(asked) {
  const answer = /** @type {Answer & {reason?: string}} */ (await relayToGM("marketsCaravan", asked, (payload) => writeCaravan(/** @type {Parameters<typeof writeCaravan>[0]} */ (payload))));
  return answer.reason ? {} : answer;
}
