// @ts-check
/**
 * A caravan's day on the road: it walks its way cell by cell through the
 * journey engine, which moves the clock and throws what is met, stops where
 * something is met, and closes the day at its end. A day at sea is the
 * voyage's own, and its miles carry the ship along. The Judge's alone.
 */
import { roadSurfaceLabel } from "../../battlemap/roads.mjs";
import { hexLabelFromOffset, isHexScene } from "../../battlemap/terrain-paint.mjs";
import { TRAVEL_OPTION } from "../../formation/poi.mjs";
import { formationSets } from "../../formation/rules.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { setTokenDown, tokenCorner } from "../../lib/token-centre.mjs";
import { gmIds, makeLoc } from "../../lib/util.mjs";
import { LANG } from "../constants.mjs";
import { marketSets } from "../rules.mjs";
import { formation } from "./caravan-party.mjs";
import { dayAhead, tenth, WATER } from "../rules/caravan-trip.mjs";
import { barredOn, daysIn, journeyOf, partiesSeen, performCaravan, todayOf, tripOf, rewriteTrip } from "./caravan-trips.mjs";
import { pointOn } from "./route-grounds.mjs";
import { tradeRoutes } from "./trade-routes.mjs";

/**
 * @typedef {import("./caravan-trips.mjs").Caravan} Caravan
 * @typedef {import("./caravan-trips.mjs").CaravanTrip} CaravanTrip
 * @typedef {import("./caravan-trips.mjs").Journey} Journey
 * @typedef {import("./caravan-party.mjs").Party} Party
 * @typedef {import("./caravan-trips.mjs").Answer} Answer
 * @typedef {import("./caravan-party.mjs").Reading} Reading
 * @typedef {import("../rules/caravan-trip.mjs").Ground} Ground
 * @typedef {{miles?: number | null, throws?: boolean, past?: boolean, clock?: boolean}} DaySaid what the board typed over a day; `past` goes on over ground its wagons cannot cross, and `clock` moves the world's clock or leaves it
 */

const TRIP_PREFIX = `${LANG}.trip`;
const loc = makeLoc(TRIP_PREFIX);
/** Miles closer than this to a mark have reached it. */
const NEAR = 0.05;

/** The party's token on the map its way lies on, or null. */
const tokenOn = (/** @type {Party} */ party, /** @type {Journey} */ { way: { scene } }) => (scene?.id === party.sceneId ? formation.getPartyToken(party) : null);

/** Put the party's token a number of miles along its way, billing nothing: the miles are priced already, or typed. */
async function placeAt(/** @type {Party} */ party, /** @type {Journey} */ journey, /** @type {number} */ miles) {
  const [token, point] = [tokenOn(party, journey), pointOn(journey.way, miles / (journey.whole || 1))];
  if (!token || !point) return null;
  const corner = tokenCorner(point, /** @type {never} */ (token), /** @type {never} */ (journey.way.scene));
  const at = { x: Math.round(corner.x), y: Math.round(corner.y) };
  await setTokenDown(token, at, { [TRAVEL_OPTION]: true });
  return at;
}

/** @type {(trip: CaravanTrip, day: number, miles: number) => CaravanTrip["days"]} the log with miles added to a day of it */
function walked(trip, day, miles) {
  const held = trip.days.find((row, at) => row.day === day && at >= trip.turned);
  if (!held) return [...trip.days, { day, miles: tenth(miles), note: "" }];
  return trip.days.map((row) => (row === held ? { ...row, miles: tenth(row.miles + miles) } : row));
}

/** @type {(trip: CaravanTrip, miles: number) => Pick<CaravanTrip, "days" | "start">} the log since the caravan last turned round with miles taken off it, the last day's first and no day dropped; what the log does not hold comes off where it turned */
function wentBack({ days, start, turned }, miles) {
  let off = miles;
  const left = days.toReversed().map((row, at) => {
    const taken = at < days.length - turned ? Math.min(row.miles, off) : 0;
    off -= taken;
    return { ...row, miles: tenth(row.miles - taken) };
  }).toReversed();
  return { days: left, start: Math.max(0, tenth(start - off)) };
}

