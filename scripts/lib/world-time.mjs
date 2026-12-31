// @ts-check
/* global game, Hooks */
/**
 * The module's world-clock policy — the one switch deciding whether this module
 * writes to `game.time`, the one place features WATCH it from, and the one
 * reading of what hour the clock says it is.
 *
 * Two features move the clock: formation's dungeon turns and the location
 * sheet's "Advance 1 week" fallback. Both write through `game.time.advance`, so
 * one setting answers whether this module drives the clock or another module
 * owns it; it is registered once (module.mjs) and read from here by both.
 *
 * Whether it is DARK is read here too: the calendar keeps no sunrise, so the two
 * hours that bound the dark are the world's settings, and a feature asks
 * `clockReading()` (or `isNightNow`, which puts the Judge's word on the hour
 * over it) rather than keeping a boundary of its own. The dawn
 * (`untilNextDawn`), the calendar day and the calendar's season (`calendarDay`,
 * `calendarSeason`) are read here for the same reason.
 *
 * The calendar's units and their arithmetic live here too: the day, the week,
 * the average month and the month's boundaries (the section after
 * `dayOfWorldTime`). The calendar is Foundry's (`game.time.calendar`); the
 * module holds no month of its own, so a month a feature counts is one of the
 * three readings that section names. Each reader pairs a pure `...Of` half,
 * which takes the calendar last, with a bound half that reads the live one.
 */
import { MODULE_ID } from "./constants.mjs";
import { isPrimaryGM } from "./util.mjs";
import { HOURS_PER_DAY, SECONDS_PER_DAY, SECONDS_PER_HOUR, roundSeconds, turnSeconds } from "./time-unit.mjs";
import { notifyGuidance } from "./notify.mjs";
import { simpleCalendarSeason } from "./simple-calendar.mjs";

/** @typedef {{hoursPerDay?: unknown, minutesPerHour?: unknown, secondsPerMinute?: unknown, daysPerYear?: unknown, values?: unknown[]}} CalendarDays The calendar's day division and weekday list. */
/** @typedef {{name?: string, days?: unknown, leapDays?: unknown}} CalendarMonth One entry of a calendar's month list. */
/** @typedef {{year: number, month: number, day: number, dayOfMonth: number, leapYear?: unknown}} CalendarComponents What `timeToComponents` answers; `day` is the day of the year and `dayOfMonth` counts from 0. */
/**
 * A calendar as this file reads it: core's, or a stand-in that states less.
 * @typedef {object} CalendarLike
 * @property {CalendarDays | null} [days]
 * @property {{values?: CalendarMonth[]} | null} [months]
 * @property {{yearZero?: unknown} | null} [years]
 * @property {{values?: {name?: unknown}[]} | null} [seasons]
 * @property {(time: number) => CalendarComponents} [timeToComponents]
 * @property {(components: Record<string, number>) => number} [componentsToTime]
 */
/**
 * A calendar that can bound a month: `usableCalendarOf`'s answer.
 * @typedef {object} UsableCalendar
 * @property {CalendarDays} days
 * @property {{values: CalendarMonth[]}} months
 * @property {(time: number) => CalendarComponents} timeToComponents
 * @property {(components: Record<string, number>) => number} componentsToTime
 */
/** @typedef {{month: number, day: number}} DateOfYear A date of the year: the month's index and the day of it counted from 0. */
/** @typedef {{hour: number, minute?: unknown, second?: unknown, hoursPerDay: number, dawn: number, secondsPerHour?: number}} DawnReading What the dawn arithmetic reads of a `clockReading()`. */
/** @typedef {{hour: number, minute: number, second: number, hoursPerDay: number, secondsPerHour: number, dawn: number, dusk: number, dark: boolean}} ClockReading */

/** Minutes in the generic hour, which `secondsToNextDawn` divides it into. */
const MINUTES_PER_HOUR = 60;
/** Parts the day is divided into for a blank dawn (one part in) and dusk (all but one part in), `darkBounds`. */
const DAY_QUARTERS = 4;
/** Years ahead of the one holding a time that `dateOnOrAfterOf` searches for a date. */
const DATE_SEARCH_YEARS = 3;

/**
 * The world's settings as this file reads them: the module's own keys are not in Foundry's setting types.
 * @returns {{get: (scope: string, key: string) => unknown}}
 */
function settingStore() {
  return /** @type {ReturnType<typeof settingStore>} */ (/** @type {unknown} */ (game.settings));
}

/**
 * Core's clock, whose calendar, components and world time are each read where they might be missing (Node tooling keeps no game).
 * @returns {{calendar?: CalendarLike | null, components?: {hour?: unknown, minute?: unknown, second?: unknown, season?: number} | null, worldTime?: number} | null}
 */
function clock() {
  return typeof game === "undefined" ? null : game.time;
}

/** @returns {typeof game.user | null} the seat's user, null before the game exists */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * Core's localizer, missing where no game is loaded.
 * @returns {{localize?: (key: string) => string} | undefined}
 */
function i18nNow() {
  return typeof game === "undefined" ? undefined : game.i18n;
}

/** World setting gating every `game.time.advance` this module performs of its own accord; a clock the Judge sets by hand is not one. */
export const SETTING_ADVANCE_WORLD_TIME = "advanceWorldTime";

/**
 * True when this module may move the world clock.
 * @returns {boolean}
 */
export const mayAdvanceWorldTime = () => Boolean(settingStore().get(MODULE_ID, SETTING_ADVANCE_WORLD_TIME));

/**
 * World setting naming the hour it gets light, on the calendar's own clock.
 * Left blank it stands at the day's quarter point (`darkBounds`).
 */
export const SETTING_DAWN_HOUR = "dawnHour";
/**
 * World setting naming the hour it gets dark, on the calendar's own clock.
 * Left blank it stands at the day's three-quarter point (`darkBounds`).
 */
export const SETTING_DUSK_HOUR = "duskHour";

