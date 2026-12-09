/* global game, CONFIG, Hooks, foundry */
/**
 * The world calendar an import sets: the `calendarConfig` table a Judge's own
 * book supplies (`importer/calendar-binding.mjs`, the `calendar` document),
 * made into core's calendar config and set as `CONFIG.time.worldCalendarConfig`,
 * which core's clock (`game.time.calendar`) is built from.
 *
 * Importing is not applying. The world setting `applyImportedCalendar`, off
 * until a Judge turns it on, says whether the imported calendar stands in for
 * the world's own: the calendar core, the system or another module set by the
 * time every module's `init` has run. That calendar is kept as it was found and
 * stands again whenever the switch is off, nothing is imported, or what was
 * imported does not make a calendar core accepts. A Judge's override of the
 * table (the registry's override layer) is read like the import.
 *
 * What the page states is the months with their days, the week and the weekday
 * the year opens on, and the seasons; the year's length is its months'. The
 * hour, the minute, the second and the year numbering are the world's own,
 * kept from its calendar, and no leap rule is written, since the page states
 * none.
 *
 * The calendar is put in place at `i18nInit`, after every `init` and before
 * core builds its clock in `setupGame`, so the first clock a world reads is
 * already the one it keeps. A change afterwards (the switch, an import, an
 * override) rebuilds the clock on every client, from `CONFIG` again.
 */
import { MODULE_ID } from "./constants.mjs";
import { citeOf, expectTables, onTablesChanged, optTable } from "./tables.mjs";

/** The document the imported calendar is registered under. */
export const CALENDAR_DOC = "calendar";
/** The engine table of it this module builds the calendar from. */
export const CALENDAR_TABLE = "calendarConfig";

/** World setting: whether the imported calendar stands in for the world's own. */
export const SETTING_APPLY_IMPORTED_CALENDAR = "applyImportedCalendar";

/** Which of a month's or weekday's two names the calendar shows: the one its dates are written in, or the plain one beside it. */
export const CALENDAR_NAMES = Object.freeze({ name: "name", common: "common" });

/** A positive integer, else null. */
const count = (n) => (Number.isInteger(n) && n > 0 ? n : null);

/**
 * Core's calendar config from the world's own and an imported `calendarConfig`
 * table, or null when the table cannot make one. The months, the week, the
 * weekday the year opens on and the seasons are the table's; the day's
 * division and the year numbering are `own`'s. Pure.
 * @param {object} own the world's own calendar config
 * @param {object} table the `calendarConfig` table
 * @param {object} [o]
 * @param {string} [o.name] the calendar's name, as core shows it
 * @param {string|null} [o.description] its description; the page reference
 * @param {"name"|"common"} [o.names] which of each month's and weekday's names to show
 * @returns {object|null}
 */
export function calendarConfigOf(own, table, { name = "ACKS-LIB.calendar.importedName", description = null, names = CALENDAR_NAMES.name } = {}) {
  const pick = (row) => (names === CALENDAR_NAMES.common && row?.common ? row.common : row?.name);
  const months = (Array.isArray(table?.months) ? table.months : []).map((m, i) => ({ name: pick(m), ordinal: i + 1, days: count(m?.days) }));
  const days = (Array.isArray(table?.weekdays) ? table.weekdays : []).map((d, i) => ({ name: pick(d), ordinal: i + 1 }));
  if (!months.length || !days.length) return null;
  if (months.some((m) => typeof m.name !== "string" || !m.name || !m.days)) return null;
  if (days.some((d) => typeof d.name !== "string" || !d.name)) return null;
  const firstWeekday = table.firstWeekday;
  if (!Number.isInteger(firstWeekday) || firstWeekday < 0 || firstWeekday >= days.length) return null;
  const ownDays = own?.days ?? {};
  const seasons = (Array.isArray(table.seasons) ? table.seasons : [])
    .filter((s) => typeof s?.name === "string" && s.name && count(s.monthStart) && count(s.monthEnd))
    .filter((s) => s.monthStart <= months.length && s.monthEnd <= months.length)
    .map((s) => ({ name: s.name, monthStart: s.monthStart, monthEnd: s.monthEnd, dayStart: null, dayEnd: null }));
  return {
    name,
    description: description ?? "",
    years: { yearZero: Number.isInteger(own?.years?.yearZero) ? own.years.yearZero : 0, firstWeekday, leapYear: null },
    months: { values: months },
    days: {
      values: days,
      daysPerYear: months.reduce((n, m) => n + m.days, 0),
      hoursPerDay: ownDays.hoursPerDay,
      minutesPerHour: ownDays.minutesPerHour,
      secondsPerMinute: ownDays.secondsPerMinute,
    },
    seasons: { values: seasons },
  };
}

