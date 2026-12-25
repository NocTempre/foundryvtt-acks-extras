// @ts-check
/**
 * The card of the day's sky: each throw with its die, the climate's modifier,
 * what a hand changed and the weather it came to. The Judges read it, since a
 * lost party's climate is the true hex's.
 */
import { signed } from "../lib/frame-model.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { editedThrow } from "../lib/throw-dialog.mjs";
import { makeLoc } from "../lib/util.mjs";
import { PRECIPITATION_KINDS, TEMPERATURE_BANDS, WIND_BANDS } from "./weather.mjs";

const WEATHER_PREFIX = "ACKS-FORMATION.travel.weather";
const loc = makeLoc(WEATHER_PREFIX);

/** @typedef {{temperature: string, temperatureNight: string, precipitation: string, wind: string, rolled?: string, throws?: import("./weather.mjs").DayThrow[]}} Sky A sky kept from before it held its throws has none. */

/** @type {Readonly<Record<string, {name: string, words: Record<string, {label: string}>, read: (sky: Sky) => string}>>} */
const ROWS = Object.freeze({
  tDay: { name: "temperature", words: TEMPERATURE_BANDS, read: (sky) => sky.temperature },
  tNight: { name: "night", words: TEMPERATURE_BANDS, read: (sky) => sky.temperatureNight },
  p: { name: "precipitation", words: PRECIPITATION_KINDS, read: (sky) => sky.precipitation },
  w: { name: "wind", words: WIND_BANDS, read: (sky) => sky.wind },
});

/**
 * One throw's row.
 * @param {Sky} sky
 * @param {string} id
 * @returns {import("../lib/roll-card.mjs").RollCardRow}
 */
function rowOf(sky, id) {
  const { name, words, read } = /** @type {typeof ROWS[string]} */ (ROWS[id]);
  const word = (/** @type {string} */ key) => game.i18n.localize(words[key]?.label ?? `${WEATHER_PREFIX}.unset`);
  const row = { name: loc(name), outcome: word(read(sky)), emphasis: /** @type {const} */ ("neutral") };
  const thrown = sky.throws?.find((held) => held.id === id);
  if (!thrown) return { ...row, total: loc("unset") };
  const { natural, modifier, by } = thrown;
  const { changed } = editedThrow({ modifier, target: null }, by ? { modifier: modifier + by } : null);
  const rewritten = id === "p" && sky.rolled && sky.rolled !== sky.precipitation;
  return {
    ...row,
    total: natural + modifier + by,
    trace: loc("card.natural", { natural }),
    changed,
    ...(modifier ? { detail: loc("card.climate", { modifier: signed(modifier) }) } : {}),
    ...(rewritten ? { note: loc("card.rewritten", { rolled: word(sky.rolled ?? "") }) } : {}),
  };
}

/**
 * Post the day's sky to the Judges.
 * @param {Sky} sky
 * @param {{cached: boolean, atSea: boolean}} how `cached` where the day was rolled before, `atSea` where the voyage's own wind stands
 */
export async function postSky(sky, { cached, atSea }) {
  const rows = Object.keys(ROWS).filter((id) => !(atSea && id === "w")).map((id) => rowOf(sky, id));
  await postToJudges({ content: renderRollCard({ title: loc("card.title"), subtitle: game.i18n.localize("ACKS-FORMATION.sightingsTab.judgeOnly"), sections: [{ rows }], ...(cached ? { footnote: loc("card.kept") } : {}) }) });
}