/**
 * Where the dark begins and ends on a day of `hoursPerDay` hours: the two
 * stated hours, a blank one standing at a quarter or three quarters of the
 * day. A stated hour is kept inside the day.
 * @param {unknown} hoursPerDay
 * @param {{dawn?: unknown, dusk?: unknown}} [stated] the two settings' values
 * @returns {{dawn: number, dusk: number}}
 */
export function darkBounds(hoursPerDay, { dawn = null, dusk = null } = {}) {
  const day = Number(hoursPerDay) || HOURS_PER_DAY;
  /**
   * @param {unknown} value
   * @param {number} fallback
   * @returns {number}
   */
  const stated = (value, fallback) => {
    const n = Number(value);
    return value == null || value === "" || !Number.isFinite(n) ? fallback : Math.min(Math.max(n, 0), day);
  };
  return { dawn: stated(dawn, day / DAY_QUARTERS), dusk: stated(dusk, (day * (DAY_QUARTERS - 1)) / DAY_QUARTERS) };
}

/**
 * Whether an hour of the clock falls after dark. Light runs from `dawn` up to
 * `dusk`; a dusk before its dawn runs the light over midnight instead, which is
 * what a Judge who stated them that way round meant. Equal figures make a day
 * with no dark. Null for anything that is not an hour.
 * @param {unknown} hour
 * @param {{dawn: unknown, dusk: unknown}} bounds
 * @returns {boolean | null}
 */
export function isDarkAt(hour, { dawn, dusk }) {
  const h = Number(hour);
  if (typeof dawn !== "number" || typeof dusk !== "number" || ![h, dawn, dusk].every(Number.isFinite)) return null;
  if (dawn === dusk) return false;
  const light = dawn < dusk ? h >= dawn && h < dusk : h >= dawn || h < dusk;
  return !light;
}

/**
 * What the world clock says: the hour, minute and second, the day's length, the
 * seconds in an hour, the dark's bounds from the settings, and whether it is
 * dark now. Null when the clock keeps no calendar to read an hour from.
 * @returns {ClockReading|null}
 */
export const clockReading = () => readingOf(clock()?.components ?? null);

/**
 * `clockReading` for another moment of the world.
 * @param {number} at world seconds
 * @returns {ClockReading|null}
 */
export const clockReadingAt = (at) => readingOf(/** @type {{timeToComponents?: (time: number) => {hour?: unknown, minute?: unknown, second?: unknown}} | null | undefined} */ (clock()?.calendar)?.timeToComponents?.(at) ?? null);

/**
 * @param {{hour?: unknown, minute?: unknown, second?: unknown} | null} components
 * @returns {ClockReading|null}
 */
function readingOf(components) {
  const days = clock()?.calendar?.days;
  const hoursPerDay = Number(days?.hoursPerDay);
  const hour = Number(components?.hour);
  if (!Number.isFinite(hoursPerDay) || !Number.isFinite(hour)) return null;
  const bounds = darkBounds(hoursPerDay, {
    dawn: settingStore().get(MODULE_ID, SETTING_DAWN_HOUR),
    dusk: settingStore().get(MODULE_ID, SETTING_DUSK_HOUR),
  });
  const secondsPerHour = Number(days?.minutesPerHour) * Number(days?.secondsPerMinute) || SECONDS_PER_HOUR;
  return {
    hour,
    minute: Number(components?.minute) || 0,
    second: Number(components?.second) || 0,
    hoursPerDay,
    secondsPerHour,
    ...bounds,
    dark: Boolean(isDarkAt(hour, bounds)),
  };
}

/**
 * A clock reading as `HH:MM`, each part padded to two digits. Empty for no
 * reading, the world that keeps no calendar. Pure.
 * @param {{hour: number, minute: number}|null} [reading] `clockReading()`'s answer; defaults to the clock now
 * @returns {string}
 */
