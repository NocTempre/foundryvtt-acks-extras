// @ts-check
/**
 * What setting out on a trip does to the market the caravan leaves (RR 372, 382): the visits its people stand in
 * there, who of each stays behind, and their leaving, written through the market's own leave. `caravan-trips.mjs`
 * runs `leaveBehind` before a trip is under way; nothing else of a trip touches the market it left.
 */
import { now } from "../../henchmen/time.mjs";
import { hirelingsOf } from "../../lib/actor-read.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { coinReach, spendableGp } from "../../lib/money.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { judgeDeclares, senderOwns } from "../../lib/sockets.mjs";
import { judgesAndOwners, makeLoc } from "../../lib/util.mjs";
import { dayOfWorldTime } from "../../lib/world-time.mjs";
import { LANG } from "../constants.mjs";
import { ventureKey } from "../rules/arbitrage.mjs";
import { stayOwed, stayStart } from "../rules/stay.mjs";
import { covenantOf, mountsOf, peopleOf } from "./caravan-company.mjs";
import { stayFeeOf } from "./gate.mjs";
import { merchandiseFor } from "./merchandise.mjs";
import { partyMembers } from "./parties.mjs";
import { marketMonthStart } from "./trade.mjs";
import { stillLoading } from "./warehouses.mjs";
import { leaveVentureMarket, ventureVehicles } from "./ventures.mjs";

/**
 * @typedef {import("./caravan-party.mjs").Being} Being
 * @typedef {import("./caravan-party.mjs").Party} Party
 * @typedef {import("./trade-routes.mjs").Place} Place
 * @typedef {{partyId: string, entrantUuid: string, monthStartTime: number, entered: boolean, enteredTime: number, stayFromTime?: number | null, stayAt: string, stayCpPerDay: number, staySettled: boolean, payerUuid: string, vehicleUuids: string[]}} Visit
 * @typedef {{id: string, kind: string, category: string, partyId: string, entrantUuid: string, actorUuid: string, status: string}} QueuedDay
 * @typedef {{key: string, visit: Visit, leavers: Being[], stayers: Being[], payer: Being, days: number, cp: number, queued: string[], vehicles: Being[]}} Leaving one visit the caravan's people stand in; `cp` the stay so far, `vehicles` those the visit came with that go
 * @typedef {{key: string, goes: boolean, stayGp: number | null}} Typed what a Judge's board says of one visit
 * @typedef {{error: string, [detail: string]: unknown}} Refusal
 */

const TRIP_PREFIX = `${LANG}.trip`;
const loc = makeLoc(TRIP_PREFIX);
const CP_PER_GP = 100;
const gold = (/** @type {number} */ cp) => gpText(cp / CP_PER_GP);
const names = (/** @type {{name: string}[]} */ people) => people.map(({ name }) => name).join(", ");

const vehiclesOf = /** @type {(visit: Visit) => Being[]} */ (/** @type {unknown} */ (ventureVehicles));
const leave = /** @type {(market: Place, request: object, given: {parting: object | null, passes: boolean}) => Promise<Refusal | {error?: undefined, stay: {gp: number} | null}>} */ (/** @type {unknown} */ (leaveVentureMarket));
const rosterOf = /** @type {(id: string) => Being[]} */ (/** @type {unknown} */ (partyMembers));
const servantsOf = (/** @type {Being} */ actor) => Object.values(/** @type {Record<string, Being[]>} */ (/** @type {unknown} */ (hirelingsOf(/** @type {never} */ (actor))))).flat();

/** @type {(market: Place) => {ventures: Visit[], actions: QueuedDay[]}} */
const bookOf = (market) => /** @type {{system: {market?: {goods?: {ventures: Visit[], actions: QueuedDay[]}}}}} */ (/** @type {unknown} */ (market)).system.market?.goods ?? { ventures: [], actions: [] };

/** @type {(visit: Visit, market: Place, gone: Set<string>) => Being[]} who of a visit is at the market and stays: its covenant and those in its service; nobody of a character's own visit */
function stayersOf({ partyId, entrantUuid }, market, gone) {
  if (entrantUuid) return [];
  const all = new Map(rosterOf(partyId).flatMap((member) => [member, ...servantsOf(member)]).map((one) => [one.uuid, one]));
  return [...all.values()].filter((one) => !gone.has(one.uuid) && coinReach(/** @type {never} */ (one), /** @type {never} */ (market)).can);
}

