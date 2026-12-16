// @ts-check
/* global game, CONFIG, Hooks, foundry */
/**
 * The world calendar an import sets: the `calendarConfig` table a Judge's own
 * book supplies (`importer/calendar-binding.mjs`, the `calendar` document), held
 * in the rules compendium (`calendar-codecs.mjs`), projected into core's
 * calendar config and set as `CONFIG.time.worldCalendarConfig`, which core's
 * clock (`game.time.calendar`) is built from.
 *
 * Core builds its clock before it builds its compendium packs, so the clock
 * cannot be built from a table. The projection is a derived cache, the world
 * setting `importedCalendar` (`config: false`): the months, the weekdays, the
 * weekday the year opens on and the seasons in core's own keys, and the table's
 * page reference as `description`. It holds nothing a Judge edits there; it is
 * rebuilt from the table whenever the table changes (`refreshImportedCalendar`)
 * and written only when its value differs, so a startup computes nothing and
 * reads no table.
 *
 * Importing is not applying. The world setting `applyImportedCalendar`, off
 * until a Judge turns it on, says whether the imported calendar stands in for
 * the world's own: the calendar core, the system or another module set by the
 * time every module's `init` has run. That calendar is kept as it was found and
 * stands again whenever the switch is off, nothing is imported, or what was
 * imported does not make a calendar core accepts.
 *
 * What the page states is the months with their days, the week and the weekday
 * the year opens on, and the seasons; the year's length is its months'. The
 * hour, the minute, the second and the year numbering are the world's own,
 * kept from its calendar and never cached, and no leap rule is written, since
 * the page states none.
 *
 * The calendar is put in place at `i18nInit`, after every `init` and before
 * core builds its clock in `setupGame`, so the first clock a world reads is
 * already the one it keeps. A change afterwards (the switch, the cache) rebuilds
 * the clock on every client, from `CONFIG` again.
 */
import { MODULE_ID } from "./constants.mjs";
import { citeOf, ensure, expectTables, getLayer, held, onTablesWritten, PRIORITY } from "./tables.mjs";
import { packHoldsTable } from "./table-codecs.mjs";
import { rulesPack } from "./library.mjs";
import { sameValue } from "../importer/held-edits.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {Record<string, unknown>} CalendarConfig Core's calendar config as this file builds and reads it; each key is checked where it is read. */
/** @typedef {{months?: unknown, weekdays?: unknown, firstWeekday?: unknown, seasons?: unknown} | null | undefined} CalendarTable The imported `calendarConfig` table as the registry holds it. */
/** @typedef {{worldCalendarClass: new (config: CalendarConfig, options: {strict: boolean}) => unknown, worldCalendarConfig: CalendarConfig}} TimeConfig */

/** The document the imported calendar is registered under. */
export const CALENDAR_DOC = "calendar";
/** The engine table of it this module builds the calendar from. */
export const CALENDAR_TABLE = "calendarConfig";

/** World setting: whether the imported calendar stands in for the world's own. */
export const SETTING_APPLY_IMPORTED_CALENDAR = "applyImportedCalendar";

/** World setting: the projection of the imported table in core's calendar keys, or null; a derived cache that is never edited by hand. */
export const SETTING_IMPORTED_CALENDAR = "importedCalendar";

/**
 * A positive integer, else null.
 * @param {unknown} n
 * @returns {number | null}
 */
const count = (n) => (typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null);

/**
 * A member of a plain object, undefined where the value is not one.
 * @param {unknown} row
 * @param {string} key
 * @returns {unknown}
 */
const fieldOf = (row, key) => (isRecord(row) ? row[key] : undefined);

/**
 * The value where it is an array, else an empty one.
 * @param {unknown} value
 * @returns {unknown[]}
 */
const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * One imported season, or null where it is not a season of the calendar's months.
 * @param {unknown} s
 * @param {number} monthCount
 * @returns {{name: string, monthStart: number, monthEnd: number, dayStart: null, dayEnd: null} | null}
 */
function seasonOf(s, monthCount) {
  const name = fieldOf(s, "name");
  const monthStart = count(fieldOf(s, "monthStart"));
  const monthEnd = count(fieldOf(s, "monthEnd"));
  if (typeof name !== "string" || !name || !monthStart || !monthEnd) return null;
  if (monthStart > monthCount || monthEnd > monthCount) return null;
  return { name, monthStart, monthEnd, dayStart: null, dayEnd: null };
}

