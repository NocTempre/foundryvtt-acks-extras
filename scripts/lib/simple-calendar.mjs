// @ts-check
/**
 * What Simple Calendar Reborn says of the date. It keeps its own months and
 * seasons over Foundry's world time and leaves `game.time.calendar` as it was,
 * so a world that runs it has two calendars, and the one the table sees is its.
 * Every reading is made from a world time and never from the module's own
 * current date, which it moves in an `updateWorldTime` hook that may run after
 * ours.
 */

/** @typedef {{name?: string, startingMonth?: number, startingDay?: number}} TheirSeason */
/** @typedef {{month?: unknown, day?: unknown, display?: {monthName?: string, day?: string, time?: string}}} TheirDate */
/** @typedef {{timestampToDate?: (seconds: number) => TheirDate | null, getAllSeasons?: () => TheirSeason[], showCalendar?: () => void}} TheirApi */

/**
 * Its API, or null where the module is not running.
 * @returns {TheirApi | null}
 */
export function simpleCalendar() {
  const api = /** @type {{SimpleCalendar?: {api?: TheirApi}}} */ (globalThis).SimpleCalendar?.api;
  return typeof api?.timestampToDate === "function" ? api : null;
}

/**
 * The season a date falls in, as Simple Calendar picks it: the last to have
 * started, and before the year's first the one the year before ended on.
 * `index` counts in starting order.
 * @param {TheirSeason[] | null | undefined} seasons
 * @param {TheirDate | null | undefined} date  the month and the day of it, both from 0
 * @returns {{index: number, name: string, count: number} | null}
 */
export function seasonOnDate(seasons, date) {
  const month = Number(date?.month);
  const day = Number(date?.day);
  if (!Array.isArray(seasons) || !seasons.length || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  const order = seasons.toSorted((a, b) => Number(a.startingMonth) - Number(b.startingMonth) || Number(a.startingDay) - Number(b.startingDay));
  const started = order.findLastIndex((s) => Number(s.startingMonth) < month || (Number(s.startingMonth) === month && Number(s.startingDay) <= day));
  const index = started === -1 ? order.length - 1 : started;
  const name = order[index]?.name;
  return name ? { index, name, count: order.length } : null;
}

/**
 * Simple Calendar's season at a world time; null where it is not running or names none.
 * @param {number} worldTime
 * @returns {{index: number, name: string, count: number} | null}
 */
export function simpleCalendarSeason(worldTime) {
  const api = simpleCalendar();
  if (!api) return null;
  try {
    return seasonOnDate(api.getAllSeasons?.(), api.timestampToDate?.(worldTime));
  } catch {
    return null;
  }
}

/**
 * Simple Calendar's date and time at a world time, "" where it is not running.
 * @param {number} worldTime
 * @returns {string}
 */
export function simpleCalendarLabel(worldTime) {
  try {
    const shown = simpleCalendar()?.timestampToDate?.(worldTime)?.display;
    return shown?.monthName ? `${shown.monthName} ${shown.day ?? ""}, ${shown.time ?? ""}` : "";
  } catch {
    return "";
  }
}