/** @type {(day: QueuedDay) => string} a queued day in words, the good or the kind of day */
const dayName = ({ kind, category }) => {
  const day = game.i18n.localize(`${LANG}.ventures.kind.${kind}`);
  return category ? `${day}, ${/** @type {{label?: string} | null} */ (merchandiseFor(category))?.label ?? category}` : day;
};

/**
 * The visits a caravan's people stand in at the market they set out from.
 * @param {Place} market
 * @param {Party} party
 * @param {(actor: Being) => boolean} [mayPay] whose purse this press may open
 * @returns {Leaving[]} none of a visit nobody may pay for
 */
export function leavingsAt(market, party, mayPay = () => true) {
  const people = peopleOf(party);
  const gone = new Set(people.map(({ uuid }) => uuid));
  const { ventures, actions } = bookOf(market);
  if (!ventures.length) return [];
  const monthStart = /** @type {number} */ (marketMonthStart());
  /** @type {Map<Visit, Being[]>} */
  const held = new Map();
  for (const person of people) {
    // One who is no player's and serves nobody trades in the visit the Judge entered them for.
    const partyId = covenantOf(person) ?? ventures.find(({ entered, payerUuid }) => entered && payerUuid === person.uuid)?.partyId ?? null;
    const key = partyId === null ? null : ventureKey({ ventures, actions }, { partyId, actorUuid: person.uuid, monthStart });
    const visit = key && ventures.find((row) => row.entered && row.monthStartTime === monthStart && row.partyId === key.partyId && row.entrantUuid === key.entrantUuid);
    if (visit) held.set(visit, [...held.get(visit) ?? [], person]);
  }
  const rolling = new Set(mountsOf(people).map(({ uuid }) => uuid));
  return [...held].flatMap(([visit, leavers]) => {
    const purses = leavers.filter(mayPay);
    const payer = purses.find(({ uuid }) => uuid === visit.payerUuid) ?? purses.find(({ type }) => type === "character");
    if (!payer) return [];
    const stayers = stayersOf(visit, market, gone);
    const { days, cp } = stayOwed({ cpPerDay: visit.stayCpPerDay, arrivalDay: dayOfWorldTime(stayStart(visit)), departureDay: dayOfWorldTime(now()) });
    const waiting = actions.filter(({ status, partyId, entrantUuid, actorUuid }) => status === "pending" && partyId === visit.partyId && entrantUuid === visit.entrantUuid && (!stayers.length || gone.has(actorUuid)));
    const vehicles = vehiclesOf(visit).filter(({ uuid }) => rolling.has(uuid));
    return [{ key: `${visit.partyId}|${visit.entrantUuid}`, visit, leavers, stayers, payer, days: visit.staySettled ? 0 : days, cp: visit.staySettled ? 0 : cp, queued: waiting.map((day) => `${dayName(day)} (${people.find(({ uuid }) => uuid === day.actorUuid)?.name ?? names(stayers.filter(({ uuid }) => uuid === day.actorUuid))})`), vehicles }];
  });
}

/**
 * What is left of a visit once its travelers are gone, for the market's own leave: a stayer to pay, and the day's fee
 * without the wagons that went.
 * @param {Leaving} leaving
 */
function partingOf({ visit, leavers, stayers, vehicles }) {
  const gone = new Set(leavers.map(({ uuid }) => uuid));
  const heir = stayers.find(({ uuid, type }) => uuid === visit.payerUuid || type === "character") ?? null;
  const went = new Set(vehicles.map(({ uuid }) => uuid));
  return {
    uuids: [...gone], payerUuid: gone.has(visit.payerUuid) ? heir?.uuid ?? "" : visit.payerUuid,
    vehicleUuids: visit.vehicleUuids.filter((uuid) => !went.has(uuid)),
    stayCpPerDay: Math.max(0, visit.stayCpPerDay - stayFeeOf(/** @type {never[]} */ (vehicles), visit.stayAt)),
  };
}

