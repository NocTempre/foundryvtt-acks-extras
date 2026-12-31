// @ts-check
/** The clock a trader's days at a market are laid out on: the dedicated activity's hours (RR p. 373) on the world's calendar. */
import { paceFigures } from "../../lib/movement-scales.mjs";
import { daysUntil, dayOfWorldTime, secondsPerDay, spanSeconds } from "../../lib/world-time.mjs";

/**
 * The calendar's day and how much of it a dedicated activity takes; the whole of it while its hours are not imported.
 * @returns {{day: number, length: number, dayOf: (time: number) => number | null}}
 */
export function dedicatedDay() {
  const day = secondsPerDay();
  const { hours } = paceFigures("dedicated");
  const length = hours === null ? null : spanSeconds(hours, "hour");
  return { day, length: Math.min(day, length ?? day), dayOf: dayOfWorldTime };
}

/**
 * How long until a day's work is over: whole days, and the hours where it is over within one.
 * @param {number} time
 * @param {number} [t]
 * @returns {{days: number, hours: number | null}}
 */
export function workLeft(time, t = Math.floor(game.time.worldTime)) {
  const left = time - t;
  const hour = spanSeconds(1, "hour");
  return { days: Math.max(0, daysUntil(time, t)), hours: hour !== null && left > 0 && left < secondsPerDay() ? Math.ceil(left / hour) : null };
}
