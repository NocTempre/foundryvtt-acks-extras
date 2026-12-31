// @ts-check
/**
 * What the four pages of a caravan's trip draw in the trade routes window: the
 * caravan, its load, the way ahead of it and its log. The Judge changes every
 * figure; a player whose character travels in it plans the trip and sets out.
 */
import { automationOn } from "../../lib/automations.mjs";
import { DASH } from "../../lib/figure-text.mjs";
import { socketView } from "../../lib/document-socket.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { roadSurfaceLabel } from "../../battlemap/roads.mjs";
import { ROAD_KINDS } from "../../vehicles/vehicle-speed.mjs";
import { TERRAIN } from "../../lib/vehicle-terrain.mjs";
import { ITEM_FLAG, LANG, MODULE_ID } from "../constants.mjs";
import { daysAhead, tenth, throwsShared, WATER, wayDays } from "../rules/caravan-trip.mjs";
import { STILL } from "../rules/route-way.mjs";
import { pieceOf, lineLength } from "../rules/route-line.mjs";
import { tripsOf } from "../engine/carriage.mjs";
import { formation } from "../engine/caravan-party.mjs";
import { clockPassed, comingOf, groundText, marchLeft } from "../engine/caravan-day.mjs";
import { scaleOf } from "../../lib/scale.mjs";
import { peopleOf, travellingWith } from "../engine/caravan-company.mjs";
import { merchandiseBrought } from "../engine/manifest.mjs";
import { barredOn, carriageOn, caravansOn, daysIn, endsOf, journeyOf, partiesSeen, STAGES, throwsEvery, todayOf, traderOf, wagonPace } from "../engine/caravan-trips.mjs";
import { pointOn } from "../engine/route-grounds.mjs";
import { entryQuote } from "../engine/gate.mjs";
import { LEAVE_SWITCH } from "../engine/setting-out.mjs";
import { routeHead, ROUTES_FOLDER } from "./routes-view.mjs";

/**
 * @typedef {import("./routes-view.mjs").Seat} Seat
 * @typedef {import("../engine/trade-routes.mjs").Route} Route
 * @typedef {import("../engine/caravan-trips.mjs").Caravan} Caravan
 * @typedef {import("../engine/caravan-trips.mjs").Journey} Journey
 * @typedef {import("../engine/caravan-trips.mjs").Mover} Mover
 * @typedef {import("../engine/caravan-party.mjs").Being} Being
 * @typedef {import("../engine/caravan-party.mjs").Good} Good
 * @typedef {{seat: Seat, route: Route, caravan: Caravan, journey: Journey, ends: NonNullable<ReturnType<typeof endsOf>>}} Trip a caravan on the open route, as this seat sees it
 */

/** The window's trip pages, by their tab ids. */
export const TRIP_PAGE = Object.freeze({ caravan: "caravan", load: "load", journey: "journey", log: "log" });

const TRIP_PREFIX = `${LANG}.trip`;
const loc = makeLoc(TRIP_PREFIX);
const STONE_PARTS = 6;
const CP_PER_GP = 100;
const FULL = 100;

/** @type {(n: number | null) => number | string} a figure to one place, or a dash where none is known */
const shown = (n) => (n === null ? DASH : tenth(n));

/** @type {(row: {typed: number | null | undefined, worked: number | null}) => {value: number | string, byHand: boolean}} a figure's field: what a hand typed, else the worked one */
export const field = ({ typed, worked }) => ({ value: typed ?? (worked === null ? "" : tenth(worked)), byHand: typed != null });

/** @type {(word: string) => string} a word that stands alone in its field */
const capital = (word) => word.charAt(0).toLocaleUpperCase() + word.slice(1);

/** The grounds and the roads a stretch is picked from. */
export const groundPicks = (/** @type {{ground: string, road: string}} */ { ground, road }) => ({
  grounds: Object.keys(TERRAIN).map((value) => ({ value, label: game.i18n.localize(`ACKS-VEHICLES.terrain.${value}`), on: value === ground })),
  roads: ROAD_KINDS.map((value) => ({ value, label: value === "none" ? loc("noRoad") : capital(roadSurfaceLabel(value)), on: value === road })),
});