/** Say on a card what setting out did: each stay paid, who left and who stays, the days that come to nothing, and the visits left to others to end. */
async function postLeft(/** @type {Place} */ market, /** @type {Party} */ party, /** @type {{left: {leaving: Leaving, paidCp: number, byHand: boolean}[], others: Leaving[]}} */ { left, others }) {
  if (!left.length && !others.length) return;
  const lines = left.flatMap(({ leaving: { leavers, stayers, queued } }) => [
    loc(stayers.length ? "goesOn" : "hasLeft", { market: market.name, names: names(leavers), left: names(stayers) }),
    queued.length ? loc("withdrawn", { queued: queued.join("; ") }) : "",
  ]).concat(others.map(({ leavers }) => loc("standsYet", { market: market.name, names: names(leavers) })));
  const content = renderRollCard({
    title: loc("setOut"), subtitle: party.name, lines: [...lines.filter(Boolean), loc("cite.leaving")],
    sections: left.length ? [{ labels: { total: loc("stayHead") }, rows: left.map(({ leaving: { payer, days, cp, visit }, paidCp, byHand }) => ({
      name: payer.name, total: gold(paidCp), detail: loc("stayRow", { days, gp: gold(visit.stayCpPerDay) }), ...(byHand ? { given: loc("byHand", { gp: gold(cp) }) } : {}),
    })) }] : [],
  });
  const whisper = [...new Set([...left.map(({ leaving }) => leaving), ...others].flatMap(({ leavers, stayers }) => [...leavers, ...stayers]).flatMap((one) => judgesAndOwners(/** @type {never} */ (one))))];
  await ChatMessage.create({ content, whisper, speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (left[0]?.leaving.payer ?? others[0]?.payer) }) });
}

/** @type {(board: Typed[], key: string, cp: number) => number} what a visit costs its payer to leave: as typed, or as worked out; nothing where it stands */
function owing(board, key, cp) {
  const said = board.find((one) => one.key === key);
  if (said?.goes === false) return 0;
  return said?.stayGp == null ? cp : Math.round(said.stayGp * CP_PER_GP);
}

/**
 * What stops any one of the visits from ending, asked of them all before the first is paid: goods still being loaded,
 * where a player leaves, or a purse short of all it owes.
 * @param {Place} market
 * @param {Leaving[]} leavings
 * @param {{sumOf: (leaving: Leaving) => number, judge: boolean}} o
 * @returns {Refusal | null}
 */
function refusedAtOnce(market, leavings, { sumOf, judge }) {
  /** @type {Map<string, number>} */
  const owed = new Map();
  for (const leaving of leavings) {
    const { visit, payer, days } = leaving;
    const loading = judge ? null : stillLoading(/** @type {never} */ (bookOf(market).ventures), visit, visit.monthStartTime, now());
    if (loading) return /** @type {Refusal} */ (loading);
    const cp = (owed.get(payer.uuid) ?? 0) + sumOf(leaving);
    owed.set(payer.uuid, cp);
    if (cp > Math.round(spendableGp(/** @type {never} */ (payer), { within: /** @type {never} */ (market) }) * CP_PER_GP)) return { error: "stayShort", gp: cp / CP_PER_GP, days };
  }
  return null;
}

/**
 * Leave the market behind for those who go, their stay paid and their queued days withdrawn. A visit somebody stays
 * for goes on without them. The first refusal stops it, and the trip with it.
 * @param {Place} market
 * @param {Party} party
 * @param {{typed?: Typed[], requestUserId: string | null}} asked `typed` a Judge's board, heeded from a Judge alone
 * @returns {Promise<Refusal | null>}
 */
export async function leaveBehind(market, party, { typed = [], requestUserId }) {
  const board = judgeDeclares(requestUserId) ? typed : [];
  /** @type {{leaving: Leaving, paidCp: number, byHand: boolean}[]} */
  const left = [];
  const mine = leavingsAt(market, party, (actor) => senderOwns(requestUserId, /** @type {never} */ (actor)));
  const others = leavingsAt(market, party).filter(({ key }) => mine.every((one) => one.key !== key));
  let refusal = refusedAtOnce(market, mine, { sumOf: ({ key, cp }) => owing(board, key, cp), judge: judgeDeclares(requestUserId) });
  for (const leaving of mine) {
    const said = board.find(({ key }) => key === leaving.key);
    if (refusal || said?.goes === false) continue;
    const stayGp = said?.stayGp ?? null;
    const answer = await leave(market, { actorUuid: leaving.payer.uuid, stayGp, requestUserId }, { parting: leaving.stayers.length ? partingOf(leaving) : null, passes: true });
    if (answer.error === undefined) left.push({ leaving, paidCp: Math.round((answer.stay?.gp ?? 0) * CP_PER_GP), byHand: stayGp !== null });
    else refusal = answer;
  }
  if (!refusal || left.length) await postLeft(market, party, { left, others });
  return refusal;
}

/** The switch for all of this. */
export const LEAVE_SWITCH = "marketsLeaveOnSetOut";
