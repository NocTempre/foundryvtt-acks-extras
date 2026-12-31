// @ts-check
/**
 * The override board of the day's sky: the three throws under the party's true
 * climate and season, each with its table in a socket. "Roll once" rolls the
 * day again for every party under that climate.
 */
import { decodeTable } from "../lib/table-codecs.mjs";
import { askThrowsUnder, editedThrow } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";
import { effectiveSeason } from "./travel.mjs";
import { trueTravelOf } from "./travel-state.mjs";
import { dayThrows, namesWeather, WEATHER_DOC } from "./weather.mjs";

const WEATHER_PREFIX = "ACKS-FORMATION.travel.weather";
const loc = makeLoc(WEATHER_PREFIX);

/** The day's throws: the key each is rolled under, its name and the climate modifier it takes by day. */
const THROWS = Object.freeze(/** @type {const} */ ([["t", "temperature", "tDay"], ["p", "precipitation", "p"], ["w", "wind", "w"]]));

/**
 * Whether a table's bands all name a weather the day's roll reads.
 * @type {NonNullable<import("../lib/table-swaps.mjs").BoardTables["fits"]>}
 */
const fits = (key, table) => {
  const read = /** @type {{key: string}[]} */ (decodeTable(key, [{ subKey: null, doc: table.toObject() }])?.table ?? []);
  return namesWeather(key.slice(WEATHER_DOC.length + 1), read);
};

/**
 * Ask the Judge what to change in the day's three throws.
 * @param {object} formation
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<{by: Record<string, number>} | null>} the change to each throw's modifier; null when the board was closed or saved
 */
export async function askWeather(formation, swap) {
  const travel = /** @type {{weather: {climate: string}}} */ (trueTravelOf(formation));
  const { mods, tables } = dayThrows(travel.weather.climate, effectiveSeason(travel).season);
  const rows = THROWS.map(([key, name, mod]) => ({ key, name: loc(name), source: loc("board.source"), modifier: Number(mods?.[mod] ?? 0), target: null }));
  const made = await askThrowsUnder({ title: loc("board.title"), hint: loc("board.hint"), rows, fields: [], tables: { keys: Object.values(tables).map((id) => `${WEATHER_DOC}.${id}`), swap, fits } });
  return made && { by: Object.fromEntries(rows.map(({ key, modifier }) => [key, editedThrow({ modifier, target: null }, made.edits[key] ?? null).by])) };
}
