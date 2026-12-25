// @ts-check
/* global game */
/**
 * The dungeon turn and the round, the module's own units of game time.
 *
 * Two counts measure it (RR p. 263, Turns and Rounds): the rounds a turn
 * counts for time-keeping and the turns an hour of game time holds. Both are
 * units of measure stated here as constants, so every reader answers a
 * positive number and none answers null. Each is also a world setting
 * (`roundsPerTurn`, `turnsPerHour`, registered in `module.mjs`): a setting
 * holding a positive whole number stands in for its constant, and a blank or
 * any other figure leaves the constant. A turn's length in seconds is the hour
 * over the turns it holds, and a round's is the turn's over the rounds it
 * counts, each computed from the readers so a setting reaches every figure
 * derived from it. The ruling is in `docs/lib/DECISIONS.md`.
 *
 * This file imports `constants.mjs` and `util.mjs`, neither of which imports a
 * feature, and reads `game` only through a guard, so Node suites and importer
 * bindings may read the same units.
 */
import { MODULE_ID } from "./constants.mjs";
import { positiveFigure } from "./util.mjs";

/** Rounds to a dungeon turn for time-keeping (RR p. 263). */
export const ROUNDS_PER_TURN = 10;
/** Dungeon turns in an hour of game time (RR p. 263). */
export const TURNS_PER_HOUR = 6;

/** Seconds in an hour of game time: the unit the turn's length is measured against. */
export const SECONDS_PER_HOUR = 3600;
/** Hours in a day of game time. */
export const HOURS_PER_DAY = 24;
/** Seconds in a day of game time, for the clock that keeps no calendar of its own. */
export const SECONDS_PER_DAY = SECONDS_PER_HOUR * HOURS_PER_DAY;

/** World setting holding the rounds to a turn; blank leaves `ROUNDS_PER_TURN`. */
export const SETTING_ROUNDS_PER_TURN = "roundsPerTurn";
/** World setting holding the turns to an hour; blank leaves `TURNS_PER_HOUR`. */
export const SETTING_TURNS_PER_HOUR = "turnsPerHour";

/**
 * A registered setting's value, or null (no `game`, key not registered).
 * @param {string} key
 * @returns {unknown}
 */
function settingValue(key) {
  if (typeof game === "undefined") return null;
  const store = /** @type {{settings?: Map<string, unknown>, get: (scope: string, key: string) => unknown} | undefined} */ (/** @type {unknown} */ (game.settings));
  return store?.settings?.has(`${MODULE_ID}.${key}`) ? store.get(MODULE_ID, key) : null;
}

/**
 * A setting as a positive whole number, or null (unregistered, blank, not a number, not whole).
 * @param {string} key
 * @returns {number | null}
 */
function wholeFigure(key) {
  const n = positiveFigure(settingValue(key));
  return Number.isInteger(n) ? n : null;
}

/** Rounds to a dungeon turn for time-keeping: the world's setting where it holds a positive whole number, else `ROUNDS_PER_TURN`. */
export const roundsPerTurn = () => wholeFigure(SETTING_ROUNDS_PER_TURN) ?? ROUNDS_PER_TURN;

/** Dungeon turns in an hour of game time: the world's setting where it holds a positive whole number, else `TURNS_PER_HOUR`. */
export const turnsPerHour = () => wholeFigure(SETTING_TURNS_PER_HOUR) ?? TURNS_PER_HOUR;

/** Dungeon turns in a day of game time. */
export const turnsPerDay = () => turnsPerHour() * HOURS_PER_DAY;

/**
 * Seconds of world time in one dungeon turn. An ACKS `turns` duration is this
 * many seconds on the world clock, never a Foundry combat turn.
 */
export const turnSeconds = () => SECONDS_PER_HOUR / turnsPerHour();

/** Seconds of world time in one round for time-keeping. */
export const roundSeconds = () => turnSeconds() / roundsPerTurn();

/** The page that prints the two counts, in the cookbook's citation form (`extractionCite`). */
export const timeUnitCite = () => "RR p.263";