/** The day the party is on, as its journey counts them. */
const dayOf = (/** @type {Party} */ party) => formation.travelOf(party).dayCount + 1;

/** @type {(party: Party, trip: CaravanTrip) => number} the part of today's march still to walk, a whole one where the party rests today and walks tomorrow */
export function dayLeft(party, { used }) {
  const { hours, rests } = todayOf(party);
  if (rests) return 1;
  const spent = hours ? formation.travelOf(party).day.hours / hours : 0;
  return Math.max(0, 1 - Math.max(used, spent));
}

/** @type {(party: Party, trip: CaravanTrip) => number} how many usual days' marching the coming day holds: a forced one more, and a day already spent the whole of the next */
export const marchLeft = (party, trip) => dayLeft(party, trip) * (todayOf(party).share || 1) || 1;

/** The marks along a leg where the way enters another cell of its map, the leg's end last. */
function cellMarks(/** @type {Journey} */ { way, whole }, /** @type {number} */ from, /** @type {number} */ to) {
  const { scene } = way;
  if (!scene) return [{ at: to, entered: false }];
  const cell = (/** @type {number} */ miles) => {
    const { i, j } = scene.grid.getOffset(pointOn(way, miles / whole) ?? { x: 0, y: 0 });
    return `${i} ${j}`;
  };
  const marks = [];
  const steps = Math.max(1, Math.ceil((to - from) * 2));
  let on = cell(from);
  for (let n = 1; n <= steps; n++) {
    const at = from + ((to - from) * n) / steps;
    if (n < steps && cell(at) === on) continue;
    marks.push({ at, entered: cell(at) !== on });
    on = cell(at);
  }
  return marks;
}

/** @type {(party: Party) => number} how many encounters the party's record holds */
const metBy = (party) => formation.sightingsOf(party).filter(({ kind, secret }) => kind === "encounter" && secret).length;

/** @type {(map: Reading, on: Ground) => Reading} a map's reading with the trip's own word for the ground laid over it: another ground has its own encounters */
const readAs = (map, { ground, road }) => ({ ...map, ground, road, encounterTerrain: ground === map.ground ? map.encounterTerrain ?? null : null });

/** Set down the ground a party without a map walks on, which its own record then answers for. */
const declareGround = (/** @type {Party} */ party, /** @type {Ground} */ { ground, road }) => formation.patchFormation(party.id, (record) => {
  record.travel = { ...record.travel, ground, road, encounterTerrain: "" };
});

/**
 * Walk one leg through the journey engine and set the token at its end.
 * @param {Caravan} caravan
 * @param {Journey} journey
 * @param {{on: Ground, from: number, to: number, entered: boolean, pace: number | null, throws: boolean, clock: boolean}} leg `on` is its ground, `pace` in miles an hour
 * @returns {Promise<boolean>} whether something was met
 */
async function walkLeg({ party }, journey, { on, from, to, entered, pace, throws, clock }) {
  const { scene } = journey.way;
  const before = metBy(party);
  const token = tokenOn(party, journey);
  const point = token ? pointOn(journey.way, to / journey.whole) : null;
  const map = scene && point ? readAs(formation.mapReadingAt(scene, point, { at: game.time.worldTime }), on) : null;
  if (!map) await declareGround(party, on);
  const anchor = await placeAt(party, journey, to);
  await formation.spendJourneyMiles(party.id, to - from, {
    scene: token ? scene : null, anchor, pace, throws, clock, crossings: entered ? 1 : 0,
    ...(scene && map && isHexScene(scene) ? { trace: { label: hexLabelFromOffset(map), i: map.i, j: map.j, map, road: map.road ?? undefined, winding: 1 } } : { reading: map }),
  });
  return metBy(formation.getFormation(party.id) ?? party) > before;
}

/** @typedef {{key: string, ground: string, road: string, miles: number, perDay: number}} Walked miles made on one kind of ground */
/** @typedef {{miles: number, pieces: Walked[], met: boolean, left: number}} Walk `left` is the part of the day still to walk in */

/** @type {(stretch: {barred?: boolean}, past: boolean, perDay: number | null) => number | null} what a day makes on a stretch: nothing where its wagons cannot cross and nobody said to go past */
const paceToday = ({ barred }, past, perDay) => (barred && !past ? null : perDay);

