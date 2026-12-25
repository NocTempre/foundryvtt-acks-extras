// @ts-check
/**
 * What the party's record keeps of a voyage (`travel.sea`): the wind's
 * direction, the course, and what tomorrow's wind owes to today's. The wind's
 * strength is the day's own (`travel.weather.wind`), and the waters are the
 * vessel's. Every field is the Judge's to type.
 */
import { WIND } from "../vehicles/vehicle-speed.mjs";
import { COMPASS, WAYS } from "../vehicles/sea-pace.mjs";
import { numOrNull } from "../lib/util.mjs";

/**
 * `usual` is the wind this water mostly has, `auto` whether End day rolls the
 * wind, `from` where it blows from, `carry` what the last wind puts on the next
 * roll, `hold` a speed in miles an hour she is kept under, `night` what she does
 * after the day's sailing, `gale` what she does when one breaks, `rolledOn`
 * the day key the wind was last rolled for, and `calamities` how many her crew has met this voyage.
 * @typedef {{usual: string, auto: boolean, from: string, carry: number, way: string, heading: string, night: string, hold: number | null, gale: string, rolledOn: string | null, calamities: number}} SeaRecord
 */

/** What she does after the day's sailing. */
export const NIGHTS = Object.freeze(["anchor", "sail"]);

/** What she does with her sails once a gale breaks. */
export const GALES = Object.freeze(["lower", "sail"]);

/**
 * A value that stands in a vocabulary, else the fallback.
 * @param {unknown} value
 * @param {readonly string[]} words
 * @param {string} fallback
 * @returns {string}
 */
const oneOf = (value, words, fallback) => (typeof value === "string" && words.includes(value) ? value : fallback);

/**
 * A speed typed to hold her to; blank or nothing for none.
 * @param {unknown} value
 * @returns {number | null}
 */
function holdOf(value) {
  const n = numOrNull(value);
  return n !== null && n > 0 ? n : null;
}

/**
 * A value's own fields where it is an object, else none.
 * @param {unknown} value
 * @returns {Record<string, unknown>}
 */
const fieldsOf = (value) => /** @type {Record<string, unknown>} */ (value !== null && typeof value === "object" ? value : {});

/**
 * The voyage a travel subtree holds, each field answered.
 * @param {unknown} travel
 * @returns {SeaRecord}
 */
export function seaIn(travel) {
  const sea = fieldsOf(fieldsOf(travel)["sea"]);
  return {
    usual: oneOf(sea["usual"], COMPASS, ""),
    auto: sea["auto"] !== false,
    from: oneOf(sea["from"], COMPASS, ""),
    carry: numOrNull(sea["carry"]) ?? 0,
    way: oneOf(sea["way"], WAYS, "sail"),
    heading: oneOf(sea["heading"], COMPASS, ""),
    night: oneOf(sea["night"], NIGHTS, "anchor"),
    hold: holdOf(sea["hold"]),
    gale: oneOf(sea["gale"], GALES, "lower"),
    rolledOn: typeof sea["rolledOn"] === "string" ? sea["rolledOn"] : null,
    calamities: Math.max(0, numOrNull(sea["calamities"]) ?? 0),
  };
}

/**
 * What a submit of the At sea tab changes of a travel subtree: nothing where it
 * carries no `sea` group, and a field the group does not name stands. An
 * unticked box is absent from a submit, so the group's hidden `declared` marker
 * says the box was there to tick.
 * @param {unknown} travel
 * @param {unknown} submit
 * @returns {{sea?: SeaRecord, weather?: Record<string, unknown>}}
 */
export function seaSubmitted(travel, submit) {
  const said = fieldsOf(submit)["sea"];
  if (said === null || typeof said !== "object") return {};
  const { declared, auto, wind, ...named } = fieldsOf(said);
  const sea = seaIn(travel);
  const weather = fieldsOf(fieldsOf(travel)["weather"]);
  return {
    sea: seaIn({ sea: { ...sea, ...named, auto: declared === undefined ? sea.auto : Boolean(auto) } }),
    weather: typeof wind === "string" && Object.hasOwn(WIND, wind) ? { ...weather, wind } : weather,
  };
}
