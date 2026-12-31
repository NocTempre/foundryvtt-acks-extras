// @ts-check
/* global game */
/**
 * What a night's throw found, kept from the players until its hour. The throw is made before a rest's hours run
 * (JJ p. 41), and every client holds the party's record, so what was met waits on the Judge's whispered card: the hour
 * the count stops at, which the Judge may move, and the entry the Judge's feed gets then.
 */
import { MODULE_ID } from "./constants.mjs";
import { getFormation, patchFormation } from "./formation-model.mjs";
import { addSighting } from "./sighting-store.mjs";
import { storedTravelOf, travelOf } from "./travel-state.mjs";
import { rollNightEncounters } from "./encounter-card.mjs";
import { clockReading, dawnAfter } from "../lib/world-time.mjs";

/** The flag on the Judge's card: `{party, at, entry}`, gone once its hour has come. */
const MET_FLAG = "restMet";

/** @typedef {{party: string, at: number, entry: Parameters<typeof addSighting>[1]}} Met `at` is a world time */

const now = () => /** @type {{worldTime: number}} */ (/** @type {unknown} */ (game.time)).worldTime;

/** @typedef {{encounter?: {formationId?: string}, restMet?: Met | null, restMetAt?: number}} CardFlags */
const flagsOf = (/** @type {ChatMessage.Implementation} */ card) => {
  const { flags } = /** @type {{flags?: Record<string, CardFlags | undefined>}} */ (/** @type {unknown} */ (card));
  return flags?.[MODULE_ID];
};
const metOf = (/** @type {ChatMessage.Implementation} */ card) => flagsOf(card)?.restMet ?? null;
/** @typedef {{id: string, name: string}} Party */
export const partyOf = (/** @type {string | null} */ id) => (id ? /** @type {Party | null} */ (/** @type {unknown} */ (getFormation(id))) : null);

/** The cards of what a party has yet to meet tonight, the soonest first. */
const metCards = (/** @type {string | null} */ party) => /** @type {ChatMessage.Implementation[]} */ (/** @type {unknown} */ (game.messages.contents))
  .map((card) => ({ card, met: metOf(card) }))
  .flatMap(({ card, met }) => {
    if (!met) return [];
    return met.party === party ? [{ card, met }] : [];
  })
  .sort((a, b) => a.met.at - b.met.at);

/** The hours of the coming or current night: when it falls, when it ends, and an hour's length. Null where the clock keeps no hours. */
function nightNow() {
  const reading = clockReading();
  if (!reading) return null;
  const { hoursPerDay, secondsPerHour, dawn, dusk } = reading;
  const ends = dawnAfter(now());
  return { ends, hour: secondsPerHour, falls: ends - ((((dawn - dusk) % hoursPerDay) + hoursPerDay) % hoursPerDay) * secondsPerHour };
}

/**
 * Whether the encounters of the night before the next dawn are thrown for.
 * @param {{nightThrown?: number}} day
 * @param {number} [at] a moment of that night, now where none is given
 */
export const nightIsThrown = (day, at = now()) => Boolean(day.nightThrown) && day.nightThrown === dawnAfter(at);

/**
 * The moment the n-th hour after dusk stands for: its start, or its end where the rest begins inside it.
 * @param {number} n
 * @param {{falls: number, ends: number, hour: number}} night
 * @param {number} from when the rest begins
 */
export function momentOf(n, { falls, ends, hour }, from) {
  const starts = falls + (n - 1) * hour;
  if (starts > from) return starts;
  return starts + hour < ends ? starts + hour : from;
}

/**
 * Throw for the night a rest runs into, once a night.
 * @param {string | null} party
 * @param {number} seconds how long the rest is
 */
export async function throwAhead(party, seconds) {
  const formation = partyOf(party);
  const night = nightNow();
  const from = now();
  // An hour that went by awake is over: the Judge is told, and no later rest stops for it.
  if (party) await releaseMet(party, from - 1);
  if (!party || !formation || !night || from + seconds <= night.falls || nightIsThrown(/** @type {{day: {nightThrown?: number}}} */ (/** @type {unknown} */ (travelOf(formation))).day)) return;
  await rollNightEncounters(formation, {
    gone: Math.max(0, Math.floor((from - night.falls) / night.hour)),
    keep: async (/** @type {ChatMessage.Implementation} */ card, /** @type {unknown} */ when, /** @type {Met["entry"]} */ entry) => {
      const hour = /** @type {{key: string, n: number}[]} */ (when).find(({ key }) => key === "hourDusk")?.n;
      if (hour === undefined) await addSighting(/** @type {object} */ (partyOf(party)), entry);
      else await card.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${MET_FLAG}`]: { party, at: momentOf(hour, night, from), entry } }));
    },
  });
  await patchFormation(party, (/** @type {object} */ record) => {
    const t = /** @type {{day: object}} */ (/** @type {unknown} */ (storedTravelOf(record)));
    /** @type {{travel?: unknown}} */ (record).travel = { ...t, day: { ...t.day, nightThrown: night.ends } };
  });
}

/** The world's time a party's rest has to stop at, or null. */
export const nextMet = (/** @type {string | null} */ party) => metCards(party)[0]?.met.at ?? null;

/** Move the soonest of what a party meets to another moment. */
export async function moveMet(/** @type {string | null} */ party, /** @type {number} */ at) {
  await metCards(party)[0]?.card.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${MET_FLAG}.at`]: at }));
}

/**
 * Give the Judge's feed what the party has met by a moment, or all of it.
 * @param {string} party
 * @param {number} [until] a world time
 */
export async function releaseMet(party, until = Infinity) {
  for (const { card, met } of metCards(party)) {
    if (met.at > until) continue;
    await card.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${MET_FLAG}`]: null, [`flags.${MODULE_ID}.restMetAt`]: met.at }));
    await addSighting(/** @type {object} */ (partyOf(party)), met.entry);
  }
}

/** Tell the Judge's window that a card's encounter is met now. */
export const markMet = (/** @type {ChatMessage.Implementation} */ card) => card.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.restMetAt`]: now() }));

const isMetNow = (/** @type {CardFlags | undefined} */ flags, /** @type {string | null} */ party) => flags?.restMetAt === now() && (flags.encounter?.formationId ?? null) === party;

/** The Judge's card of what a party meets at this very moment, or null. */
export const metNow = (/** @type {string | null} */ party) => /** @type {ChatMessage.Implementation[]} */ (/** @type {unknown} */ (game.messages.contents))
  .findLast((card) => isMetNow(flagsOf(card), party)) ?? null;
