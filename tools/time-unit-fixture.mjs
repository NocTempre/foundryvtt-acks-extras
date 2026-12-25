/**
 * The dungeon turn's two counts and what follows from them, as a test reads
 * them: the figures of `scripts/lib/time-unit.mjs` itself, so an assertion
 * moves with the unit and states no second copy of a count. An invented world
 * calendar stands with them, for a suite whose code reads one.
 */
import { ROUNDS_PER_TURN, SECONDS_PER_HOUR, TURNS_PER_HOUR } from "../scripts/lib/time-unit.mjs";

/** The unit's two counts: rounds to a turn, and turns to an hour. */
export const TIME_COUNTS = Object.freeze({ roundsPerTurn: ROUNDS_PER_TURN, turnsPerHour: TURNS_PER_HOUR });
/** A turn's seconds: an hour over the turns it holds. */
export const TURN_SECONDS = SECONDS_PER_HOUR / TURNS_PER_HOUR;
/** A round's seconds: a turn's over the rounds it counts. */
export const ROUND_SECONDS = TURN_SECONDS / ROUNDS_PER_TURN;

/** The invented calendar's lengths. */
export const DAY = 86_400;
export const MONTH_DAYS = 30;
export const MONTHS = 12;
const HOUR = 3600;
const MINUTE = 60;

/** An invented calendar in core's shape: twelve months of thirty days, `day` of the year and `dayOfMonth` counted from 0. */
export const CALENDAR = {
  months: { values: Array.from({ length: MONTHS }, (_, i) => ({ name: `m${i}`, days: MONTH_DAYS })) },
  days: { hoursPerDay: 24, minutesPerHour: 60, secondsPerMinute: 60, daysPerYear: MONTH_DAYS * MONTHS },
  /** @param {number} t */
  timeToComponents(t) {
    const total = Math.floor(t / DAY);
    const rest = t - total * DAY;
    const year = Math.floor(total / (MONTH_DAYS * MONTHS));
    const day = total - year * MONTH_DAYS * MONTHS;
    return {
      year,
      day,
      month: Math.floor(day / MONTH_DAYS),
      dayOfMonth: day % MONTH_DAYS,
      leapYear: false,
      hour: Math.floor(rest / HOUR),
      minute: Math.floor((rest % HOUR) / MINUTE),
      second: rest % MINUTE,
    };
  },
  componentsToTime({ year = 0, day = 0 }) {
    return (year * MONTH_DAYS * MONTHS + day) * DAY;
  },
};