/** @type {(journey: Journey) => Journey["stretches"][number] | null} the stretch a caravan stands before */
export function comingOf({ stretches, done }) {
  let at = 0;
  return stretches.find(({ miles }) => {
    at += miles;
    return at > done + NEAR;
  }) ?? null;
}

/**
 * Walk what is left of a day on land, to its end, the way's, or the first thing met.
 * @param {Caravan} caravan
 * @param {Journey} journey
 * @param {DaySaid} said
 * @returns {Promise<Walk>}
 */
async function walkDay(caravan, journey, { miles: typed = null, throws = true, past = false, clock = true }) {
  const { party, trip } = caravan;
  const { done, whole } = journey;
  const share = dayLeft(party, trip);
  const { hours, share: today } = todayOf(party);
  // Miles typed on a day with no time left take a day of their own.
  const time = share > 0 || typed === null ? share : 1;
  // Miles typed are walked in the time there is, whatever pace that takes.
  const stretches = journey.stretches.map((stretch) => ({ ...stretch, perDay: paceToday(stretch, past, typed === null ? stretch.perDay && stretch.perDay * today : typed / time) }));
  const { pieces, share: spare } = dayAhead(stretches, { done, share: time });
  /** @type {Walked[]} */
  const made = [];
  let [at, left] = [done, time];
  for (const { from, miles, perDay, ...on } of pieces) {
    const row = { ...on, miles: 0, perDay };
    made.push(row);
    for (const { at: to, entered } of cellMarks(journey, from, from + miles)) {
      const met = await walkLeg(caravan, journey, { on, from: at, to, entered, pace: hours ? perDay / hours : null, throws, clock });
      // The way is thrown for once a day, on its first leg off a road.
      if (throws) await formation.throwDayNavigation(party.id);
      left -= (to - at) / perDay;
      row.miles += to - at;
      at = to;
      const lost = Boolean(formation.travelOf(formation.getFormation(party.id) ?? party).lost.phase);
      if (at < whole - NEAR && (met || lost)) return { miles: at - done, pieces: made, met: true, left: Math.max(0, left) };
    }
  }
  return { miles: at - done, pieces: made, met: false, left: at < whole - NEAR ? 0 : spare };
}

/** @type {(caravan: Caravan, journey: Journey, said: DaySaid) => Promise<Walk>} Sail a day: the voyage's own closing of it says how far the ship came. */
async function sail({ party }, journey, { miles: typed = null, clock = true }) {
  const entry = await formation.closeDay(formation.getFormation(party.id), { clock, ...(typed === null ? {} : { sea: { miles: typed } }) });
  const miles = Math.min(entry?.miles ?? 0, journey.whole - journey.done);
  await placeAt(party, journey, journey.done + miles);
  const [on] = journey.stretches;
  return { miles, met: false, left: 0, pieces: on ? [{ key: on.key, ground: on.ground, road: on.road, miles, perDay: journey.pace ?? 0 }] : [] };
}

/** @type {(day: {there: boolean, rests: boolean}) => string} what the card says of a day's end, nothing of an ordinary one */
const endLine = ({ there, rests }) => {
  if (there) return loc("card.arrives");
  return rests ? loc("card.rested") : "";
};

/** @type {Walk} a day in camp */
const STAYED = Object.freeze({ miles: 0, pieces: [], met: false, left: 0 });

/** @type {(name: string, pieces: Walked[], o: {day: number, miles: number, left: number, line: string}) => Promise<unknown>} the day's result card: each ground walked, and the pace it was walked at */
const tell = (name, pieces, { day, miles, left, line }) => ChatMessage.create(/** @type {never} */ ({
  speaker: { alias: name },
  content: renderRollCard({
    title: loc("card.title", { day }), subtitle: name, note: loc("card.miles", { miles: tenth(miles), left: tenth(left) }),
    labels: { name: loc("ground"), total: loc("milesHead"), result: loc("perDayHead") },
    sections: [{ rows: pieces.map((piece) => ({ name: groundText(piece), total: tenth(piece.miles), outcome: String(tenth(piece.perDay)) })) }],
    lines: line ? [line] : [], bare: true,
  }),
}));

