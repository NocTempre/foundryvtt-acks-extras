/* global game, ui */
/**
 * Time helpers — all recruitment/wage state is anchored on
 * `game.time.worldTime` seconds so any worldTime-driven clock (the core
 * combat tracker, Simple Timekeeping, manual advance buttons) moves it.
 * A month is the calendar's (`lib/world-time.mjs`); this file holds no month.
 */
import {
  mayAdvanceWorldTime,
  monthCalendar as calendarOf,
  nextMonthStart,
  onWorldTimeAdvanced,
  dayOfWorldTime,
  daysUntil as calendarDaysUntil,
  secondsPerDay,
} from "../lib/world-time.mjs";

/** The world time in whole seconds. */
export function now() {
  return Math.floor(game.time.worldTime);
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
 * When the NEXT market month begins (the next whole-market roll): the next
 * calendar month's first second, null for a calendar with no months. Market
 * months line up with the calendar's, so no anchor enters the answer.
 */
export function nextMarketRollTime(t = now()) {
  return nextMonthStart(t);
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
  return game.i18n.format("ACKS-HENCHMEN.time.day", { n: dayOfWorldTime(Number(t)) + 1 });
}

/** Calendar days from `t0` until `t1`, a part day counted as a whole one: 1 at the least. */
export function daysUntil(t1, t0 = now()) {
  return Math.max(1, calendarDaysUntil(t1, t0));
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
  await game.time.advance(days * secondsPerDay());
}

/**
 * Register a due-processing callback, fired on the GM client whenever world
 * time advances. Processing must be idempotent — each consumer keeps its own
 * `lastProcessedTime` watermark. Delegates to `lib/world-time.mjs`.
 */
export function onTimeAdvanced(callback) {
  return onWorldTimeAdvanced(callback);
}
