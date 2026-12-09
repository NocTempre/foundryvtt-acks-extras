/**
 * A character's birthday, as plain data: the date of the year a character's
 * age rises on (`birthday-clock.mjs` raises it), kept on the character at
 * `flags["acks-extras"].birthday` as `{month, day, counted}`.
 *
 * `month` and `day` are the world calendar's own components, as
 * `timeToComponents` gives them (`lib/world-time.mjs`, `dateOfYearOf`): the
 * index into the calendar's month list and the day of that month counted from
 * 0, so the 15th is `14`. `counted` is the world time up to which birthdays
 * have been counted: the clock counts only past it, so a dragged clock, a
 * second Judge or a second window never counts a year twice, and a clock moved
 * back never lowers an age. A character with no birthday does not age by the
 * clock. The calendar is whatever the world runs: no month name or length is
 * held here.
 *
 * Foundry-free but for the world clock read in `stampBirthday`, so chargen and
 * the Edit Tags form read it without the clock's imports.
 */
import { MODULE_ID } from "./constants.mjs";
import { dateOfYearOf, monthCalendar } from "../lib/world-time.mjs";

/** The flag under `flags["acks-extras"]` that holds a character's birthday. */
export const BIRTHDAY_FLAG = "birthday";

/** The path of the birthday's flag in an update. */
export const BIRTHDAY_PATH = `flags.${MODULE_ID}.${BIRTHDAY_FLAG}`;

const whole = (n) => (n === null || n === undefined || n === "" || !Number.isInteger(Number(n)) ? null : Number(n));

/**
 * A character's birthday read from its flag: `{month, day, counted}`, `counted`
 * null where no watermark was kept. Null for no birthday, or for a flag whose
 * month or day is not a whole number from 0.
 * @param {object|null|undefined} raw the flag's value
 * @returns {{month: number, day: number, counted: number|null}|null}
 */
export function readBirthday(raw) {
  const month = whole(raw?.month);
  const day = whole(raw?.day);
  if (month === null || day === null || month < 0 || day < 0) return null;
  const counted = raw?.counted === null || raw?.counted === undefined || raw?.counted === "" ? null : Number(raw.counted);
  return { month, day, counted: Number.isFinite(counted) ? Math.floor(counted) : null };
}

/** A character's birthday, read from its flag. */
export const birthdayOf = (actor) => readBirthday(actor?.flags?.[MODULE_ID]?.[BIRTHDAY_FLAG]);

/**
 * The update that gives a character the birthday `date` with the clock counted
 * up to `now`, so no year before it is counted.
 * @param {{month: number, day: number}} date
 * @param {number} now a world time
 * @returns {Record<string, object>}
 */
export const birthdayUpdate = ({ month, day }, now) => ({ [BIRTHDAY_PATH]: { month, day, counted: Math.floor(Number(now)) } });

/**
 * The update that stamps today's date on the world clock as a birthday: chargen
 * writes it with the age it rolls. Empty with no usable calendar, so nothing
 * is stamped where there is no date to read.
 * @param {number} [now] a world time; the clock now where omitted
 * @returns {Record<string, object>}
 */
export function stampBirthday(now = globalThis.game?.time?.worldTime) {
  const date = dateOfYearOf(now, monthCalendar());
  return date ? birthdayUpdate(date, now) : {};
}