/** @type {(on: {ground: string, road: string}) => string} */
export function groundText({ ground, road }) {
  if (ground === WATER) return loc("openWater");
  const land = game.i18n.localize(`ACKS-VEHICLES.terrain.${ground}`);
  return road === "none" ? land : loc("groundOnRoad", { ground: land, road: roadSurfaceLabel(road) });
}

/**
 * A party on its journey board with a token on its way's map, where it has none yet.
 * @param {Party} party
 * @param {Journey} journey
 */
async function readyParty(party, journey) {
  if (formation.travelOf(party).mode !== "journey") await formation.setJourneyMode(party.id, "journey");
  const start = pointOn(journey.way, journey.done / (journey.whole || 1));
  if (!party.tokenId && journey.way.scene && start) {
    const { size } = /** @type {{size: number}} */ (/** @type {unknown} */ (journey.way.scene.grid));
    await formation.ensurePartyToken(formation.getFormation(party.id) ?? party, journey.way.scene, Math.round(start.x - size / 2), Math.round(start.y - size / 2));
  }
}

/** @type {(partyUuid: string) => {caravan: Caravan, route: import("./trade-routes.mjs").Route} | null} a party's trip and its route, read afresh */
function onTheRoad(partyUuid) {
  const caravan = partiesSeen().find(({ actor }) => actor.uuid === partyUuid);
  const trip = caravan ? tripOf(caravan.actor) : null;
  const route = tradeRoutes().find(({ id }) => id === trip?.routeId);
  return caravan && trip && route ? { caravan: { ...caravan, trip }, route } : null;
}

/**
 * Whether the world's clock has already passed the day a caravan makes next, as it has once another party walked the same day.
 * A party that spent days of its own since is where the clock is.
 * @param {Pick<Caravan, "party" | "trip">} caravan
 * @returns {boolean}
 */
export const clockPassed = ({ party, trip: { clock } }) => clock?.day === formation.travelOf(party).dayCount && formation.dawnAfter(clock.at) <= game.time.worldTime;

/** @type {(caravan: Caravan, journey: Journey, said: DaySaid) => Answer} why a day cannot be walked, or nothing */
function refusalOf({ party, trip }, journey, { miles = null, past = false }) {
  if (trip.stage === "arrived") return { error: "tripOver" };
  if (miles !== null || (!journey.afloat && todayOf(party).rests)) return {};
  if (!journey.pace) return { error: "noPace" };
  const coming = comingOf(journey);
  if (!coming?.barred || past) return {};
  return { error: "wagonBarred", wagon: barredOn(party, coming).map(({ name }) => name).join(", "), ground: groundText(coming) };
}

/** @type {(partyUuid: string, asked: DaySaid) => Promise<Answer & {stopped?: boolean}>} */
async function takeDay(partyUuid, asked) {
  await /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (marketSets["rangeOfTrade"]).load();
  const planned = onTheRoad(partyUuid);
  if (!planned) return { error: "noCaravan" };
  const refused = refusalOf(planned.caravan, journeyOf(planned.route, planned.caravan), asked);
  if (refused.error) return refused;
  await readyParty(planned.caravan.party, journeyOf(planned.route, planned.caravan));
  const { caravan, route } = onTheRoad(partyUuid) ?? planned;
  const { party, actor, trip } = caravan;
  const journey = journeyOf(route, caravan);
  const passed = !(asked.clock ?? !clockPassed(caravan));
  const said = { ...asked, clock: !passed };
  const rests = !journey.afloat && said.miles == null && todayOf(party).rests;
  const day = dayOf(party);
  const go = journey.afloat ? sail : walkDay;
  const walk = rests ? STAYED : await go(caravan, journey, said);
  const there = journey.done + walk.miles >= journey.whole - NEAR;
  const over = !there && !walk.met;
  const days = walked(tripOf(actor) ?? trip, day, walk.miles);
  await rewriteTrip(actor, (held) => ({ ...held, stage: there ? "arrived" : "underway", days: walked(held, day, walk.miles), used: over ? 0 : 1 - walk.left }));
  await tell(party.name, walk.pieces, { day: daysIn(days), miles: walk.miles, left: Math.max(0, journey.whole - journey.done - walk.miles), line: endLine({ there, rests }) });
  // That something was met, or the way lost, is the Judge's to say.
  if (walk.met && !there) await ChatMessage.create(/** @type {never} */ ({ speaker: { alias: party.name }, whisper: gmIds(), content: foundry.utils.escapeHTML(loc("card.met")) }));
  if (over && !journey.afloat) await formation.closeDay(formation.getFormation(party.id), { clock: said.clock });
  await keepTime(actor, party, trip, passed);
  return { ok: true, stopped: walk.met };
}