/**
 * The part of core's calendar config an imported `calendarConfig` table
 * supplies, in core's keys, or null when the table cannot make a calendar:
 * `{description, years: {firstWeekday}, months: {values}, days: {values},
 * seasons: {values}}`. This is the cache `importedCalendar` holds. Pure.
 * @param {CalendarTable} table the `calendarConfig` table
 * @param {object} [o]
 * @param {string|null} [o.description] the page reference
 * @returns {CalendarConfig|null}
 */
export function importedCalendarOf(table, { description = null } = {}) {
  const months = listOf(table?.months).map((m, i) => ({ name: fieldOf(m, "name"), ordinal: i + 1, days: count(fieldOf(m, "days")) }));
  const days = listOf(table?.weekdays).map((d, i) => ({ name: fieldOf(d, "name"), ordinal: i + 1 }));
  if (!months.length || !days.length) return null;
  if (months.some((m) => typeof m.name !== "string" || !m.name || !m.days)) return null;
  if (days.some((d) => typeof d.name !== "string" || !d.name)) return null;
  const firstWeekday = table?.firstWeekday;
  if (typeof firstWeekday !== "number" || !Number.isInteger(firstWeekday) || firstWeekday < 0 || firstWeekday >= days.length) return null;
  const seasons = listOf(table?.seasons)
    .map((s) => seasonOf(s, months.length))
    .filter((s) => s !== null);
  return {
    description: description ?? "",
    years: { firstWeekday },
    months: { values: months },
    days: { values: days },
    seasons: { values: seasons },
  };
}

/**
 * Core's calendar config from the world's own and the cache, or null when the
 * cache is not one (a cache is world data, so its shape is checked, never
 * trusted). The months, the week, the weekday the year opens on and the seasons
 * are the cache's; the day's division and the year numbering are `own`'s, and
 * the year's length is the months'. Pure.
 * @param {CalendarConfig | null | undefined} own the world's own calendar config
 * @param {unknown} cache the `importedCalendar` setting's value
 * @param {object} [o]
 * @param {string} [o.name] the calendar's name, as core shows it
 * @returns {CalendarConfig|null}
 */
export function calendarFromImported(own, cache, { name = "ACKS-LIB.calendar.importedName" } = {}) {
  const months = listOf(fieldOf(fieldOf(cache, "months"), "values"));
  const weekdays = listOf(fieldOf(fieldOf(cache, "days"), "values"));
  if (!months.length || !weekdays.length) return null;
  if (months.some((m) => !count(fieldOf(m, "days")))) return null;
  const firstWeekday = fieldOf(fieldOf(cache, "years"), "firstWeekday");
  if (typeof firstWeekday !== "number" || !Number.isInteger(firstWeekday) || firstWeekday < 0 || firstWeekday >= weekdays.length) return null;
  const ownDays = fieldOf(own, "days");
  const dayParts = isRecord(ownDays) ? ownDays : {};
  const yearZero = fieldOf(fieldOf(own, "years"), "yearZero");
  const description = fieldOf(cache, "description");
  return {
    name,
    description: typeof description === "string" ? description : "",
    years: { yearZero: typeof yearZero === "number" && Number.isInteger(yearZero) ? yearZero : 0, firstWeekday, leapYear: null },
    months: { values: structuredClone(months) },
    days: {
      values: structuredClone(weekdays),
      daysPerYear: months.reduce((/** @type {number} */ n, m) => n + (count(fieldOf(m, "days")) ?? 0), 0),
      hoursPerDay: dayParts["hoursPerDay"],
      minutesPerHour: dayParts["minutesPerHour"],
      secondsPerMinute: dayParts["secondsPerMinute"],
    },
    seasons: { values: structuredClone(listOf(fieldOf(fieldOf(cache, "seasons"), "values"))) },
  };
}

/**
 * Core's calendar config from the world's own and an imported `calendarConfig`
 * table, or null when the table cannot make one: the two halves,
 * `importedCalendarOf` then `calendarFromImported`. Pure.
 * @param {CalendarConfig | null | undefined} own the world's own calendar config
 * @param {CalendarTable} table the `calendarConfig` table
 * @param {object} [o]
 * @param {string} [o.name] the calendar's name, as core shows it
 * @param {string|null} [o.description] its description; the page reference
 * @returns {CalendarConfig|null}
 */