/**
 * The caravan a route's trip pages are about: the one asked for, else the first this seat may see.
 * @param {Seat} seat
 * @param {Route} route
 * @param {string} uuid
 * @returns {Trip | null}
 */
export function tripOn(seat, route, uuid) {
  const held = caravansOn(route.id);
  const caravan = held.find(({ actor }) => actor.uuid === uuid) ?? held.at(0);
  const ends = caravan ? endsOf(route, caravan.trip) : null;
  return caravan && ends ? { seat, route, caravan, ends, journey: journeyOf(route, caravan) } : null;
}

/** @type {(caravan: Caravan) => boolean} whether this seat has a character in the caravan */
const rides = ({ party }) => formation.userOwnsMember(party, game.user);

/** @type {(trip: Trip) => boolean} whether this seat may still plan the trip */
const plans = ({ seat, caravan }) => seat.judge || (caravan.trip.stage === "planning" && rides(caravan));

/** @type {(party: import("../engine/caravan-trips.mjs").Party, days: import("../engine/caravan-trips.mjs").TripDay[]) => number} the days of a log that have ended: miles moved by hand stand in the open one */
const closedDays = (party, days) => daysIn(days.filter(({ day }) => day <= formation.travelOf(party).dayCount));

/**
 * The caravans of a route as its map draws them: each at its place, and for the open one the road behind it and where its days end.
 * @param {Route} route
 * @param {Trip | null} open
 */
export function tripLayer(route, open) {
  const at = (/** @type {Journey} */ { way, done, whole }) => pointOn(way, done / (whole || 1));
  const uuid = open?.caravan.actor.uuid;
  const caravans = caravansOn(route.id).flatMap((caravan) => {
    const picked = caravan.actor.uuid === uuid;
    const point = at(open && picked ? open.journey : journeyOf(route, caravan));
    return point ? [{ uuid: caravan.actor.uuid, name: caravan.party.name, img: caravan.actor.img, point, picked }] : [];
  });
  if (!open) return { caravans, trail: [], days: [] };
  const { way, done, whole, stretches } = open.journey;
  const { days: log, start } = open.caravan.trip;
  const along = lineLength(way.points) / (whole || 1);
  const ends = open.caravan.trip.stage === "arrived" ? [] : daysAhead(stretches, { done, share: marchLeft(open.caravan.party, open.caravan.trip) });
  const before = closedDays(open.caravan.party, log);
  return {
    caravans, trail: done > start && way.points.length ? pieceOf(way.points, start * along, done * along) : [],
    // The last day ends at the market, whose own badge stands there.
    days: ends.slice(0, -1).flatMap((miles, n) => {
      const point = pointOn(way, miles / whole);
      return point ? [{ point, label: loc("dayN", { day: before + n + 1 }) }] : [];
    }),
  };
}

/** What stands over every page of the trip: the route, whose caravan it is, and how far the trip has come. */
function strip(/** @type {Seat} */ seat, /** @type {Route} */ route, /** @type {Trip | null} */ trip) {
  const stage = trip?.caravan.trip.stage ?? "planning";
  const head = routeHead(route, seat.judge);
  return {
    head: { ...head, ends: trip ? trip.ends.map(({ name, uuid }) => ({ name, uuid })) : head.ends }, judge: seat.judge, name: trip?.caravan.party.name ?? "",
    stage: scaleOf({ label: loc("stageLabel"), steps: STAGES.map((value) => ({ value, label: loc(`stage.${value}`) })), on: trip && stage, action: "setStage", locked: !trip || !seat.judge }),
  };
}

/** @type {(mover: Mover) => string} the line under a mover: who rides it */
function ridersLine({ actor, vehicle, members }) {
  const riders = members.filter(({ uuid }) => uuid !== actor.uuid).map(({ name }) => name).join(", ");
  if (riders) return loc(vehicle ? "carries" : "riddenBy", { names: riders });
  return loc(vehicle ? "nobodyAboard" : "onFoot");
}