export function clockText(reading = clockReading()) {
  if (!reading) return "";
  /**
   * @param {number} n
   * @returns {string}
   */
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(reading.hour)}:${pad(reading.minute)}`;
}

/**
 * Whether it is after dark by the Judge's word on the hour, else by the clock.
 * `word` is `"day"` or `"night"` when the Judge stated the hour, which wins over
 * the clock; any other word (`"clock"`, blank, unknown) follows `dark`, the
 * clock's answer (`clockReading().dark`). A null `dark`, with no clock to ask,
 * reads as day. Pure.
 * @param {unknown} word
 * @param {unknown} [dark]
 * @returns {boolean}
 */
export function isNightOf(word, dark = null) {
  if (word === "night") return true;
  if (word === "day") return false;
  return Boolean(dark);
}

/**
 * `isNightOf` the live world clock: the ONE reader of whether the party, a
 * journey or a city board stands after dark. `word` is the Judge's word on that
 * mode's hour, omitted for a mode that has none.
 * @param {unknown} [word]
 * @returns {boolean}
 */
export function isNightNow(word = "clock") {
  return isNightOf(word, clockReading()?.dark ?? null);
}

/**
 * The calendar day a world-clock reading falls in: whole days of
 * `secondsPerDay` since the clock's zero. Pure; negative readings floor
 * downward. Null unless the clock reading is finite and the day's length is a
 * positive number.
 * @param {unknown} worldTime
 * @param {unknown} secondsPerDay
 * @returns {number | null}
 */
export function calendarDayOf(worldTime, secondsPerDay) {
  const t = Number(worldTime);
  const d = Number(secondsPerDay);
  if (worldTime == null || secondsPerDay == null || !Number.isFinite(t) || !Number.isFinite(d) || !(d > 0)) return null;
  return Math.floor(t / d);
}

/**
 * The calendar day the world clock stands in, by the calendar's own day
 * length (hours × minutes × seconds). Null when the clock keeps no calendar —
 * the same condition `clockReading` answers null on.
 * @returns {number | null}
 */
export function calendarDay() {
  const time = clock();
  const days = time?.calendar?.days;
  const hoursPerDay = Number(days?.hoursPerDay);
  const hour = Number(time?.components?.hour);
  if (!Number.isFinite(hoursPerDay) || !Number.isFinite(hour)) return null;
  return calendarDayOf(time?.worldTime, hoursPerDay * Number(days?.minutesPerHour) * Number(days?.secondsPerMinute));
}

/**
 * The calendar day any world-clock reading falls in, a past row's time as
 * readily as now: the calendar's own day length, else 86400 seconds when the
 * clock keeps no calendar. Null only for a reading that is not a finite number.
 * @param {unknown} worldTime
 * @returns {number | null}
 */
export function dayOfWorldTime(worldTime) {
  return calendarDayOf(worldTime, secondsPerDay());
}

/**
 * A past (or future) world-time reading as the date a Judge recognises, the
 * ONE spelling of a stamped day: the calendar's month name and day of the month
 * where the world runs a usable calendar, else the day count from the clock's
 * start, counted from 1. Empty for a reading that is not a finite number.
 * @param {unknown} worldTime
 * @returns {string}
 */
export function dateLabel(worldTime) {
  if (worldTime == null || !Number.isFinite(Number(worldTime))) return "";
  const cal = monthCalendar();
  if (cal) {
    try {
      const parts = cal.timeToComponents(Number(worldTime));
      const month = cal.months.values[parts.month];
      const day = parts.dayOfMonth + 1;
      if (month?.name) return `${game.i18n.localize(month.name)} ${day}`;
    } catch {
      /* fall through to the day count */
    }
  }
  return game.i18n.format("ACKS-LIB.time.day", { n: String((dayOfWorldTime(Number(worldTime)) ?? 0) + 1) });
}

/* ------------------- the day, the week and the month ------------------- */

/**
 * Days in a week where the calendar names none (JJ p. 97, the week phases of a
 * campaign month). It is the generic unit the rules count in, not a figure of
 * the book's: it stands only where there is no calendar, which is Node tooling.
 * The month and the year have no such constant; they belong to the calendar.
 */
export const DAYS_PER_WEEK = 7;

/*
 * What a month means is the question the rule asks, and the calendar answers each:
 * - a cadence ("each month", "at the month's end") is a calendar month, resolved
 *   on `monthStartOf` / `nextMonthStartOf` / `monthsBetweenOf` and stored as the
 *   world time of a boundary, never as a length;
 * - a duration or rate counted in months is a count of days, `monthsToDaysOf`
 *   (a duration, whole days) or `perMonthOf` / `ofMonthOf` (a rate, unrounded),
 *   stored as the rule's own figure and unit and resolved when read;
 * - a count of weeks is the calendar's week, `daysPerWeekOf`.
 * A calendar with no month list has no month: every month reader answers null and
 * `monthsBetweenOf` answers 0, so nothing falls due and nothing throws.
 *
 * The calendar's month component is never passed to `componentsToTime` (it
 * ignores it); a month's start is the day of the year its first day falls on,
 * and its end is that plus the month's length in days.
 */

/**
 * The live calendar, or null where the clock keeps none (Node tooling).
 * @returns {CalendarLike | null}
 */
export const currentCalendar = () => clock()?.calendar ?? null;

/**
 * The month list of a calendar, or null when it holds none.
 * @param {CalendarLike | null | undefined} cal
 * @returns {CalendarMonth[] | null}
 */
const monthsOf = (cal) => {
  const values = cal?.months?.values;
  return Array.isArray(values) && values.length ? values : null;
};

/**
 * A positive finite number, else null.
 * @param {unknown} n
 * @returns {number | null}
 */
const positive = (n) => (Number(n) > 0 && Number.isFinite(Number(n)) ? Number(n) : null);

/**
 * Whether a calendar can bound a month: a month list, `timeToComponents`,
 * `componentsToTime` and a stated hour, minute and second.
 * @param {CalendarLike | null | undefined} cal
 * @returns {cal is UsableCalendar}
 */
function canBoundMonth(cal) {
  if (!monthsOf(cal) || typeof cal?.timeToComponents !== "function" || typeof cal.componentsToTime !== "function") return false;
  const d = cal.days;
  return Boolean(d?.hoursPerDay && d.minutesPerHour && d.secondsPerMinute);
}

/**
 * The calendar when it can bound a month (a month list, `timeToComponents`,
 * `componentsToTime` and a stated hour, minute and second), else null.
 * @param {CalendarLike | null | undefined} cal
 * @returns {UsableCalendar | null}
 */
export function usableCalendarOf(cal) {
  try {
    return canBoundMonth(cal) ? cal : null;
  } catch {
    return null;
  }
}

/**
 * `usableCalendarOf` the live calendar: the one the month readers below read.
 * @returns {UsableCalendar | null}
 */
export const monthCalendar = () => usableCalendarOf(currentCalendar());

/**
 * Seconds in the calendar's day; the generic day (`time-unit`) where it states none.
 * @param {CalendarLike | null | undefined} cal
 * @returns {number}
 */
export function secondsPerDayOf(cal) {
  const d = cal?.days;
  const length = positive(Number(d?.hoursPerDay) * Number(d?.minutesPerHour) * Number(d?.secondsPerMinute));
  return length ?? SECONDS_PER_DAY;
}
/**
 * `secondsPerDayOf` the live calendar.
 * @returns {number}
 */
export const secondsPerDay = () => secondsPerDayOf(currentCalendar());

/**
 * Whether the calendar's day is not the day the rules count in, the hours and
 * seconds `time-unit` states (turns, rests and every span counted in days
 * follow that day). Hours or seconds differing is a difference; a calendar that
 * states no day, or no calendar, agrees.
 * @param {CalendarLike | null | undefined} cal
 * @returns {boolean}
 */
export function calendarDayDiffersOf(cal) {
  const d = cal?.days;
  if (!d) return false;
  const hours = positive(d.hoursPerDay);
  if (hours != null && hours !== HOURS_PER_DAY) return true;
  return secondsPerDayOf(cal) !== SECONDS_PER_DAY;
}

/**
 * Warn the Judge, once per client at `ready`, when the world calendar's day is
 * not the day the rules count in. A player sees nothing, and nothing
 * substitutes: every reader keeps answering from the calendar.
 */
export function warnCalendarDay() {
  if (!seatUser()?.isGM) return;
  if (!calendarDayDiffersOf(currentCalendar())) return;
  notifyGuidance("warn", game.i18n.localize("ACKS-LIB.calendar.dayDiffers"));
}

/**
 * Days in the calendar's week, its weekday list's length; `DAYS_PER_WEEK` where the list is empty.
 * @param {CalendarLike | null | undefined} cal
 * @returns {number}
 */
export function daysPerWeekOf(cal) {
  const n = cal?.days?.values?.length;
  return n !== undefined && Number.isInteger(n) && n > 0 ? n : DAYS_PER_WEEK;
}
/**
 * `daysPerWeekOf` the live calendar.
 * @returns {number}
 */
export const daysPerWeek = () => daysPerWeekOf(currentCalendar());

/**
 * Seconds in the calendar's week.
 * @param {CalendarLike | null | undefined} cal
 * @returns {number}
 */
export const secondsPerWeekOf = (cal) => daysPerWeekOf(cal) * secondsPerDayOf(cal);
/**
 * `secondsPerWeekOf` the live calendar.
 * @returns {number}
 */
export const secondsPerWeek = () => secondsPerWeekOf(currentCalendar());

/**
 * Months in the calendar's year, or null with no month list.
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export const monthsPerYearOf = (cal) => monthsOf(cal)?.length ?? null;
/**
 * `monthsPerYearOf` the live calendar.
 * @returns {number | null}
 */
export const monthsPerYear = () => monthsPerYearOf(currentCalendar());

/**
 * The calendar's average month in days, unrounded: its year over its months.
 * Null with no month list or no stated year.
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function averageMonthDaysOf(cal) {
  const months = monthsPerYearOf(cal);
  const year = positive(cal?.days?.daysPerYear);
  return months && year ? year / months : null;
}
/**
 * `averageMonthDaysOf` the live calendar.
 * @returns {number | null}
 */
export const averageMonthDays = () => averageMonthDaysOf(currentCalendar());

/**
 * A count of months as whole days, rounded up once: the formula Foundry itself
 * uses for an effect lasting months, so a duration this module reads and the
 * effect's prepared duration end on the same day. Null with no month or a count
 * that is not a number.
 * @param {unknown} n
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function monthsToDaysOf(n, cal) {
  const average = averageMonthDaysOf(cal);
  const count = Number(n);
  if (average == null || n === null || n === "" || !Number.isFinite(count)) return null;
  return Math.ceil(count * average);
}
/**
 * `monthsToDaysOf` the live calendar.
 * @param {unknown} n
 * @returns {number | null}
 */
export const monthsToDays = (n) => monthsToDaysOf(n, currentCalendar());

/**
 * A unit word as the singular this file reads (`"Months"` and `"month"` alike), or null for an unknown one.
 * @param {unknown} unit
 * @returns {string | null}
 */
function unitOf(unit) {
  const word = (typeof unit === "string" ? unit : "").toLowerCase();
  const singular = word.endsWith("s") ? word.slice(0, -1) : word;
  return ["second", "minute", "hour", "day", "week", "month", "year"].includes(singular) ? singular : null;
}

/**
 * A duration in seconds on the calendar: a month is `monthsToDaysOf` days, a
 * week is the calendar's weekdays, and every other unit goes through the
 * calendar's own `componentsToTime`, as Foundry converts an effect's. Units are
 * second, minute, hour, day, week, month and year, singular or plural. Null with
 * no calendar, for a unit that is not one of these (rounds and turns are
 * `time-unit`'s), for a figure that is not a number, and for a month with no
 * month list.
 * @param {unknown} value
 * @param {unknown} unit
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function spanSecondsOf(value, unit, cal) {
  const u = unitOf(unit);
  const count = Number(value);
  if (!cal || !u || value === null || value === "" || !Number.isFinite(count)) return null;
  if (u === "month") {
    const days = monthsToDaysOf(count, cal);
    return days == null ? null : days * secondsPerDayOf(cal);
  }
  if (u === "week") return count * secondsPerWeekOf(cal);
  if (typeof cal.componentsToTime !== "function") return null;
  return cal.componentsToTime({ [u]: count });
}
/**
 * `spanSecondsOf` the live calendar.
 * @param {unknown} value
 * @param {unknown} unit
 * @returns {number | null}
 */
export const spanSeconds = (value, unit) => spanSecondsOf(value, unit, currentCalendar());

/** The units a stretch of play is told in, the module's two and the calendar's two. */
export const SPAN_UNITS = Object.freeze(/** @type {const} */ (["round", "turn", "hour", "day"]));

/** @typedef {typeof SPAN_UNITS[number]} SpanUnit */

/**
 * @param {string} word
 * @returns {word is SpanUnit}
 */
export const isSpanUnit = (word) => SPAN_UNITS.some((unit) => unit === word);

/**
 * A stretch of play in seconds; null for hours or days with no calendar.
 * @param {{count: number, unit: SpanUnit}} span
 * @returns {number | null}
 */
export function passageSeconds({ count, unit }) {
  if (unit === "round") return count * roundSeconds();
  return unit === "turn" ? count * turnSeconds() : spanSeconds(count, unit);
}

/**
 * A lifetime `{count, unit}` as whole days, rounded up: a day is itself, a week
 * the calendar's weekdays, a month `monthsToDaysOf`, a year its days. Null for no
 * calendar, a count that is not positive, a unit that is none of these four, and
 * a month with no month list.
 * @param {{count?: unknown, unit?: unknown} | null | undefined} span
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function spanDaysOf(span, cal) {
  const u = unitOf(span?.unit);
  const count = Number(span?.count);
  if (!cal || !u || span?.count === null || span?.count === "" || !(count > 0)) return null;
  /** @type {number | null} */
  let days = null;
  if (u === "day") {
    days = count;
  } else if (u === "week") {
    days = count * daysPerWeekOf(cal);
  } else if (u === "month") {
    days = monthsToDaysOf(count, cal);
  } else if (u === "year") {
    const perYear = positive(cal.days?.daysPerYear);
    days = perYear == null ? null : count * perYear;
  }
  return days !== null && Number.isFinite(days) ? Math.ceil(days) : null;
}
/**
 * `spanDaysOf` the live calendar.
 * @param {{count?: unknown, unit?: unknown} | null | undefined} span
 * @returns {number | null}
 */
export const spanDays = (span) => spanDaysOf(span, currentCalendar());

/**
 * A per-day, per-week, per-month or per-year figure stated per month, unrounded:
 * a day's figure over the calendar's average month, a week's over its weeks in
 * it, a year's over its months. A month's figure answers itself with no
 * calendar; the others answer null without one, and null for a figure that is
 * not a number or a unit that is none of these.
 * @param {unknown} amount
 * @param {unknown} unit
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function perMonthOf(amount, unit, cal) {
  const u = unitOf(unit);
  const n = Number(amount);
  if (!u || amount === null || amount === "" || !Number.isFinite(n)) return null;
  if (u === "month") return n;
  const average = averageMonthDaysOf(cal);
  const months = monthsPerYearOf(cal);
  if (average == null || months == null) return null;
  if (u === "day") return n * average;
  if (u === "week") return (n * average) / daysPerWeekOf(cal);
  if (u === "year") return n / months;
  return null;
}
/**
 * `perMonthOf` the live calendar.
 * @param {unknown} amount
 * @param {unknown} unit
 * @returns {number | null}
 */
export const perMonth = (amount, unit) => perMonthOf(amount, unit, currentCalendar());

/**
 * The day, week, month or year share of a monthly figure, unrounded: the inverse
 * of `perMonthOf`. The month share answers itself with no calendar; the others
 * answer null without one.
 * @param {unknown} monthly
 * @param {unknown} period
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function ofMonthOf(monthly, period, cal) {
  const u = unitOf(period);
  const n = Number(monthly);
  if (!u || monthly === null || monthly === "" || !Number.isFinite(n)) return null;
  if (u === "month") return n;
  const average = averageMonthDaysOf(cal);
  const months = monthsPerYearOf(cal);
  if (average == null || months == null) return null;
  if (u === "day") return n / average;
  if (u === "week") return (n * daysPerWeekOf(cal)) / average;
  if (u === "year") return n * months;
  return null;
}
/**
 * `ofMonthOf` the live calendar.
 * @param {unknown} monthly
 * @param {unknown} period
 * @returns {number | null}
 */
export const ofMonth = (monthly, period) => ofMonthOf(monthly, period, currentCalendar());

/**
 * `"year:month"` bucket for a world time, or null with no usable calendar or no month list.
 * @param {number} t
 * @param {CalendarLike | null | undefined} cal
 * @returns {string | null}
 */
export function monthKeyOf(t, cal) {
  const calendar = usableCalendarOf(cal);
  if (!calendar) return null;
  try {
    const c = /** @type {Partial<CalendarComponents> | null | undefined} */ (calendar.timeToComponents(t));
    if (c?.year == null || c.month == null) return null;
    return `${c.year}:${c.month}`;
  } catch {
    return null;
  }
}
/**
 * `monthKeyOf` the live calendar.
 * @param {number} t
 * @returns {string | null}
 */
export const monthKey = (t) => monthKeyOf(t, currentCalendar());

/**
 * First second of the calendar month holding `t`, or null with no usable
 * calendar. Core's components give the day of the year (`day`) and the day of
 * the month (`dayOfMonth`, 0-based), so the month began `dayOfMonth` days
 * before `day`; the calendar's own `componentsToTime` turns that day back into
 * seconds. Stored anchors are compared exactly.
 * @param {number} t
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function monthStartOf(t, cal) {
  const calendar = usableCalendarOf(cal);
  if (!calendar) return null;
  try {
    const { year, day, dayOfMonth } = calendar.timeToComponents(t);
    return calendar.componentsToTime({ year, day: day - dayOfMonth });
  } catch {
    return null;
  }
}
/**
 * `monthStartOf` the live calendar.
 * @param {number} t
 * @returns {number | null}
 */
export const monthStart = (t) => monthStartOf(t, currentCalendar());

/**
 * First second of the month after the one holding `t`, or null with no usable
 * calendar: the month's start plus its length from the month list (`leapDays`
 * in a leap year), which carries across a year's end.
 * @param {number} t
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function nextMonthStartOf(t, cal) {
  const calendar = usableCalendarOf(cal);
  if (!calendar) return null;
  try {
    const start = monthStartOf(t, calendar);
    const c = calendar.timeToComponents(t);
    const month = calendar.months.values[c.month];
    const days = Number(c.leapYear ? (month?.leapDays ?? month?.days) : month?.days);
    return start != null && Number.isFinite(days) && days > 0 ? start + days * secondsPerDayOf(calendar) : null;
  } catch {
    return null;
  }
}
/**
 * `nextMonthStartOf` the live calendar.
 * @param {number} t
 * @returns {number | null}
 */
export const nextMonthStart = (t) => nextMonthStartOf(t, currentCalendar());

/** Most month starts `monthsBetweenOf` steps over before it stops counting. */
const MONTHS_BETWEEN_LIMIT = 100_000;

/**
 * How many month starts `s` fall with `t0 < s <= t1`: the calendar months that
 * ended going from `t0` to `t1`. 0 when `t1` is not after `t0` and with no month
 * list.
 * @param {unknown} t0
 * @param {unknown} t1
 * @param {CalendarLike | null | undefined} cal
 * @returns {number}
 */
export function monthsBetweenOf(t0, t1, cal) {
  const a = Number(t0);
  const b = Number(t1);
  if (!usableCalendarOf(cal) || !Number.isFinite(a) || !Number.isFinite(b) || !(b > a)) return 0;
  let count = 0;
  let start = nextMonthStartOf(a, cal);
  while (start != null && start <= b && count < MONTHS_BETWEEN_LIMIT) {
    count += 1;
    const next = nextMonthStartOf(start, cal);
    start = next != null && next > start ? next : null;
  }
  return count;
}
/**
 * `monthsBetweenOf` the live calendar.
 * @param {unknown} t0
 * @param {unknown} t1
 * @returns {number}
 */
export const monthsBetween = (t0, t1) => monthsBetweenOf(t0, t1, currentCalendar());

/** Most years `birthdaysBetweenOf` walks for a month that some years lack, counted back from the last year. */
const BIRTHDAY_YEARS_LIMIT = 100_000;

/**
 * A date of the year as the calendar's own components give it: the index into
 * its month list and the day of that month counted from 0, the pair
 * `timeToComponents` returns as `month` and `dayOfMonth`. Null with no usable
 * calendar or a reading that is not a number. Pure; `birthdaysBetweenOf` takes
 * it back.
 * @param {unknown} t a world time
 * @param {CalendarLike | null | undefined} cal
 * @returns {DateOfYear|null}
 */
export function dateOfYearOf(t, cal) {
  const calendar = usableCalendarOf(cal);
  if (!calendar || t == null || !Number.isFinite(Number(t))) return null;
  try {
    const { month, dayOfMonth } = calendar.timeToComponents(Number(t));
    return Number.isInteger(month) && Number.isInteger(dayOfMonth) ? { month, day: dayOfMonth } : null;
  } catch {
    return null;
  }
}
/**
 * `dateOfYearOf` the live calendar.
 * @param {unknown} t
 * @returns {DateOfYear|null}
 */
export const dateOfYear = (t) => dateOfYearOf(t, currentCalendar());

/**
 * The most days each month of the calendar's year can hold, in month order: a
 * month's own length or its leap-year length, whichever is longer. Empty with
 * no usable calendar. Pure.
 * @param {CalendarLike | null | undefined} cal
 * @returns {number[]}
 */
export function monthMaxDaysOf(cal) {
  const calendar = usableCalendarOf(cal);
  if (!calendar) return [];
  return calendar.months.values.map((m) => Math.max(Number(m.days) || 0, Number(m.leapDays) || 0));
}

/**
 * The world time a date of the year falls at in one year: the first second of
 * that day. A day the year's month lacks (a leap day, a shorter month) falls on
 * the month's last day; null where the month has no days that year. The year's
 * leap-ness and each month's length are the calendar's own.
 * @param {UsableCalendar} cal
 * @param {number} year
 * @param {DateOfYear} date
 * @returns {number | null}
 */
function dateTimeInYear(cal, year, { month, day }) {
  const start = cal.componentsToTime({ year });
  const leap = Boolean(cal.timeToComponents(start).leapYear);
  const lengths = cal.months.values.map((m) => Number(leap ? (m.leapDays ?? m.days) : m.days));
  const length = lengths[month];
  if (length === undefined || !(length > 0)) return null;
  const before = lengths.slice(0, month).reduce((sum, n) => sum + (Number.isFinite(n) ? n : 0), 0);
  return cal.componentsToTime({ year, day: before + Math.min(day, length - 1) });
}

/**
 * The world time of a date and an hour on a calendar, the year in the
 * calendar's own count (before `yearZero`). Null with no usable calendar or a
 * date it lacks.
 * @param {{year: number, month: number, day: number, hour: number, minute: number}} parts  the month and the day of it from 0
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function timeOfDateOf({ year, month, day, hour, minute }, cal) {
  const calendar = usableCalendarOf(cal);
  if (!calendar || ![year, month, day, hour, minute].every(Number.isInteger)) return null;
  const start = dateTimeInYear(calendar, year, { month, day });
  const perMinute = Number(calendar.days.secondsPerMinute);
  return start === null ? null : start + (hour * Number(calendar.days.minutesPerHour) + minute) * perMinute;
}

/**
 * A date as `dateLabel` prints it on the calendar's months ("<month name> <day>"),
 * read back as `dateOfYearOf`'s `{month, day}`. The month is matched by its
 * localized name, ignoring case and accents. Null with no usable calendar, for a
 * text that is not a month's name and a day, and for a day the month never has.
 * Pure but for `localize`, which defaults to the game's.
 * @param {unknown} text
 * @param {CalendarLike | null | undefined} cal
 * @param {(key: string) => string} [localize]
 * @returns {DateOfYear|null}
 */
export function parseDateOf(text, cal, localize = (key) => i18nNow()?.localize?.(key) ?? key) {
  const calendar = usableCalendarOf(cal);
  const { name: label = "", day: digits = "" } = /^(?<name>.*\S)\s+(?<day>\d+)$/u.exec((typeof text === "string" ? text : "").trim())?.groups ?? {};
  if (!calendar || !label) return null;
  /**
   * @param {unknown} s
   * @returns {string}
   */
  const fold = (s) => String(s).normalize("NFKD").replaceAll(/\p{M}/gu, "").replaceAll(/\s+/gu, " ").trim().toLowerCase();
  const name = fold(label);
  const month = calendar.months.values.findIndex((mo) => mo.name && fold(localize(mo.name)) === name);
  const day = Number(digits);
  return month !== -1 && day >= 1 && day <= (monthMaxDaysOf(calendar)[month] ?? 0) ? { month, day: day - 1 } : null;
}
/**
 * `parseDateOf` the live calendar.
 * @param {unknown} text
 * @returns {DateOfYear|null}
 */
export const parseDate = (text) => parseDateOf(text, currentCalendar());

/**
 * The first second of the first day with this date of the year (`dateOfYearOf`'s
 * `{month, day}`) that is not before the day holding `t`: the date in the year
 * of `t` if it has not passed, else in the next year that has it (a day a
 * year's month lacks falls on its last day, as `birthdaysBetweenOf` counts it).
 * Null with no usable calendar, a reading or date that is not one, and a date
 * none of the next three years has.
 * @param {unknown} t a world time
 * @param {{month?: unknown, day?: unknown} | null | undefined} date
 * @param {CalendarLike | null | undefined} cal
 * @returns {number|null}
 */
export function dateOnOrAfterOf(t, date, cal) {
  const calendar = usableCalendarOf(cal);
  const time = Number(t);
  const month = Number(date?.month);
  const day = Number(date?.day);
  if (!calendar || t == null || !Number.isFinite(time) || !Number.isInteger(month) || !Number.isInteger(day) || month < 0 || day < 0) return null;
  try {
    const c = calendar.timeToComponents(time);
    const today = calendar.componentsToTime({ year: c.year, day: c.day });
    const target = { month: Math.min(month, calendar.months.values.length - 1), day };
    for (let year = c.year; year <= c.year + DATE_SEARCH_YEARS; year++) {
      const at = dateTimeInYear(calendar, year, target);
      if (at !== null && at >= today) return at;
    }
    return null;
  } catch {
    return null;
  }
}
/**
 * `dateOnOrAfterOf` the live calendar.
 * @param {unknown} t
 * @param {{month?: unknown, day?: unknown} | null | undefined} date
 * @returns {number|null}
 */
export const dateOnOrAfter = (t, date) => dateOnOrAfterOf(t, date, currentCalendar());

/**
 * How many times a date of the year (`dateOfYearOf`'s `{month, day}`) fell in
 * `(t0, t1]` on a calendar, and when the last did. A date falls once a year at
 * the first second of its day, so whole years between the two readings count
 * without being walked; a day a year's month lacks falls on that month's last
 * day (`dateTimeInYear`), and a month past the calendar's last (a date kept from
 * a calendar of more months) falls in its last month. A month some years have
 * no days in (a leap-only month) is walked year by year, the most recent
 * `BIRTHDAY_YEARS_LIMIT` of them. Zero for a calendar that is not usable, a
 * date that is not one, a reading that is not a number, and a `t1` not after
 * `t0`. Pure: no Foundry global is read.
 * @param {unknown} t0 the world time already counted up to (excluded)
 * @param {unknown} t1 the world time counted to (included)
 * @param {{month?: unknown, day?: unknown} | null | undefined} date
 * @param {CalendarLike | null | undefined} cal
 * @returns {BirthdayCount} `last` the world time of the latest one, null with none
 */
export function birthdaysBetweenOf(t0, t1, date, cal) {
  /** @type {BirthdayCount} */
  const none = { count: 0, last: null };
  const calendar = usableCalendarOf(cal);
  const a = Number(t0);
  const b = Number(t1);
  const month = Number(date?.month);
  const day = Number(date?.day);
  if (!calendar || t0 == null || t1 == null || !Number.isFinite(a) || !Number.isFinite(b) || !(b > a)) return none;
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 0 || day < 0) return none;
  try {
    const target = { month: Math.min(month, calendar.months.values.length - 1), day };
    const m = calendar.months.values[target.month];
    if (!m) return none;
    const years = { y0: calendar.timeToComponents(a).year, y1: calendar.timeToComponents(b).year };
    const everyYear = Number(m.days) > 0 && Number(m.leapDays ?? m.days) > 0;
    return everyYear ? birthdaysCounted(calendar, [a, b], years, target) : birthdaysWalked(calendar, [a, b], years, target);
  } catch {
    return none;
  }
}

/** @typedef {{count: number, last: number|null}} BirthdayCount How many times a date fell in a span, and the world time of the latest. */

/**
 * The world time a date falls at in `year` when that falls in `(a, b]`, else null.
 * @param {UsableCalendar} calendar
 * @param {number} year
 * @param {DateOfYear} target
 * @param {[number, number]} span `[a, b]`
 * @returns {number | null}
 */
function birthdayWithin(calendar, year, target, [a, b]) {
  const at = dateTimeInYear(calendar, year, target);
  return at !== null && at > a && at <= b ? at : null;
}

/**
 * A date every year has, counted: the first and last year by their reading, the years between without being walked.
 * @param {UsableCalendar} calendar
 * @param {[number, number]} span
 * @param {{y0: number, y1: number}} years the years the span opens and closes in
 * @param {DateOfYear} target
 * @returns {BirthdayCount}
 */
function birthdaysCounted(calendar, span, { y0, y1 }, target) {
  const first = birthdayWithin(calendar, y0, target, span);
  const lastYear = y1 > y0 ? birthdayWithin(calendar, y1, target, span) : null;
  const between = Math.max(0, y1 - y0 - 1);
  const count = (first === null ? 0 : 1) + (lastYear === null ? 0 : 1) + between;
  const last = lastYear ?? (y1 - 1 > y0 ? dateTimeInYear(calendar, y1 - 1, target) : first);
  return { count, last: count ? last : null };
}

/**
 * A date some years lack, counted by walking the most recent `BIRTHDAY_YEARS_LIMIT` years.
 * @param {UsableCalendar} calendar
 * @param {[number, number]} span
 * @param {{y0: number, y1: number}} years
 * @param {DateOfYear} target
 * @returns {BirthdayCount}
 */
function birthdaysWalked(calendar, span, { y0, y1 }, target) {
  let count = 0;
  /** @type {number | null} */
  let last = null;
  for (let year = Math.max(y0, y1 - BIRTHDAY_YEARS_LIMIT); year <= y1; year++) {
    const at = birthdayWithin(calendar, year, target, span);
    if (at !== null) {
      count += 1;
      last = at;
    }
  }
  return { count, last };
}
/**
 * `birthdaysBetweenOf` the live calendar.
 * @param {unknown} t0
 * @param {unknown} t1
 * @param {{month?: unknown, day?: unknown} | null | undefined} date
 * @returns {BirthdayCount}
 */
export const birthdaysBetween = (t0, t1, date) => birthdaysBetweenOf(t0, t1, date, currentCalendar());

/**
 * The week of a month a world time falls in, 1-based: whole calendar weeks since
 * `start` (the month's first second), at least 1. Null for a time or start that
 * is not a number.
 * @param {unknown} t
 * @param {unknown} start
 * @param {CalendarLike | null | undefined} cal
 * @returns {number | null}
 */
export function weekOfMonthOf(t, start, cal) {
  const time = Number(t);
  const from = Number(start);
  if (t === null || start === null || !Number.isFinite(time) || !Number.isFinite(from)) return null;
  return Math.max(1, Math.floor((time - from) / secondsPerWeekOf(cal)) + 1);
}
/**
 * `weekOfMonthOf` the live calendar.
 * @param {unknown} t
 * @param {unknown} start
 * @returns {number | null}
 */
export const weekOfMonth = (t, start) => weekOfMonthOf(t, start, currentCalendar());

/**
 * Days from `t0` (the clock now when omitted) to `t1`, a part day counted as a
 * whole one and no lower bound: a time already past answers 0 or less, and a
 * caller that wants a floor applies its own.
 * @param {number} t1
 * @param {number} [t0]
 * @returns {number}
 */
export function daysUntil(t1, t0 = Math.floor(game.time.worldTime)) {
  return Math.ceil((t1 - t0) / secondsPerDay()) + 0;
}

/**
 * The season the calendar says it is: the index into its season list, the
 * season's localized name and how many seasons the calendar declares. Null
 * when the calendar declares none or no season matches today. Simple Calendar's
 * season answers where that module runs, since its calendar is the one on screen.
 * @returns {{index: number, name: string, count: number}|null}
 */
export function calendarSeason() {
  const time = clock();
  const theirs = simpleCalendarSeason(Number(time?.worldTime));
  if (theirs) return theirs;
  const index = time?.components?.season;
  const values = time?.calendar?.seasons?.values;
  if (typeof index !== "number" || !Number.isInteger(index) || !Array.isArray(values) || !values.length) return null;
  const raw = values[index]?.name;
  if (typeof raw !== "string" || !raw) return null;
  return { index, name: game.i18n.localize(raw), count: values.length };
}

/**
 * Whole seconds from a clock reading to the next time the clock reads the
 * dawn hour, strictly after now: standing exactly at dawn waits a whole day.
 * Pure — the reading carries `hoursPerDay` and `dawn`, and a minute is a
 * sixtieth of the hour.
 * @param {DawnReading|null} reading  a `clockReading()` result
 * @param {object} [o]
 * @param {number} [o.secondsPerHour]  the calendar's hour, in seconds
 * @returns {number|null} null for a reading that is not one.
 */
export function secondsToNextDawn(reading, { secondsPerHour = SECONDS_PER_HOUR } = {}) {
  if (!reading) return null;
  const { hour, minute, second, hoursPerDay, dawn } = reading;
  if (![hour, hoursPerDay, dawn].every(Number.isFinite) || !(hoursPerDay > 0) || !(secondsPerHour > 0)) return null;
  const now = hour * secondsPerHour + (Number(minute) || 0) * (secondsPerHour / MINUTES_PER_HOUR) + (Number(second) || 0);
  const day = hoursPerDay * secondsPerHour;
  const ahead = (dawn * secondsPerHour - now) % day;
  return Math.round(ahead > 0 ? ahead : ahead + day);
}

/**
 * Seconds from the clock now to the next dawn, or null when the clock keeps no
 * calendar.
 */
export function untilNextDawn() {
  const reading = clockReading();
  return reading ? secondsToNextDawn(reading, { secondsPerHour: reading.secondsPerHour }) : null;
}

/**
 * The world time of the first dawn after a moment, or a whole day after it when the clock keeps no calendar.
 * @param {number} at  a world time, now or before
 * @returns {number}
 */
export function dawnAfter(at) {
  const reading = clockReading();
  const next = untilNextDawn();
  if (!reading || next === null) return at + SECONDS_PER_DAY;
  const day = reading.hoursPerDay * reading.secondsPerHour;
  const coming = game.time.worldTime + next;
  return coming - Math.max(0, Math.ceil((coming - at) / day) - 1) * day;
}

/**
 * Whether the clock's step of `dt` seconds crossed a dawn, reading the clock
 * after the step, so a step that lands on the dawn crossed it. Pure, as
 * `secondsToNextDawn` is; a day's worth of step or more always crossed one.
 * @param {DawnReading|null} reading  a `clockReading()` result
 * @param {number} dt  the step, in seconds
 * @returns {boolean}
 */
export function dawnWithin(reading, dt) {
  if (!reading) return false;
  const next = secondsToNextDawn(reading, { secondsPerHour: reading.secondsPerHour ?? SECONDS_PER_HOUR });
  if (next == null) return false;
  const day = reading.hoursPerDay * (reading.secondsPerHour ?? SECONDS_PER_HOUR);
  return day - next < dt;
}

/**
 * Register a callback fired when world time moves forward, on the one window
 * that runs the automation (`isPrimaryGM`).
 *
 * Every feature that reacts to the calendar shares this registrar, so the gate
 * keeps a two-GM table or a two-window Judge from processing a day twice.
 * Callbacks must be idempotent — each keeps its own watermark, because the hook
 * also fires for a clock the Judge dragged.
 *
 * @param {(worldTime: number, dt: number) => void} callback  seconds, and the
 *   forward step that produced them.
 */
export function onWorldTimeAdvanced(callback) {
  Hooks.on("updateWorldTime", (worldTime, dt) => {
    if (!isPrimaryGM()) return;
    if (dt <= 0) return;
    callback(Math.floor(worldTime), dt);
  });
}