export function calendarConfigOf(own, table, { name, description = null } = {}) {
  return calendarFromImported(own, importedCalendarOf(table, { description }), name === undefined ? {} : { name });
}

/**
 * The world's settings as this file reads them: the module's own keys are not in Foundry's setting types.
 * @returns {{get: (scope: string, key: string) => unknown, set: (scope: string, key: string, value: unknown) => Promise<unknown>, register: (scope: string, key: string, data: object) => unknown}}
 */
function settingStore() {
  return /** @type {ReturnType<typeof settingStore>} */ (/** @type {unknown} */ (game.settings));
}

/**
 * Core's time config, whose calendar config this file builds loosely.
 * @returns {TimeConfig}
 */
function timeConfig() {
  return /** @type {TimeConfig} */ (/** @type {unknown} */ (CONFIG.time));
}

/** @returns {{initializeCalendar?: () => unknown} | undefined} core's clock, undefined before it is built */
function gameClock() {
  return typeof game === "undefined" ? undefined : game.time;
}

/** @returns {typeof game.user | null} the seat's user, null before the game exists */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/** @returns {boolean} whether the game has finished loading */
function gameReady() {
  return typeof game !== "undefined" && game.ready;
}

/** @type {CalendarConfig | null} The world's own calendar config, as every `init` left it; null until `i18nInit`. */
let _own = null;
/** @type {string | null} The config this client last set, compared by its JSON, so an unchanged calendar is not rebuilt. */
let _setKey = null;
/** @type {string | null} Why the imported calendar does not stand, when it was asked to and could not; null otherwise. */
let _refused = null;

/**
 * Whether the switch is on; false where the setting is not registered yet.
 * @returns {boolean}
 */
function switchedOn() {
  try {
    return settingStore().get(MODULE_ID, SETTING_APPLY_IMPORTED_CALENDAR) === true;
  } catch {
    return false;
  }
}

/**
 * The cache the world holds, or null with none (or where the setting is not registered yet).
 * @returns {Record<string, unknown> | null}
 */