/**
 * The Caravan page: which party goes, what moves in it and how fast.
 * @param {Seat} seat
 * @param {Route} route
 * @param {Trip | null} trip
 */
function caravanPage(seat, route, trip) {
  const may = trip ? plans(trip) : seat.judge || partiesSeen().some(({ party }) => formation.userOwnsMember(party, game.user));
  const socket = socketView({ key: "caravan", legend: loc(route.water ? "fleet" : "caravan"), uuid: trip?.caravan.actor.uuid ?? "", caption: trip ? loc("people", { n: peopleOf(trip.caravan.party).length }) : "", hint: loc("dropParty"), listed: true, editable: may });
  if (!trip) return { socket, ready: false, swap: true, canSwap: false };
  const { caravan: { trip: record, party }, journey } = trip;
  const least = Math.min(...journey.movers.flatMap(({ typed, worked }) => typed ?? worked ?? []));
  const paces = new Set(journey.movers.map(({ typed, worked }) => typed ?? worked));
  const rows = journey.movers.map((mover) => ({
    slowest: paces.size > 1 && (mover.typed ?? mover.worked) === least,
    uuid: mover.actor.uuid, name: mover.actor.name, img: mover.actor.img, line: ridersLine(mover), pace: field(mover),
    outTip: loc("takeOut", { name: [...new Set([mover.actor.name, ...mover.members.map(({ name }) => name)])].join(", ") }),
  }));
  return {
    socket, ready: true, may, rows, swap: true, canSwap: may && (record.stage === "planning" || (seat.judge && record.stage === "underway")), cite: loc("cite.pace"),
    drop: socketView({ key: "mover", legend: "", hint: loc("dropMover"), listed: true, editable: may && record.stage !== "arrived" }),
    pace: field({ typed: record.pace, worked: journey.worked }), unread: paces.has(null) || journey.pace === null, why: route.water ? shipWhys(journey) : [], empty: !peopleOf(party).length,
  };
}

/** @typedef {{key: string, name: string, line: string, img: string, stones: number}} Aboard */

/** Every wagon and mount of the caravan, then its people. */
const holdersOf = (/** @type {Trip} */ { caravan, journey }) => [...new Map([...journey.movers.map(({ actor }) => actor), ...peopleOf(caravan.party)].map((actor) => [actor.uuid, actor])).values()];

/** @type {(item: Good) => string | undefined} the carriage an item is a load of */
const carriedFor = (item) => item.flags[MODULE_ID]?.[ITEM_FLAG]?.tripId;

/** What is aboard: the goods the trader brings through a gate, then what others pay to have carried. */
function aboard(/** @type {Trip} */ trip) {
  const holders = holdersOf(trip);
  const { party, trip: record } = trip.caravan;
  const trader = traderOf(party, record, trip.ends[0]);
  const members = trader ? travellingWith(trader, game.user) : peopleOf(party);
  const vehicles = trip.journey.movers.filter(({ vehicle }) => vehicle).map(({ actor }) => actor);
  const goods = merchandiseBrought({ members, vehicles });
  const paid = new Set(tripsOf(trip.ends[0]).map(({ id }) => id));
  const order = holders.map(({ uuid }) => uuid);
  // Each wagon's goods stand together, in the order of the wagons.
  return [
    ...goods.map(({ holderUuid, holderName, itemId, label, stones }) => ({ uuid: `${holderUuid}.Item.${itemId}`, holderUuid, key: `${holderUuid}|${itemId}`, name: label, line: loc("ownGoods", { holder: holderName }), icon: "fa-cubes-stacked", stones })),
    ...holders.flatMap((holder) => [...holder.items].filter((item) => paid.has(carriedFor(item) ?? "")).map((item) => ({ uuid: `${holder.uuid}.Item.${item.id}`, holderUuid: holder.uuid, key: `${holder.uuid}|${item.id}`, name: item.name, line: loc("paidLoad", { holder: holder.name }), icon: "fa-boxes-stacked", stones: tenth((item.system.weight6 ?? 0) / STONE_PARTS) }))),
  ].sort((a, b) => order.indexOf(a.holderUuid) - order.indexOf(b.holderUuid));
}

