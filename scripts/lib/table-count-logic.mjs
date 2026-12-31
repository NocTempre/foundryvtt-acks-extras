// @ts-check
/**
 * What the table's question and the count of hours decide, Foundry-free: who still has to answer, when everybody has
 * agreed, how far a running count is and which hours it draws. `table-count.mjs` keeps the record and hands it in.
 */
import { SECONDS_PER_HOUR } from "./time-unit.mjs";

/** How long one hour of the world runs on the screen, in milliseconds. A choice of the module's, no book's. */
export const PACE = 1500;

/** The key the Judges answer under, whichever of them presses. */
export const JUDGE = "judge";

/** @typedef {"yes" | "no"} Answer */
/** @typedef {{id: string | null, isGM: boolean, name?: string | null, active?: boolean}} Person a user, as far as the question reads one */
/** @typedef {{from: number, to: number}} Leg one stretch of the world's clock the count has passed */
/** @typedef {{players: {id: string, names: string[]}[], judge: string[], away: string[]}} Seats who is asked: the players and their characters, the characters the Judge answers for, and the parties nobody connected plays in */
/**
 * What is asked or counted, one for the world. Every client holds it, so it says nothing that only the Judge may know.
 * @typedef {object} Count
 * @property {string} id
 * @property {string} kind which feature asked (`defineCount`)
 * @property {"asking" | "running" | "ending" | "stopped"} phase `ending` while the last hours are written to the clock
 * @property {string | null} party the party whose time it is
 * @property {string} by who asked, as they answer: a user's id, or `JUDGE`
 * @property {string} who the name the question opens with
 * @property {number} seconds how long all of it is; 0 where nobody has said yet
 * @property {number} startedAt the server's time the count began to run, in milliseconds
 * @property {number} from the world's time it began to run at
 * @property {number} [putAt] the world's time the question was put at
 * @property {Leg[]} legs what has passed already
 * @property {Record<string, Answer>} answers
 * @property {string} [halted] the player who stopped it, where one did
 * @property {Record<string, unknown>} args what the feature needs to finish it
 */

/** The seconds a count has passed in the legs behind it. */
export const passed = (/** @type {Pick<Count, "legs">} */ { legs }) => legs.reduce((sum, { from, to }) => sum + to - from, 0);

/** The seconds still to run. */
export const left = (/** @type {Pick<Count, "legs" | "seconds">} */ count) => Math.max(0, count.seconds - passed(count));

/**
 * The keys that have to agree. The Judge is asked for characters nobody connected plays, where they asked themselves, and where no player besides the asker is there to ask.
 * @param {Seats} seats
 * @param {string} by
 * @returns {string[]}
 */
export const askedKeys = ({ players, judge }, by) => [...players.map(({ id }) => id), ...(judge.length > 0 || by === JUDGE || players.every(({ id }) => id === by) ? [JUDGE] : [])];

/**
 * Whether the count may start: it has a length, and everybody asked has said to go on.
 * @param {Count} count
 * @param {Seats} seats
 */
export const agreed = (count, seats) => left(count) > 0 && askedKeys(seats, count.by).every((key) => count.answers[key] === "yes");

/**
 * How many seconds of the world a running count has shown, held to its length.
 * @param {Count} count
 * @param {number} now the server's time
 */
export const shownSeconds = (count, now) => Math.min(left(count), Math.max(0, ((now - count.startedAt) / PACE) * SECONDS_PER_HOUR));

/**
 * The server's time a running count reaches a moment of the world at.
 * @param {Count} count
 * @param {number} world
 */
export const reachedAt = (count, world) => count.startedAt + ((world - count.from) / SECONDS_PER_HOUR) * PACE;

/**
 * The hours a count draws, each with the world's time it ends at and whether it has passed.
 * @param {Count} count
 * @param {number} shown the seconds the running leg has shown
 * @returns {{at: number, passed: boolean}[]}
 */
export function hoursOf(count, shown) {
  const done = passed(count);
  return Array.from({ length: Math.ceil(count.seconds / SECONDS_PER_HOUR) }, (_, n) => {
    const end = Math.min((n + 1) * SECONDS_PER_HOUR, count.seconds);
    return { at: count.from + end - done, passed: end <= done + shown };
  });
}

/** Seconds as hours, to a tenth. */
export const inHours = (/** @type {number} */ seconds) => Math.round((seconds / SECONDS_PER_HOUR) * 10) / 10;

/** The hours still to run as the window says them: what is passed and what is left add up to the whole it shows. */
export const hoursLeft = (/** @type {Count} */ count) => Math.max(0, Math.round((inHours(count.seconds) - inHours(passed(count))) * 10) / 10);
