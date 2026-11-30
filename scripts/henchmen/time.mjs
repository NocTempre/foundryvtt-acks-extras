/* global game, ui */
/**
 * Time helpers — all recruitment/wage state is anchored on
 * `game.time.worldTime` seconds so any worldTime-driven clock (the core
 * combat tracker, Simple Timekeeping, manual advance buttons) moves it.
 * Month length is the `daysPerMonth` world setting (v14's calendar month
 * component advances 0 seconds, so months are day-counted here).
 */
import { SECONDS_PER_DAY } from "./constants.mjs";
import { getSetting } from "./settings.mjs";
import { mayAdvanceWorldTime, onWorldTimeAdvanced } from "../lib/world-time.mjs";

/** The world time in whole seconds. */
export function now() {
  return Math.floor(game.time.worldTime);
}

/** The length of a market month in seconds: the `daysPerMonth` setting, a fallback where it is unset. */
export function secondsPerMonth() {
  // No-calendar fallback: a month of whole weeks, for the weekly market cadence.
  return (Number(getSetting("daysPerMonth")) || 28) * SECONDS_PER_DAY;
}

/* ------------------------- calendar alignment ------------------------- */
/**
 * When the world runs a calendar (core v13+ CalendarData), market months
 * LINE UP WITH IT: the month rolls over when the calendar month changes and
 * anchors at the calendar month's first second (so week-1 arrivals land in
 * the month's first week). Without a usable calendar, months stay
 * day-counted via the `daysPerMonth` setting.
 *
 * All reads go through timeToComponents/month lengths — NEVER
 * componentsToTime, which ignores the month component (a v14 bug).
 */

function calendarOf() {
  try {
    const cal = game.time?.calendar;
    if (!cal?.months?.values?.length || typeof cal.timeToComponents !== "function") return null;
    const d = cal.days;
    if (!d?.hoursPerDay || !d?.minutesPerHour || !d?.secondsPerMinute) return null;
    return cal;
  } catch {
    return null;
  }
}

/** `"year:month"` bucket for a worldTime, or null when no usable calendar. */
export function calendarMonthKey(t) {
  const cal = calendarOf();
  if (!cal) return null;
  try {
    const c = cal.timeToComponents(t);
    if (c?.year == null || c?.month == null) return null;
    return `${c.year}:${c.month}`;
  } catch {
    return null;
  }
}

/**
 * First second of the calendar month containing `t` (null without a
 * calendar). Derived by subtracting the elapsed-in-month components — day
 * numbering base is read off the components themselves (day-of-month is
 * 0-based in core v13+; tolerate 1-based by probing the month start).
 */
export function calendarMonthStart(t) {
  const cal = calendarOf();
  if (!cal) return null;
  try {
    const c = cal.timeToComponents(t);
    const spd = cal.days.hoursPerDay * cal.days.minutesPerHour * cal.days.secondsPerMinute;
    const dayOfMonth = c.dayOfMonth ?? c.day;
    if (dayOfMonth == null) return null;
    const sph = cal.days.minutesPerHour * cal.days.secondsPerMinute;
    let start = t - ((c.second ?? 0) + (c.minute ?? 0) * cal.days.secondsPerMinute + (c.hour ?? 0) * sph + dayOfMonth * spd);
    // 1-based day numbering leaves the start one day late — detect by
    // checking the previous second still lies in the same month.
    if (start > 0 && calendarMonthKey(start - 1) === calendarMonthKey(t)) start -= spd;
    return Math.max(0, Math.floor(start));
  } catch {
    return null;
  }
}

/** True when t0 and t1 fall in the same market month (calendar-aware). */
export function sameMarketMonth(t0, t1) {
  const k0 = calendarMonthKey(t0);
  const k1 = calendarMonthKey(t1);
  if (k0 != null && k1 != null) return k0 === k1;
  return Math.floor(t0 / secondsPerMonth()) === Math.floor(t1 / secondsPerMonth());
}