/** @type {(trip: Trip, wagon: Being) => {name: string, uuid: string, text: string, pct: number, over: string, more: string}} one wagon's room, and what stone more does to its pace */
function room({ caravan: { party } }, wagon) {
  const { capacity = null, used = 0 } = formation.holdOf(wagon) ?? {};
  const now = wagonPace(party, wagon, 0);
  const steps = (wagon.system.speeds?.tiers ?? []).map(({ maxLoadStone }) => maxLoadStone - used).filter((more) => more >= 0).sort((a, b) => a - b);
  const next = now === null ? undefined : steps.find((more) => (wagonPace(party, wagon, more + 1) ?? now) < now);
  const after = next === undefined ? null : wagonPace(party, wagon, next + 1);
  const slow = after === 0 ? "thenStops" : "thenSlows";
  return {
    name: wagon.name, uuid: wagon.uuid, text: loc("roomOf", { used: tenth(used), all: capacity === null ? DASH : tenth(capacity) }), pct: capacity ? Math.min(FULL, Math.round((used / capacity) * FULL)) : 0,
    over: capacity !== null && used > capacity ? loc("overBy", { stone: tenth(used - capacity) }) : "", more: next === undefined ? "" : loc(slow, { more: tenth(next), pace: shown(after) }),
  };
}

/** The Load page: each wagon's room, what is aboard, and who trades for the caravan. */
function loadPage(/** @type {Trip} */ trip) {
  const { caravan: { party, trip: record }, journey, ends, route } = trip;
  const wagons = journey.movers.filter(({ vehicle }) => vehicle).map(({ actor }) => room(trip, actor));
  const trader = traderOf(party, record, ends[0]);
  const { foodDays } = formation.campSupplies(party, formation.travelOf(party)).forecast;
  const need = route.water || !journey.pace ? null : daysAhead(journey.stretches, { done: journey.done, share: marchLeft(party, record) }).length;
  const announced = carriageOn(party, ends);
  return {
    wagons, rows: aboard(trip), citeRoom: loc("cite.room"), cite: loc("cite.aboard"),
    food: foodDays === null ? "" : loc(need === null ? "foodDays" : "foodOf", { days: foodDays, need: need ?? 0 }), short: foodDays !== null && need !== null && foodDays < need,
    drop: socketView({ key: "cargo", legend: "", hint: loc("dropGoods"), editable: plans(trip) && wagons.length > 0 }),
    trader: socketView({ key: "carrier", legend: loc("trader"), uuid: trader?.uuid ?? "", hint: loc("dropTrader"), listed: true, removable: record.trader !== "", editable: plans(trip) }),
    may: plans(trip), canFind: trader !== null && plans(trip), find: loc(announced.length ? "openCargo" : "findCargo"),
  };
}

/** @type {(trip: Trip) => string[]} what the caravan's wagons lack: a road on the ground ahead, or a driver */
const wagonTroubles = ({ caravan: { party }, journey: { kinds, movers } }) => [
  ...kinds.filter(({ miles }) => miles > 0).flatMap((kind) => barredOn(party, kind).map(({ name: wagon }) => loc("barred", { wagon, ground: groundText(kind) }))),
  ...movers.filter(({ vehicle, actor }) => vehicle && !formation.reinsOf(actor).held).map(({ actor: { name: wagon } }) => loc("noDriver", { wagon })),
];

/** @type {(trip: Trip) => boolean} whether a press walks the caravan's next day: it has a pace, and a road for its wagons where they need one */
function walks({ caravan: { party, trip: record }, journey, seat }) {
  if (!seat.judge || record.stage !== "underway" || !automationOn("marketsCaravanDays")) return false;
  return todayOf(party).rests || (Boolean(journey.pace) && comingOf(journey)?.barred !== true);
}

/** @type {(kind: {name?: string}) => string} a stretch of water, by its name where it has one */
export const waterName = ({ name = "" }) => (name === "" ? loc("openWater") : name);

