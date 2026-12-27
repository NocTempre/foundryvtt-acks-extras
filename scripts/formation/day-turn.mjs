// @ts-check
/**
 * One party's days close one at a time on this client, and what a hand types
 * over a body's hunger or thirst waits for the day already on its way.
 */
import { keyedLanes } from "../lib/lanes.mjs";

const days = keyedLanes();

/**
 * Run `run` once every day this party is closing has closed. Never called from inside a day's own close.
 * @template T
 * @param {string | undefined} formationId
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export const afterTheDay = (formationId, run) => days(formationId, run);
