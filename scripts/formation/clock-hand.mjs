// @ts-check
/**
 * The world clock moved by hand from the Journey tab: a step of an hour or a
 * day either way, or a date and an hour typed in. The press is the seat's own,
 * so Foundry's permission to change world settings decides who has it, and the
 * setting over the module's own clock moves does not.
 */
import { SECONDS_PER_HOUR } from "../lib/time-unit.mjs";
import { clockReading, clockText, dateLabel, monthCalendar, monthMaxDaysOf, secondsPerDay, timeOfDateOf } from "../lib/world-time.mjs";
import { simpleCalendar, simpleCalendarLabel } from "../lib/simple-calendar.mjs";

/**
 * @param {string} key
 * @returns {string}
 */
const loc = (key) => game.i18n.localize(`ACKS-FORMATION.travel.clock.${key}`);

/** @returns {boolean} whether this seat may set the world clock */
export const maySetClock = () => game.user.can("SETTINGS_MODIFY");

/**
 * The clock line of the Sky section: the date and hour in the words of the
 * calendar on screen, and what this seat may press.
 * @returns {{label: string, canSet: boolean, theirs: boolean, canType: boolean}}
 */
export function clockLineView() {
  const now = game.time.worldTime;
  const label = simpleCalendarLabel(now) || [dateLabel(now), clockText()].filter(Boolean).join(", ");
  const theirs = typeof simpleCalendar()?.showCalendar === "function";
  return { label, canSet: maySetClock(), theirs, canType: !theirs && Boolean(monthCalendar()) };
}

/**
 * Move the clock by whole hours or days, back where `count` is negative.
 * @param {string | undefined} unit  "hour" or "day"
 * @param {number} count
 * @returns {Promise<void>}
 */
export async function stepClock(unit, count) {
  if (!maySetClock() || !Number.isInteger(count)) return;
  const length = unit === "day" ? secondsPerDay() : (clockReading()?.secondsPerHour ?? SECONDS_PER_HOUR);
  await game.time.advance(length * count);
}

/**
 * Ask for a date and an hour and set the clock to them; Simple Calendar's own
 * window opens instead where that module keeps the date.
 * @returns {Promise<void>}
 */
export async function setClockByHand() {
  if (!maySetClock()) return;
  const theirs = simpleCalendar();
  if (theirs?.showCalendar) {
    theirs.showCalendar();
    return;
  }
  const calendar = monthCalendar();
  if (!calendar) return;
  const now = calendar.timeToComponents(game.time.worldTime);
  const reading = clockReading();
  const yearZero = Number(/** @type {{years?: {yearZero?: unknown}}} */ (calendar).years?.yearZero) || 0;
  const esc = foundry.utils.escapeHTML;
  const months = calendar.months.values
    .map((m, n) => `<option value="${n}"${n === now.month ? " selected" : ""}>${esc(game.i18n.localize(m.name ?? ""))}</option>`)
    .join("");
  /**
   * @param {string} name
   * @param {number} value
   * @param {string} [bounds]
   * @returns {string}
   */
  const field = (name, value, bounds = "") =>
    `<div class="form-group"><label>${esc(loc(name))} <input type="number" name="${name}" value="${value}" step="1" required ${bounds}></label></div>`;
  const picked = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("setTitle"), icon: "fa-solid fa-hourglass-half acks-extras-gi--hourglass" },
    content: [
      field("year", now.year + yearZero),
      `<div class="form-group"><label>${esc(loc("month"))} <select name="month">${months}</select></label></div>`,
      field("day", now.dayOfMonth + 1, `min="1" max="${Math.max(...monthMaxDaysOf(calendar))}"`),
      field("hour", reading?.hour ?? 0, `min="0" max="${Number(calendar.days.hoursPerDay) - 1}"`),
      field("minute", reading?.minute ?? 0, `min="0" max="${Number(calendar.days.minutesPerHour) - 1}"`),
    ].join(""),
    ok: {
      label: loc("setTitle"),
      callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => new foundry.applications.ux.FormDataExtended(/** @type {HTMLFormElement} */ (button.form)).object,
    },
    rejectClose: false,
  });
  if (!picked) return;
  const typed = /** @type {Record<string, unknown>} */ (picked);
  /**
   * @param {string} name
   * @returns {number}
   */
  const n = (name) => Math.trunc(Number(typed[name]));
  const at = timeOfDateOf({ year: n("year") - yearZero, month: n("month"), day: n("day") - 1, hour: n("hour"), minute: n("minute") }, calendar);
  if (at !== null) await game.time.set(at);
}