/** @type {(journey: Journey) => string[]} what the water holds against the caravan's ships */
const shipWhys = ({ kinds, deepest, pace }) => kinds.filter(({ miles }) => miles > 0).flatMap(({ passage, perDay, current, flow, ...kind }) => {
  const water = waterName(kind);
  return [
    ...(deepest && (passage === "blocked" || passage === "shoals") ? [loc(passage, { water, ship: deepest.ship.name })] : []),
    ...(pace !== null && perDay === null ? [loc("against", { water })] : []),
    ...(current && current !== STILL && !flow ? [loc("flowUnset", { water })] : []),
  ];
});

/** The Journey page: the grounds ahead and what each lets the caravan make. */
function journeyPage(/** @type {Trip} */ trip) {
  const { caravan: { party, trip: record, actor }, journey, route, seat } = trip;
  const { kinds, stretches, whole, done, pace } = journey;
  const every = route.water ? null : throwsEvery(journey.way);
  const days = (/** @type {number | null} */ count) => shown(count);
  const ahead = daysAhead(stretches, { done, share: marchLeft(party, record) }).length;
  const gone = closedDays(party, record.days);
  const today = gone + 1;
  const arrived = record.stage === "arrived";
  const total = wayDays(stretches);
  const throws = throwsShared(kinds.map(({ miles }) => miles), every);
  return {
    day: arrived ? loc("arrivedIn", { days: Math.max(1, daysIn(record.days)) }) : loc(ahead ? "dayOf" : "dayN", { day: today, days: today + ahead - 1 }), left: loc("milesLeft", { miles: tenth(whole - done) }),
    water: route.water, cite: loc("cite.way"),
    kinds: kinds.map(({ key, name = "", ground, road, miles, perDay, typed }, at) => ({
      key, water: ground === WATER, name: waterName({ name }), byGround: typed.ground != null, byRoad: typed.road != null, ...groundPicks({ ground, road }),
      miles: field({ typed: typed.miles, worked: miles }), perDay: field({ typed: typed.perDay, worked: perDay }), days: days(perDay ? miles / perDay : null), throws: throws[at] ?? DASH,
    })),
    total: { miles: tenth(whole), days: days(total), throws: every === null ? DASH : Math.round(whole / every) },
    others: caravansOn(route.id).map((other) => {
      const at = other.actor.uuid === actor.uuid ? journey : journeyOf(route, other);
      return { uuid: other.actor.uuid, name: other.party.name, img: other.actor.img, on: other.actor.uuid === actor.uuid, line: loc("outOf", { miles: tenth(at.done), market: endsOf(route, other.trip)?.[0].name ?? "" }) };
    }),
    dayKinds: route.water ? [] : Object.entries(formation.dayKinds).map(([value, { label }]) => ({ value, label: game.i18n.localize(label), on: value === formation.travelOf(party).day.kind })),
    go: loc(record.used > 0 && !arrived && seat.judge ? "goOn" : "nextDay"), cannot: !walks(trip), cannotMove: !seat.judge,
    why: [...(pace === null && !arrived ? [loc("needsPace")] : []), ...(route.water && !arrived ? shipWhys(journey) : []), ...(route.water ? [] : wagonTroubles(trip))],
    passed: seat.judge && record.stage === "underway" && clockPassed(trip.caravan) ? loc("clockPassed") : "",
  };
}

/** @type {(trip: Trip) => {label: string, value: string}} what the last market's gate asks of the caravan */
function toll({ caravan: { party, trip: record }, journey, ends: [from, to] }) {
  const trader = traderOf(party, record, from);
  const label = loc("tollAt", { market: to.name });
  if (!trader) return { label, value: DASH };
  const vehicles = journey.movers.filter(({ vehicle }) => vehicle).map(({ actor }) => actor);
  const quote = /** @type {{error?: string, tollCp?: number | null, toll?: {dice: string, units: number} | null}} */ (entryQuote(/** @type {never} */ (to), /** @type {never} */ (trader), { vehicles: /** @type {never[]} */ (vehicles) }));
  if (quote.error !== undefined) return { label, value: DASH };
  return { label, value: quote.tollCp == null ? loc("tollThrown", { dice: quote.toll?.dice ?? DASH }) : loc("gp", { gp: quote.tollCp / CP_PER_GP }) };
}