/** Set down where a caravan stands in the world's time: the clock's, or the dawn after its last day where the clock was ahead of it. */
async function keepTime(/** @type {Caravan["actor"]} */ actor, /** @type {Party} */ party, /** @type {CaravanTrip} */ { clock: before }, /** @type {boolean} */ passed) {
  const day = formation.travelOf(formation.getFormation(party.id) ?? party).dayCount;
  const spent = before !== null && day > before.day;
  let at = game.time.worldTime;
  if (passed && before) at = spent ? formation.dawnAfter(before.at) : before.at;
  await rewriteTrip(actor, (trip) => ({ ...trip, clock: { at, day } }));
}

/** The parties whose day is being walked: a second press waits for the first. */
const walking = new Set();

/** @typedef {(partyUuid: string, said?: DaySaid) => Promise<Answer & {stopped?: boolean}>} Walks */

/**
 * Take a caravan through its next day, or what is left of the one it stopped in.
 * @param {string} partyUuid
 * @param {DaySaid} [said]
 * @returns {Promise<Answer & {stopped?: boolean}>}
 */
export const nextDay = /** @type {Walks} */ (/** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["party"]).command(/** @type {Walks} */ (async (partyUuid, said = {}) => {
  if (!game.user.isGM) return { error: "tripJudge" };
  if (walking.has(partyUuid)) return {};
  walking.add(partyUuid);
  try {
    return await takeDay(partyUuid, said);
  } finally {
    walking.delete(partyUuid);
  }
}), { refuse: () => Promise.resolve({ error: "tablesUnloaded" }) }));

/**
 * Put a caravan so many miles along its way by hand: its token and its log, and neither the clock nor a throw.
 * @param {string} partyUuid
 * @param {number} miles
 * @returns {Promise<Answer>}
 */
export async function moveByHand(partyUuid, miles) {
  const on = onTheRoad(partyUuid);
  if (!game.user.isGM || !on) return { error: game.user.isGM ? "noCaravan" : "tripJudge" };
  const { actor, party } = on.caravan;
  const journey = journeyOf(on.route, on.caravan);
  const to = Math.min(journey.whole, Math.max(0, miles));
  await placeAt(party, journey, to);
  const clock = { at: game.time.worldTime, day: formation.travelOf(party).dayCount };
  await rewriteTrip(actor, (trip) => ({ ...trip, clock, stage: to >= journey.whole - NEAR ? "arrived" : "underway", ...(to < journey.done ? wentBack(trip, journey.done - to) : { days: walked(trip, dayOf(party), to - journey.done) }) }));
  return { ok: true };
}

/**
 * Change a day of the log, and put the caravan where its miles now add up to.
 * @param {string} partyUuid
 * @param {{at: number, miles?: number, note?: string}} log
 * @returns {Promise<Answer>}
 */
export async function changeDay(partyUuid, log) {
  const answer = await performCaravan({ partyUuid, act: "change", change: { log } });
  const on = answer.error || log.miles === undefined ? null : onTheRoad(partyUuid);
  if (on) {
    const journey = journeyOf(on.route, on.caravan);
    await placeAt(on.caravan.party, journey, journey.done);
    const there = journey.done >= journey.whole - NEAR;
    if (on.caravan.trip.stage !== "planning") await rewriteTrip(on.caravan.actor, (trip) => ({ ...trip, stage: there ? "arrived" : "underway" }));
  }
  return answer;
}