function cacheOf() {
  try {
    const value = settingStore().get(MODULE_ID, SETTING_IMPORTED_CALENDAR);
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/**
 * The config the cache makes and core accepts, or `{config: null, error}`. Reads no table.
 * @returns {{config: CalendarConfig | null, error: string | null}}
 */
function importedConfig() {
  const cache = cacheOf();
  if (!cache) return { config: null, error: null };
  const config = calendarFromImported(_own, cache, { name: game.i18n.localize("ACKS-LIB.calendar.importedName") });
  if (!config) return { config: null, error: "unusable" };
  try {
    const CalendarClass = timeConfig().worldCalendarClass;
    // eslint-disable-next-line no-new -- constructing the calendar in strict mode is the check: core throws on a config it refuses
    new CalendarClass(foundry.utils.deepClone(config), { strict: true });
  } catch (err) {
    console.error(`${MODULE_ID} | the imported calendar is not one core accepts; the world keeps its own`, err);
    return { config: null, error: "refused" };
  }
  return { config, error: null };
}

/**
 * Set the world calendar this client reads: the imported one where the switch
 * is on and the cache makes a calendar, else the world's own. Rebuilds core's
 * clock where it is already built and the calendar changed. Does nothing before
 * `i18nInit`, when the world's own calendar is not settled yet. Reads settings
 * only: no table, no compendium.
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
  timeConfig().worldCalendarConfig = next;
  gameClock()?.initializeCalendar?.();
}

/**
 * Where the world calendar stands, for the surface a Judge applies it from:
 * whether a calendar is imported, whether the switch is on, whether the
 * imported calendar is the one in force, and why not where it was asked to be
 * (`missing`: nothing imported; `unusable`: the cache makes no calendar;
 * `refused`: core refused the one it makes). `counts` sizes the imported
 * calendar (months, weekdays, days in the year, seasons), null with none. All
 * of it is read from the cache.
 * @returns {{imported: boolean, on: boolean, applied: boolean, refused: string|null, cite: string|null,
 *   counts: {months: number, week: number, days: number, seasons: number}|null}}
 */
export function worldCalendarState() {
  const cache = cacheOf();
  const imported = Boolean(cache);
  const on = switchedOn();
  /**
   * @param {unknown} list
   * @returns {number}
   */
  const length = (list) => listOf(list).length;
  const description = fieldOf(cache, "description");
  const counts = cache
    ? {
        months: length(fieldOf(cache["months"], "values")),
        week: length(fieldOf(cache["days"], "values")),
        days: listOf(fieldOf(cache["months"], "values")).reduce((/** @type {number} */ n, m) => n + (Number(fieldOf(m, "days")) || 0), 0),
        seasons: length(fieldOf(cache["seasons"], "values")),
      }
    : null;
  return { imported, on, applied: on && !_refused && imported, refused: on ? _refused : null, cite: typeof description === "string" && description ? description : null, counts };
}

/**
 * Turn the imported calendar on or off for the world; every client rebuilds its clock from the setting's change. Needs the permission to modify world settings.
 * @param {unknown} on
 * @returns {Promise<unknown>}
 */
export const useImportedCalendar = (on) => settingStore().set(MODULE_ID, SETTING_APPLY_IMPORTED_CALENDAR, Boolean(on));

/**
 * Whether this seat may write the cache: a ready world, a Judge, and the permission Foundry asks of a world-setting write.
 * @returns {boolean}
 */
const mayWriteCache = () => gameReady() && Boolean(seatUser()?.isGM) && Boolean(seatUser()?.can("SETTINGS_MODIFY"));

/** @type {Promise<unknown>} The refreshes in line, so two signals for one write run one after the other and the second finds the first's write. */
let _line = Promise.resolve();

/** The user flag a seat that may not write settings sets when it writes the calendar table with no seat online that may: the time of the write. */
const EDITED_FLAG = "calendarEditedAt";

/**
 * The cache without `builtAt`, the time it was written, which is no part of the calendar.
 * @param {Record<string, unknown> | null} cache
 * @returns {Record<string, unknown> | null}
 */
const contentOf = (cache) => {
  if (!cache) return null;
  const content = { ...cache };
  delete content["builtAt"];
  return content;
};

/** The active user who rebuilds the cache for a write a seat without the settings permission made: the lowest id of those that have it, or null with none online. */
const rebuilderId = () =>
  game.users
    .filter((u) => u.active && u.can("SETTINGS_MODIFY"))
    .map((u) => u.id)
    .sort()[0] ?? null;

/** The latest time any user's seat wrote the calendar table while no seat that may write settings was online, or 0. */
const lastOfflineEdit = () => Math.max(0, ...game.users.map((u) => Number(u.getFlag(MODULE_ID, EDITED_FLAG)) || 0));

/**
 * One refresh; see `refreshImportedCalendar`. With `restamp` a cache whose
 * calendar is unchanged is still written, with a new `builtAt`, so an offline
 * edit that changed nothing is not read again at every Judge's `ready`.
 * @param {{restamp?: boolean}} [o]
 * @returns {Promise<boolean>}
 */
async function refresh({ restamp = false } = {}) {
  if (!mayWriteCache()) return false;
  await ensure(CALENDAR_DOC, [CALENDAR_TABLE]);
  let next = null;
  if (packHoldsTable(CALENDAR_DOC, CALENDAR_TABLE)) {
    // The registry's layer may also carry a table an older import left in the `importedTables` setting; only the compendium's counts.
    if (!held(CALENDAR_DOC, [CALENDAR_TABLE])) return false; // the load did not bring it: a cache made from that blank would stand for an empty table
    const table = getLayer(CALENDAR_DOC, PRIORITY.WORLD)?.tables?.[CALENDAR_TABLE];
    next = table ? importedCalendarOf(table, { description: citeOf(CALENDAR_DOC, CALENDAR_TABLE) }) : null;
  }
  if (sameValue(next, contentOf(cacheOf())) && !(restamp && next)) return false;
  await settingStore().set(MODULE_ID, SETTING_IMPORTED_CALENDAR, next && { ...next, builtAt: Date.now() });
  return true;
}

/**
 * Rebuild the cache from the compendium's calendar table and write it where it
 * differs (null where the table is gone or makes no calendar), stamped with
 * `builtAt`. It loads the table first, and writes nothing while the table is
 * pending, so a failed load never empties a good cache. Runs after a write of
 * the table (`onTablesWritten`: on the writing seat where it may write settings,
 * else on the `rebuilderId` seat, so one seat writes), after an import's
 * calendar step, after Remove ALL imports, and at the `ready` of the
 * `rebuilderId` seat where a write made while none was online is newer than
 * the cache. Needs a ready world and a Judge's seat with the permission to
 * modify settings, and otherwise does nothing. Calls are taken in turn.
 * @param {{restamp?: boolean}} [o] write an unchanged calendar with a new `builtAt`
 * @returns {Promise<boolean>} whether the setting was written
 */
export function refreshImportedCalendar(o) {
  const once = () => refresh(o);
  const run = _line.then(once, once);
  _line = run.catch(() => false);
  return run;
}

/**
 * Refreshes from a hook, where a failure is logged and goes no further.
 * @param {{restamp?: boolean}} [o]
 */
const refreshQuietly = (o) => {
  refreshImportedCalendar(o).catch((/** @type {unknown} */ err) => {
    console.error(`${MODULE_ID} | the imported calendar could not be refreshed`, err);
  });
};

/**
 * The seat a write of the calendar table falls to: the writer where it may
 * write settings; else the `rebuilderId` seat; else, with none online, the
 * writer marks its own user with the time, for the next such seat's `ready`.
 * @param {string | null} userId
 */
function onCalendarWritten(userId) {
  const writer = userId ? game.users.get(userId) : undefined;
  if (writer?.can("SETTINGS_MODIFY")) {
    if (userId === game.userId) refreshQuietly();
    return;
  }
  const rebuilder = rebuilderId();
  if (rebuilder) {
    if (rebuilder === game.userId) refreshQuietly();
    return;
  }
  if (userId === game.userId) {
    game.user.setFlag(MODULE_ID, EDITED_FLAG, Date.now()).catch((/** @type {unknown} */ err) => {
      console.error(`${MODULE_ID} | the calendar edit could not be marked`, err);
    });
  }
}

/** At `ready`, the `rebuilderId` seat rebuilds a cache older than a write made while no seat that may write settings was online. Reads users only, and no table unless one is newer. */
function catchUpCalendar() {
  if (!mayWriteCache() || rebuilderId() !== game.userId) return;
  const edited = lastOfflineEdit();
  if (edited && edited > (Number(cacheOf()?.["builtAt"]) || 0)) refreshQuietly({ restamp: true });
}

/**
 * Register the two settings, declare the table, and set the calendar at
 * `i18nInit`, again when a setting changes. A write of the calendar table
 * refreshes the cache on the one seat it falls to (`onCalendarWritten`), and so
 * does the compendium being deleted from under a cache; at `ready` the
 * rebuilding seat catches up an edit made while no such seat was online. Call
 * once, during `init`.
 */
export function installWorldCalendar() {
  expectTables(CALENDAR_DOC, [CALENDAR_TABLE]);
  settingStore().register(MODULE_ID, SETTING_APPLY_IMPORTED_CALENDAR, {
    scope: "world",
    config: false,
    type: Boolean,
    default: false,
    onChange: () => {
      applyWorldCalendar();
    },
  });
  settingStore().register(MODULE_ID, SETTING_IMPORTED_CALENDAR, {
    scope: "world",
    config: false,
    type: Object,
    default: null,
    onChange: () => {
      applyWorldCalendar();
    },
  });
  onTablesWritten(({ docId, tableIds, userId }) => {
    if (docId === CALENDAR_DOC && tableIds.includes(CALENDAR_TABLE)) onCalendarWritten(userId);
  });
  Hooks.once("ready", catchUpCalendar);
  // Deleting a compendium raises no document hook; a Judge's seat that finds the cache without its pack empties it.
  Hooks.on("renderCompendiumDirectory", () => {
    if (cacheOf() && !rulesPack()) refreshQuietly();
  });
  Hooks.once("i18nInit", () => {
    _own = foundry.utils.deepClone(timeConfig().worldCalendarConfig);
    _setKey = JSON.stringify(_own);
    applyWorldCalendar();
  });
}