/** @type {(offers: import("../engine/carriage.mjs").Offer[]) => number} what is still owed of a carriage's fees, in gold */
const owed = (offers) => offers.filter(({ state }) => state === "taken").reduce((sum, { feeCp, paidCp }) => sum + feeCp - paidCp, 0) / CP_PER_GP;

/** The carriages a caravan has aboard for its last market, each with the rest of its fee. */
export const dueOn = (/** @type {Trip} */ { caravan, ends }) => carriageOn(caravan.party, ends).filter(({ offers }) => offers.some(({ state }) => state === "taken")).map(({ id, offers }) => ({ id, gp: owed(offers) }));

/**
 * The Log page: each day, and what is left to settle at the end.
 * @param {Trip} trip
 * @param {Record<string, number>} rests the rest of each fee as typed over
 */
function logPage(trip, rests) {
  const { caravan: { party, trip: record }, seat, ends: [, to] } = trip;
  // The party's own line for a throw says only that one was made, which a player is not told here.
  const met = formation.sightingsOf(party).filter(({ secret, summary }) => summary !== "encounter" && (seat.judge || !secret)).sort((a, b) => a.at - b.at);
  const due = dueOn(trip);
  const { foodDays } = formation.campSupplies(party, formation.travelOf(party)).forecast;
  const arrived = record.stage === "arrived";
  return {
    days: record.days.map(({ day, miles, note }, at) => ({ at, label: loc("dayN", { day: daysIn(record.days.slice(0, at + 1)) }), miles: tenth(miles), note, met: met.filter((entry) => entry.day === day).flatMap((entry) => formation.sightingLines(entry)).join(". ") || (seat.judge ? loc("nothingMet") : "") })),
    due: due.map(({ id, gp }) => ({ id, ...field({ typed: rests[id], worked: gp }) })),
    toll: toll(trip), market: to.uuid, food: foodDays ?? DASH,
    cite: loc("cite.settle"),
    cannot: !arrived || !due.length || (!seat.judge && !rides(trip.caravan)), settled: arrived && !due.length,
  };
}

/**
 * One page of a route's trip.
 * @param {string} page
 * @param {{seat: Seat, route: Route, trip: Trip | null, rests: Record<string, number>}} o
 */
export function tripPage(page, { seat, route, trip, rests }) {
  const over = { ...strip(seat, route, trip), canSetOut: trip !== null && plans(trip) && trip.caravan.trip.stage === "planning" && trip.journey.pace !== null && !trip.journey.shut, leavingTip: automationOn(LEAVE_SWITCH) ? [loc("setOutTip"), ...(seat.judge ? [loc("setOutBoardTip")] : [])].join(" ") : "" };
  if (page === TRIP_PAGE.caravan || !trip) return { ...over, ...caravanPage(seat, route, trip) };
  if (page === TRIP_PAGE.load) return { ...over, ...loadPage(trip) };
  return { ...over, ...(page === TRIP_PAGE.journey ? journeyPage(trip) : logPage(trip, rests)) };
}

/** What an item stands on: the wagon or mount a caravan's goods are loaded into first, the one with the most room. */
export function roomiest(/** @type {Trip} */ { journey }) {
  const spare = (/** @type {Being} */ wagon) => {
    const { capacity = null, used = 0 } = formation.holdOf(wagon) ?? {};
    return (capacity ?? 0) - used;
  };
  return journey.movers.filter(({ vehicle }) => vehicle).map(({ actor }) => actor).sort((a, b) => spare(b) - spare(a))[0] ?? null;
}

/** @type {(kind: "day" | "move", o: {miles: number | string, hint: string, throws?: boolean, clock?: boolean}) => Promise<string>} the fields of a board that moves the caravan */
export const tripBoard = (kind, o) => foundry.applications.handlebars.renderTemplate(`${ROUTES_FOLDER}/trip-board.hbs`, { ...o, day: kind === "day" });
