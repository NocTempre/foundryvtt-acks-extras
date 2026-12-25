// @ts-check
/* global game */
/**
 * The season the world's calendar stands in, as the weather generator and the
 * grain price name it: the world setting that maps the calendar's seasons, then their names.
 */
import { calendarSeason } from "../lib/world-time.mjs";
import { MODULE_ID } from "./constants.mjs";
import { SEASONS, SETTING_SEASON_MAP, seasonKeyFor } from "./weather.mjs";

/**
 * The world's season mapping, "" while unregistered or unset.
 * @returns {string}
 */
function seasonMapSetting() {
  try {
    const store = /** @type {{get: (scope: string, key: string) => unknown}} */ (/** @type {unknown} */ (game.settings));
    const map = store.get(MODULE_ID, SETTING_SEASON_MAP);
    return typeof map === "string" ? map : "";
  } catch {
    return "";
  }
}

/**
 * The calendar's season now, its localized name beside its key; null where the calendar gives none that maps to one.
 * @returns {{key: string, name: string} | null}
 */
export function worldSeason() {
  const reading = calendarSeason();
  if (!reading) return null;
  const labels = Object.fromEntries(SEASONS.map((s) => [s, game.i18n.localize(`ACKS-FORMATION.travel.weather.seasons.${s}`)]));
  const key = seasonKeyFor(reading, { map: seasonMapSetting(), keys: SEASONS, labels });
  return key ? { key, name: reading.name } : null;
}