/** The world's own calendar config, as every `init` left it; null until `i18nInit`. */
let _own = null;
/** The config this client last set, compared by its JSON, so an unchanged calendar is not rebuilt. */
let _setKey = null;
/** Why the imported calendar does not stand, when it was asked to and could not; null otherwise. */
let _refused = null;

/** Whether the switch is on; false where the setting is not registered yet. */
function switchedOn() {
  try {
    return game.settings.get(MODULE_ID, SETTING_APPLY_IMPORTED_CALENDAR) === true;
  } catch {
    return false;
  }
}

/** The config the imported table makes and core accepts, or `{config: null, error}`. */
function importedConfig() {
  const table = optTable(CALENDAR_DOC, CALENDAR_TABLE);
  if (!table) return { config: null, error: null };
  const config = calendarConfigOf(_own, table, {
    name: game.i18n.localize("ACKS-LIB.calendar.importedName"),
    description: citeOf(CALENDAR_DOC, CALENDAR_TABLE),
  });
  if (!config) return { config: null, error: "unusable" };
  try {
    new CONFIG.time.worldCalendarClass(foundry.utils.deepClone(config), { strict: true });
  } catch (err) {
    console.error(`${MODULE_ID} | the imported calendar is not one core accepts; the world keeps its own`, err);
    return { config: null, error: "refused" };
  }
  return { config, error: null };
}

/**
 * Set the world calendar this client reads: the imported one where the switch
 * is on and it makes a calendar, else the world's own. Rebuilds core's clock
 * where it is already built and the calendar changed. Does nothing before
 * `i18nInit`, when the world's own calendar is not settled yet.
 */
export function applyWorldCalendar() {
  if (!_own) return;
  let next = _own;
  _refused = null;
  if (switchedOn()) {
    const { config, error } = importedConfig();
    if (config) next = config;
    else _refused = error ?? "missing";
  }
  const key = JSON.stringify(next);
  if (key === _setKey) return;
  _setKey = key;
  CONFIG.time.worldCalendarConfig = next;
  game.time?.initializeCalendar?.();
}

/**
 * Where the world calendar stands, for the surface a Judge applies it from:
 * whether a calendar is imported, whether the switch is on, whether the
 * imported calendar is the one in force, and why not where it was asked to be
 * (`missing`: nothing imported; `unusable`: the table makes no calendar;
 * `refused`: core refused the one it makes).
 * @returns {{imported: boolean, on: boolean, applied: boolean, refused: string|null, cite: string|null}}
 */
export function worldCalendarState() {
  const imported = !!optTable(CALENDAR_DOC, CALENDAR_TABLE);
  const on = switchedOn();
  return { imported, on, applied: on && !_refused && imported, refused: on ? _refused : null, cite: citeOf(CALENDAR_DOC, CALENDAR_TABLE) };
}

/**
 * Register the switch, declare the table read, and set the calendar at
 * `i18nInit`, again when the switch flips and again when the `calendar`
 * document changes. Call once, during `init`.
 */
export function installWorldCalendar() {
  expectTables(CALENDAR_DOC, [CALENDAR_TABLE]);
  game.settings.register(MODULE_ID, SETTING_APPLY_IMPORTED_CALENDAR, {
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
    onChange: () => applyWorldCalendar(),
  });
  onTablesChanged((docId) => {
    if (docId === CALENDAR_DOC) applyWorldCalendar();
  });
  Hooks.once("i18nInit", () => {
    _own = foundry.utils.deepClone(CONFIG.time.worldCalendarConfig);
    _setKey = JSON.stringify(_own);
    applyWorldCalendar();
  });
}
