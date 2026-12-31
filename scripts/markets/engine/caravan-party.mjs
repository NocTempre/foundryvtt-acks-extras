// @ts-check
/**
 * A travel party as a caravan's trip reads it: the formation and vehicle
 * features' own functions, with the shapes the trip counts on.
 */
import { countryAt } from "../../battlemap/country.mjs";
import { campSupplies, travelReadout } from "../../formation/formation-view.mjs";
import * as model from "../../formation/formation-model.mjs";
import { cadenceFor, spendJourneyMiles, throwDayNavigation } from "../../formation/journey.mjs";
import { closeDay } from "../../formation/day-close.mjs";
import { userOwnsMember } from "../../formation/membership.mjs";
import { requestBringIn, requestTakeOut } from "../../formation/player-requests.mjs";
import { sightingLines } from "../../formation/sightings.mjs";
import { sightingsOf } from "../../formation/sighting-store.mjs";
import { setDayKind, setJourneyMode } from "../../formation/travel.mjs";
import { DAY_KINDS, mapReadingAt, travelOf } from "../../formation/travel-state.mjs";
import { rootCarrierOf } from "../../lib/attachment.mjs";
import { dawnAfter } from "../../lib/world-time.mjs";
import { reinsOf } from "../../vehicles/occupants.mjs";
import { holdOf } from "../../vehicles/hold.mjs";
import { isEngine } from "../../vehicles/engine.mjs";

/**
 * @typedef {import("../rules/route-line.mjs").Point} Point
 * @typedef {{id: string, name: string, toObject: () => object, flags: Record<string, Record<string, {tripId?: string}> | undefined>, system: {quantity?: number, weight6?: number}, update: (changes: object) => Promise<unknown>}} Good
 * @typedef {{id: string, uuid: string, name: string, img: string, type: string, system: {kind?: string, draft?: number | null, speeds?: {tiers?: {maxLoadStone: number, feetPerTurn: number}[]}}, items: Iterable<Good> & {get: (id: string) => Good | undefined}, isOwner: boolean, testUserPermission: (user: unknown, level: string) => boolean}} Being
 * @typedef {Being & {getFlag: (scope: string, key: string) => unknown, setFlag: (scope: string, key: string, value: object) => Promise<unknown>, unsetFlag: (scope: string, key: string) => Promise<unknown>}} PartyActor
 * @typedef {{actorId: string, left?: boolean}} Member
 * @typedef {{ground?: string, road?: string}} Ground
 * @typedef {{id: string, name: string, sceneId: string | null, tokenId: string | null, actorId: string | null, travel?: Ground & {override?: object, encounterTerrain?: string}}} Party
 * @typedef {{mode: string, dayCount: number, day: {hours: number, kind: string}, lost: {phase: string | null}}} Travel
 * @typedef {{i: number, j: number, road?: string | null, ground?: string | null, encounterTerrain?: string | null}} Reading
 * @typedef {{x: number, y: number, width: number, height: number, update: (changes: object, options: object) => Promise<unknown>}} Token
 * @typedef {{day: number, kind: string, secret: boolean, summary: string, at: number}} Sighting
 * @typedef {{label?: string, i: number, j: number, map: Reading, road: string | undefined, winding: number}} Trace
 * @typedef {{scene: Scene | null, trace?: Trace, reading?: Reading | null, anchor: Point | null, crossings: number, pace: number | null, throws: boolean, clock: boolean}} Walked
 * @typedef {{
 *   getFormations: () => Record<string, Party>, getFormation: (id: string) => Party | null, patchFormation: (id: string, change: (record: Party) => void) => Promise<unknown>, getPartyActor: (party: Party) => PartyActor | null,
 *   getPartyToken: (party: Party) => Token | null, ensurePartyToken: (party: Party, scene: Scene, x: number, y: number) => Promise<unknown>,
 *   realMembers: (party: Party) => Member[], getMemberActor: (member: Member) => Being | null, memberPace: (party: Party, member: Member) => number | null,
 *   carrierSpeedFor: (carrier: Being, party: Party, o?: {adding?: number}) => number | null, partySpeed: (party: Party, o: {dark: boolean}) => number | null, vesselOf: (party: Party) => Being | null,
 *   rootCarrierOf: (actor: Being) => Being | null, isEngine: (actor: Being | null) => boolean, isCasualty: (actor: Being, member: Member) => boolean, reinsOf: (vehicle: Being) => {held: boolean, driving: boolean}, dawnAfter: (at: number) => number, holdOf: (vehicle: Being) => {capacity: number | null, used: number} | null,
 *   travelReadout: (party: Party, feet: number, o: {zoneIds: string[], driving?: boolean}) => {milesPerDay?: number | null, budget?: {hours?: number | null}},
 *   travelOf: (party: Party) => Travel, setJourneyMode: (id: string, mode: string) => Promise<unknown>, setDayKind: (id: string, kind: string, o: {override: boolean}) => Promise<unknown>, dayKinds: Readonly<Record<string, {label: string, travels: boolean}>>, mapReadingAt: (scene: Scene, point: Point, o: {at: number}) => Reading,
 *   countryAt: (scene: Scene, point: Point) => {ground?: string | null, road?: string | null, territory?: string | null}, cadenceFor: (territory: string, scene: Scene | null) => {miles?: number | null},
 *   spendJourneyMiles: (id: string, miles: number, o: Walked) => Promise<unknown>, throwDayNavigation: (id: string) => Promise<unknown>,
 *   closeDay: (party: Party | null, word?: {sea?: {miles?: number}, clock?: boolean}) => Promise<{miles?: number} | null>,
 *   sightingsOf: (party: Party) => Sighting[], sightingLines: (entry: Sighting) => string[], campSupplies: (party: Party, travel: Travel) => {forecast: {foodDays: number | null}},
 *   userOwnsMember: (party: Party, user: unknown) => boolean, requestBringIn: (party: Party, actor: Being) => Promise<unknown>, requestTakeOut: (party: Party, actorId: string) => Promise<unknown>,
 * }} Formation
 */

const { getFormations, getFormation, patchFormation, getPartyActor, getPartyToken, ensurePartyToken, realMembers, getMemberActor, memberPace, carrierSpeedFor, partySpeed, vesselOf, isCasualty } = model;

/** What a trip asks of the party that makes it. */
export const formation = /** @type {Formation} */ (/** @type {unknown} */ (Object.freeze({
  getFormations, getFormation, patchFormation, getPartyActor, getPartyToken, ensurePartyToken, realMembers, getMemberActor, memberPace, carrierSpeedFor, partySpeed, vesselOf,
  rootCarrierOf, isEngine, isCasualty, reinsOf, dawnAfter, holdOf, travelReadout, travelOf, setJourneyMode, setDayKind, dayKinds: DAY_KINDS, mapReadingAt, countryAt, cadenceFor, spendJourneyMiles, throwDayNavigation, closeDay,
  sightingsOf, sightingLines, campSupplies, userOwnsMember, requestBringIn, requestTakeOut,
})));
