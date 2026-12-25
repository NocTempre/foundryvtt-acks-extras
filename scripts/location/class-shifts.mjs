// @ts-check
/**
 * What moves a market's class for some months (JJ p. 112): rows a Judge keeps
 * on the place, each counted from its start and dropped once its months are
 * over (`markets/engine/class-shifts.mjs`). Reads only the clock and its calendar.
 */
import { shiftMarketClass } from "../henchmen/rules/availability.mjs";
import { dateLabel, monthsToDays, secondsPerDay } from "../lib/world-time.mjs";

/** @typedef {{id: string, steps: number, months: number, since: number, note: string}} ClassShift  `steps` classes larger; a minus is smaller */

/** @type {(row: ClassShift) => number} the world time a shift ends; with no month in the calendar it never does */
export const shiftEnds = ({ since, months }) => since + (monthsToDays(months) ?? Infinity) * secondsPerDay();

/** @type {(row: ClassShift, t: number) => boolean} */
const running = (row, t) => row.since <= t && t < shiftEnds(row);

/**
 * A market's class once every running shift has moved it; an unknown class stays unknown.
 * @template {{market: {classShifts?: ClassShift[]} | null}} T
 * @param {T} place
 * @param {(place: T) => number | null} ownOf the class it has with nothing running on it
 * @returns {number | null}
 */
export function movedClass(place, ownOf) {
  const t = game.time.worldTime;
  const steps = (place.market?.classShifts ?? []).reduce((sum, row) => sum + (running(row, t) ? row.steps : 0), 0);
  return /** @type {number | null} */ (shiftMarketClass(ownOf(place), steps));
}

/**
 * The rows as the sheet lists them, each with the date it ends on.
 * @param {unknown[]} rows
 */
export const shiftRows = (rows) => /** @type {ClassShift[]} */ (rows).map((row, index) => {
  const ends = shiftEnds(row);
  return { ...row, index, until: Number.isFinite(ends) ? dateLabel(ends) : "" };
});