/**
 * Whether a place's market has been rolled before. The stored anchor alone
 * cannot say: 0 is both "never rolled" and "anchored at the clock's start", and
 * a world's first calendar month anchors there. So a market also counts as
 * rolled when it holds month rolls, or when its log records a `monthRoll`
 * (a month that rolled no segment leaves only that entry).
 *
 * @param {object} system A place's `system` (the data model, or a plain stand-in
 *   with `monthAnchorTime`, `marketRolls` and `marketLog`).
 * @returns {boolean}
 */
export function marketAnchored(system) {
  if (Number(system?.monthAnchorTime) > 0) return true;
  if ((system?.marketRolls ?? []).length) return true;
  return (system?.marketLog ?? []).some((entry) => entry?.type === "monthRoll");
}

/**
 * When the NEXT market month begins (the next whole-market roll), given the
 * current anchor. Calendar worlds: the next calendar month's first second
 * (variable month lengths probed day by day); day-counted: anchor + month. An
 * anchor of 0 is the clock's start, so the day-counted answer is one month;
 * only a missing anchor (null or undefined) answers null.
 */
export function nextMarketRollTime(monthAnchorTime, t = now()) {
  const key = calendarMonthKey(t);
  if (key != null) {
    const spd = SECONDS_PER_DAY;
    let probe = t;
    for (let i = 0; i < 64; i++) {
      probe += spd;
      if (calendarMonthKey(probe) !== key) return calendarMonthStart(probe) ?? probe;
    }
    return null;
  }
  if (!Number.isFinite(monthAnchorTime)) return null;
  return monthAnchorTime + secondsPerMonth();
}

/**
 * A world-time reading as a date a Judge recognises: the calendar's month
 * name and day of the month where the world runs one, else the day count
 * from the clock's start. Empty for no reading.
 */
export function dateLabel(t) {
  if (t == null || !Number.isFinite(Number(t))) return "";
  const cal = calendarOf();
  if (cal) {
    try {
      const c = cal.timeToComponents(Number(t));
      const month = cal.months.values[c.month];
      const day = (c.dayOfMonth ?? c.day ?? 0) + 1;
      if (month?.name) return `${game.i18n.localize(month.name)} ${day}`;
    } catch {
      /* fall through to the day count */
    }
  }
  return game.i18n.format("ACKS-HENCHMEN.time.day", { n: Math.floor(Number(t) / SECONDS_PER_DAY) + 1 });
}

/** Days from `t0` until `t1`, a part day counted as a whole one: 1 at the least. */
export function daysUntil(t1, t0 = now()) {
  return Math.max(1, Math.ceil((t1 - t0) / SECONDS_PER_DAY));
}

/**
 * Whether this seat may move the shared world clock: a Judge, or a seat Foundry
 * grants the world-settings permission. Core keeps the clock apart from the
 * other world settings, so it lets a Judge write it whatever that permission says.
 */
export const mayAdvanceTime = () => !!game.user?.isGM || !!game.user?.can?.("SETTINGS_MODIFY");

/**
 * Advance the shared world clock for a seat that may (`mayAdvanceTime`), gated
 * by lib's world-clock policy; shows a notice rather than doing nothing when
 * the policy is off.
 */
export async function advanceDays(days) {
  if (!mayAdvanceTime()) return;
  if (!mayAdvanceWorldTime()) {
    ui.notifications.info(game.i18n.localize("ACKS-HENCHMEN.time.advanceDisabled"));
    return;
  }
  await game.time.advance(days * SECONDS_PER_DAY);
}

/**
 * Register a due-processing callback, fired on the GM client whenever world
 * time advances. Processing must be idempotent — each consumer keeps its own
 * `lastProcessedTime` watermark. Delegates to `lib/world-time.mjs`.
 */
export function onTimeAdvanced(callback) {
  return onWorldTimeAdvanced(callback);
}
