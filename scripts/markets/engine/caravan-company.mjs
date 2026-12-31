// @ts-check
/**
 * Who a trader is on the road with: the people and mounts of the caravan they
 * march in, whose covenant each answers to, and whether the caravan has left a
 * market.
 */
import { getFormations, getPartyActor, realMembers } from "../../formation/formation-model.mjs";
import { getMemberActor } from "../../lib/member-speed.mjs";
import { inService } from "../../lib/actor-read.mjs";
import { carrierChain } from "../../lib/attachment.mjs";
import { MODULE_ID } from "../constants.mjs";
import { partyMembers, partyOf } from "./parties.mjs";

/**
 * @typedef {import("./caravan-party.mjs").Being} Being
 * @typedef {import("./caravan-party.mjs").Party} Party
 * @typedef {import("./caravan-trips.mjs").CaravanTrip} CaravanTrip
 * @typedef {import("./caravan-party.mjs").Member} Member
 * @typedef {{isGM: boolean}} Seat
 * @typedef {Pick<CaravanTrip, "from" | "stage"> & Partial<CaravanTrip>} Record
 */

/** The party actor's flag that holds its trip. */
export const TRIP_FLAG = "caravanTrip";

const membersOf = /** @type {(party: Party) => Member[]} */ (/** @type {unknown} */ (realMembers));
const personOf = /** @type {(member: Member) => Being | null} */ (/** @type {unknown} */ (getMemberActor));
const recordOf = /** @type {(party: Party) => {getFlag: (scope: string, key: string) => unknown} | null} */ (/** @type {unknown} */ (getPartyActor));

/** @type {(party: Party) => Being[]} the people of a party who march with it */
export const peopleOf = (party) => membersOf(party).flatMap((member) => (member.left ? [] : personOf(member) ?? []));

/**
 * The caravan an actor marches in: the travel party on a trip that holds them, or null.
 * @param {{uuid: string}} actor
 * @returns {{party: Party, trip: Record, people: Being[]} | null}
 */
export function caravanOf({ uuid }) {
  for (const party of /** @type {Party[]} */ (/** @type {unknown} */ (Object.values(getFormations())))) {
    const trip = /** @type {Record | undefined} */ (recordOf(party)?.getFlag(MODULE_ID, TRIP_FLAG));
    const people = trip ? peopleOf(party) : [];
    if (trip && people.some((person) => person.uuid === uuid)) return { party, trip, people };
  }
  return null;
}

/** @type {(actor: Being) => string | null} the covenant an actor trades under, or null for one who is no player's and serves nobody */
export function covenantOf(actor) {
  const id = String(partyOf(/** @type {never} */ (actor)).id);
  const roster = /** @type {{uuid: string}[]} */ (/** @type {unknown} */ (partyMembers(id)));
  return inService(/** @type {never} */ (actor)) || roster.some(({ uuid }) => uuid === actor.uuid) ? id : null;
}

/**
 * Who goes through a gate with a trader because they came in one caravan: its people, but for those of another covenant.
 * @param {Being} trader
 * @returns {Being[]} the trader first; alone outside a caravan
 */
export function companyOf(trader) {
  const own = String(partyOf(/** @type {never} */ (trader)).id);
  const others = (caravanOf(trader)?.people ?? []).filter((person) => person.uuid !== trader.uuid && [null, own].includes(covenantOf(person)));
  return [trader, ...others];
}

/** @type {(trader: Being, user: Seat) => Being[]} who goes through a gate with a trader, as far as a user may see */
export const travellingWith = (trader, user) => companyOf(trader).filter((person) => person.uuid === trader.uuid || user.isGM || person.testUserPermission(/** @type {never} */ (user), "LIMITED"));

/** @type {(trader: Being, present: Being[], user: Seat) => Being[]} those present, then the rest of the trader's caravan */
export const withCaravan = (trader, present, user) => [...present, ...travellingWith(trader, user).filter(({ uuid }) => present.every((one) => one.uuid !== uuid))];

/** @type {(people: Being[]) => Being[]} what the people ride or are carried by */
export const mountsOf = (people) => people.flatMap((person) => /** @type {Being[]} */ (/** @type {unknown} */ (carrierChain(/** @type {never} */ (person)))));

/**
 * Whether an actor's caravan has left a market since a day of work was posted there.
 * @param {{uuid: string}} actor
 * @param {{uuid: string}} market
 * @param {number} postedTime
 * @returns {boolean}
 */
export function leftSince(actor, market, postedTime) {
  const trip = caravanOf(actor)?.trip;
  if (!trip || trip.stage === "planning") return false;
  const { clock = null, from, stage } = trip;
  if (from === market.uuid) return clock ? postedTime <= clock.at : stage === "underway";
  return stage === "underway" && clock !== null && postedTime < clock.at;
}
