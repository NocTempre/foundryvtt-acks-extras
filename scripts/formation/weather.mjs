/**
 * The sky over the march: the daily weather generator, the condition
 * vocabulary, and the footing (mud and snow) that weather leaves behind.
 *
 * The procedure ships here: the daily temperature, precipitation and wind
 * throws, each adjusted by the hex's climate and the season (temperature read
 * twice, day and night); the combination rules (freezing is applied before
 * still air); the optional weather-fronts drift; the condition vocabulary; and
 * the footing state machine's transitions. The band edges, the climate/season
 * modifier grid, every condition's speed factor and every accumulation
 * threshold come from the imported `weather` registered document. The Köppen
 * codes ship as keys. See docs/formation/DECISIONS.md,
 * "Weather: the sky's structure ships, its numbers do not".
 *
 * Arithmetic over plain objects plus registry reads: no documents, no Foundry.
 */

import { uniform } from "../lib/dice-random.mjs";
import { bracketRow, optTable } from "../lib/tables.mjs";
import { numOrNull } from "../lib/util.mjs";
import { WEATHER_DOC, WIND, TERRAIN } from "../vehicles/vehicle-speed.mjs";

export { WEATHER_DOC };

/** The wind ladder is the vehicles feature's; one vocabulary, land and sea. */
export const WIND_BANDS = WIND;

/**
 * The temperature ladder (JJ ch. 2). `freezing` marks the bands that turn
 * rain to snow and can freeze mud; `condition` names the mechanical weather
 * condition a band imposes — the middle of the ladder is narration only.
 */
export const TEMPERATURE_BANDS = Object.freeze({
  frigid: { label: "ACKS-FORMATION.travel.weather.temp.frigid", icon: "fa-icicles", freezing: true, condition: "frigid" },
  cold: { label: "ACKS-FORMATION.travel.weather.temp.cold", icon: "fa-mitten acks-extras-gi--fur-boot", freezing: true, condition: "cold" },
  veryChilly: { label: "ACKS-FORMATION.travel.weather.temp.veryChilly", icon: "fa-mitten acks-extras-gi--fur-boot" },
  chilly: { label: "ACKS-FORMATION.travel.weather.temp.chilly", icon: "fa-mitten acks-extras-gi--fur-boot" },
  brisk: { label: "ACKS-FORMATION.travel.weather.temp.brisk", icon: "fa-mountain-sun acks-extras-gi--sunrise" },
  balmy: { label: "ACKS-FORMATION.travel.weather.temp.balmy", icon: "fa-mountain-sun acks-extras-gi--sunrise" },
  warm: { label: "ACKS-FORMATION.travel.weather.temp.warm", icon: "fa-sun-haze acks-extras-gi--heat-haze" },
  hot: { label: "ACKS-FORMATION.travel.weather.temp.hot", icon: "fa-sun-haze acks-extras-gi--heat-haze" },
  sweltering: { label: "ACKS-FORMATION.travel.weather.temp.sweltering", icon: "fa-fire", condition: "sweltering" },
});

/**
 * The precipitation ladder: rolled kinds and the derived kinds the combination
 * rules produce (never rolled directly). `condition` marks the kinds that are
 * weather conditions; `raining`/`snowing` feed the road-washout vocabulary;
 * `wet` feeds the footing counters; `fair` is the drying classification.
 */
export const PRECIPITATION_KINDS = Object.freeze({
  sunbaked: { label: "ACKS-FORMATION.travel.weather.precip.sunbaked", icon: "fa-sun-plant-wilt", condition: true },
  clear: { label: "ACKS-FORMATION.travel.weather.precip.clear", icon: "fa-sun", fair: true },
  partlyCloudy: { label: "ACKS-FORMATION.travel.weather.precip.partlyCloudy", icon: "fa-cloud-sun", fair: true },
  mostlyCloudy: { label: "ACKS-FORMATION.travel.weather.precip.mostlyCloudy", icon: "fa-cloud", fair: true },
  overcast: { label: "ACKS-FORMATION.travel.weather.precip.overcast", icon: "fa-cloud", fair: true },
  drizzly: { label: "ACKS-FORMATION.travel.weather.precip.drizzly", icon: "fa-cloud-rain", condition: true, wet: true },
  rainy: { label: "ACKS-FORMATION.travel.weather.precip.rainy", icon: "fa-cloud-showers-heavy", condition: true, wet: true, raining: true },
  misty: { label: "ACKS-FORMATION.travel.weather.precip.misty", icon: "fa-smog", derived: true, fair: true },
  foggy: { label: "ACKS-FORMATION.travel.weather.precip.foggy", icon: "fa-smog", derived: true, condition: true },
  flurry: { label: "ACKS-FORMATION.travel.weather.precip.flurry", icon: "fa-cloud-snow acks-extras-gi--snowing", derived: true, condition: true, wet: true },
  snowy: { label: "ACKS-FORMATION.travel.weather.precip.snowy", icon: "fa-cloud-snow acks-extras-gi--snowing", derived: true, condition: true, wet: true, snowing: true },
});

/** The four seasons the modifier grid is keyed by. */
export const SEASONS = Object.freeze(["winter", "spring", "summer", "fall"]);

/**
 * World setting: the generator seasons in the calendar's season order,
 * comma-separated. Blank matches the calendar's seasons by name.
 */
export const SETTING_SEASON_MAP = "calendarSeasons";

/** The order of a four-season calendar's seasons when it names none we recognise. */
const FOUR_SEASON_ORDER = Object.freeze(["spring", "summer", "fall", "winter"]);

/** A calendar's own word for a generator season that the key itself does not spell. */
const SEASON_ALIASES = Object.freeze({ autumn: "fall" });

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether `word` stands in `text` as a whole word. */
const hasWord = (text, word) => Boolean(word) && new RegExp(`(^|[^\\p{L}])${escapeRegex(word)}($|[^\\p{L}])`, "u").test(text);

/**
 * The generator season a calendar season stands for, or null when none does.
 * Pure. Decided in order: the Judge's map (generator keys, comma-separated, in
 * the calendar's season order), then the calendar season's name as a whole word
 * (a generator key, its localized label, or the alias `autumn`), then — only for
 * a calendar of exactly four — the order Foundry's default calendar keeps.
 * Null leaves the season the party declared standing.
 *
 * @param {{index: number, name: string, count: number}|null} season  a `calendarSeason()` reading
 * @param {object} [o]
 * @param {string} [o.map]  the world's mapping setting
 * @param {readonly string[]} [o.keys]  the generator's season keys
 * @param {Record<string, string>} [o.labels]  each key's localized label
 * @returns {string|null}
 */
export function seasonKeyFor(season, { map = "", keys = SEASONS, labels = {} } = {}) {
  if (!season || !Number.isInteger(season.index)) return null;
  const listed = String(map ?? "").split(",").map((s) => s.trim().toLowerCase());
  if (listed.some(Boolean)) {
    const hit = listed[season.index];
    if (keys.includes(hit)) return hit;
  }
  const name = String(season.name ?? "").toLowerCase();
  for (const key of keys) {
    if (hasWord(name, key) || hasWord(name, String(labels[key] ?? "").toLowerCase())) return key;
  }
  for (const [alias, key] of Object.entries(SEASON_ALIASES)) {
    if (keys.includes(key) && hasWord(name, alias)) return key;
  }
  if (season.count === 4) {
    const key = FOUR_SEASON_ORDER[season.index];
    if (keys.includes(key)) return key;
  }
  return null;
}

/**
 * The Köppen climate codes the generator accepts, shipped as keys; what each
 * is worth per season arrives with the `climateModifiers` table. `group`
 * drives the picker's optgroups.
 */
export const CLIMATES = Object.freeze({
  Af: { label: "ACKS-FORMATION.travel.weather.climates.Af", group: "A" },
  Am: { label: "ACKS-FORMATION.travel.weather.climates.Am", group: "A" },
  Aw: { label: "ACKS-FORMATION.travel.weather.climates.Aw", group: "A" },
  As: { label: "ACKS-FORMATION.travel.weather.climates.As", group: "A" },
  BWh: { label: "ACKS-FORMATION.travel.weather.climates.BWh", group: "B" },
  BWk: { label: "ACKS-FORMATION.travel.weather.climates.BWk", group: "B" },
  BSh: { label: "ACKS-FORMATION.travel.weather.climates.BSh", group: "B" },
  BSk: { label: "ACKS-FORMATION.travel.weather.climates.BSk", group: "B" },
  Csa: { label: "ACKS-FORMATION.travel.weather.climates.Csa", group: "C" },
  Csb: { label: "ACKS-FORMATION.travel.weather.climates.Csb", group: "C" },
  Csc: { label: "ACKS-FORMATION.travel.weather.climates.Csc", group: "C" },
  Cwa: { label: "ACKS-FORMATION.travel.weather.climates.Cwa", group: "C" },
  Cwb: { label: "ACKS-FORMATION.travel.weather.climates.Cwb", group: "C" },
  Cwc: { label: "ACKS-FORMATION.travel.weather.climates.Cwc", group: "C" },
  Cfa: { label: "ACKS-FORMATION.travel.weather.climates.Cfa", group: "C" },
  Cfb: { label: "ACKS-FORMATION.travel.weather.climates.Cfb", group: "C" },
  Cfc: { label: "ACKS-FORMATION.travel.weather.climates.Cfc", group: "C" },
  Dsa: { label: "ACKS-FORMATION.travel.weather.climates.Dsa", group: "D" },
  Dsb: { label: "ACKS-FORMATION.travel.weather.climates.Dsb", group: "D" },
  Dsc: { label: "ACKS-FORMATION.travel.weather.climates.Dsc", group: "D" },
  Dwa: { label: "ACKS-FORMATION.travel.weather.climates.Dwa", group: "D" },
  Dwb: { label: "ACKS-FORMATION.travel.weather.climates.Dwb", group: "D" },
  Dwc: { label: "ACKS-FORMATION.travel.weather.climates.Dwc", group: "D" },
  Dwd: { label: "ACKS-FORMATION.travel.weather.climates.Dwd", group: "D" },
  Dfa: { label: "ACKS-FORMATION.travel.weather.climates.Dfa", group: "D" },
  Dfb: { label: "ACKS-FORMATION.travel.weather.climates.Dfb", group: "D" },
  Dfc: { label: "ACKS-FORMATION.travel.weather.climates.Dfc", group: "D" },
  Dfd: { label: "ACKS-FORMATION.travel.weather.climates.Dfd", group: "D" },
  ET: { label: "ACKS-FORMATION.travel.weather.climates.ET", group: "E" },
  EF: { label: "ACKS-FORMATION.travel.weather.climates.EF", group: "E" },
});

/**
 * The mechanical weather conditions (RR ch. 6). Speed factors come from the
 * `conditionSpeed` table and the rest from the features that consume them;
 * effects of several at once stack.
 */
export const CONDITIONS = Object.freeze({
  frigid: { label: "ACKS-FORMATION.travel.weather.cond.frigid", icon: "fa-icicles" },
  cold: { label: "ACKS-FORMATION.travel.weather.cond.cold", icon: "fa-mitten acks-extras-gi--fur-boot" },
  sweltering: { label: "ACKS-FORMATION.travel.weather.cond.sweltering", icon: "fa-fire" },
  drizzly: { label: "ACKS-FORMATION.travel.weather.cond.drizzly", icon: "fa-cloud-rain" },
  flurry: { label: "ACKS-FORMATION.travel.weather.cond.flurry", icon: "fa-cloud-snow acks-extras-gi--snowing" },
  foggy: { label: "ACKS-FORMATION.travel.weather.cond.foggy", icon: "fa-smog" },
  rainy: { label: "ACKS-FORMATION.travel.weather.cond.rainy", icon: "fa-cloud-showers-heavy" },
  snowy: { label: "ACKS-FORMATION.travel.weather.cond.snowy", icon: "fa-cloud-snow acks-extras-gi--snowing" },
  sunbaked: { label: "ACKS-FORMATION.travel.weather.cond.sunbaked", icon: "fa-sun-plant-wilt" },
  windy: { label: "ACKS-FORMATION.travel.weather.cond.windy", icon: "fa-wind" },
  stormy: { label: "ACKS-FORMATION.travel.weather.cond.stormy", icon: "fa-cloud-bolt" },
  muddy: { label: "ACKS-FORMATION.travel.weather.cond.muddy", icon: "fa-water" },
  snowbound: { label: "ACKS-FORMATION.travel.weather.cond.snowbound", icon: "fa-cloud-snow acks-extras-gi--snowing" },
});

/** The footing before any weather has touched it. */
export function freshFooting() {
  return { mud: "none", snow: false, runs: {} };
}

/**
 * The active condition keys for a day's sky and ground, in CONDITIONS order
 * — the derivation every consumer (chips, factors, the log) shares.
 */
export function conditionsOf({ temperature = "", precipitation = "", wind = "", footing = null } = {}) {
  const set = new Set();
  const t = TEMPERATURE_BANDS[temperature];
  if (t?.condition) set.add(t.condition);
  if (PRECIPITATION_KINDS[precipitation]?.condition) set.add(precipitation);
  const w = WIND_BANDS[wind];
  if (w?.condition) set.add(w.condition);
  if (footing?.mud === "muddy") set.add("muddy");
  if (footing?.snow) set.add("snowbound");
  return Object.keys(CONDITIONS).filter((k) => set.has(k));
}

/**
 * The combination rules, applied to a rolled precipitation: freezing air
 * first (drizzle to flurries, rain to snow), then — only when nothing froze
 * — still air (drizzle to mist, rain to fog). Day temperature governs.
 */
export function applyRewrites({ temperature = "", precipitation = "", wind = "" } = {}) {
  let p = precipitation;
  if (TEMPERATURE_BANDS[temperature]?.freezing) {
    if (p === "drizzly") p = "flurry";
    else if (p === "rainy") p = "snowy";
  } else if (WIND_BANDS[wind]?.stills) {
    if (p === "drizzly") p = "misty";
    else if (p === "rainy") p = "foggy";
  }
  return p;
}

/** One 2d6, from an injectable uniform rng. */
const roll2d6 = (rng) => 2 + Math.floor(rng() * 6) + Math.floor(rng() * 6);

/**
 * The weather-fronts drift (JJ 39): today's roll slides toward yesterday's by
 * the imported `fronts` row's `step`, never past it, and the unmodified results
 * the row's `exempt` lists stand. With no row imported nothing drifts.
 */
export function frontShift(natural, prior) {
  const row = optTable(WEATHER_DOC, "fronts");
  const step = numOrNull(row?.step);
  if (step == null || step <= 0) return natural;
  const spared = Array.isArray(row.exempt) ? row.exempt : String(row.exempt ?? "").match(/\d+/g) ?? [];
  if (spared.some((n) => Number(n) === natural)) return natural;
  if (!Number.isFinite(prior) || prior === natural) return natural;
  return natural + Math.sign(prior - natural) * Math.min(step, Math.abs(prior - natural));
}

/** The temperature tables' ids, by whether the climate's day modifier is above zero. */
const TEMPERATURE_TABLES = Object.freeze({ low: "dailyTemperatureLow", high: "dailyTemperatureHigh" });

/**
 * What a day's three throws are made on under a climate and a season.
 * @param {string} climate a CLIMATES key
 * @param {string} season a SEASONS entry
 * @returns {{mods: Record<string, unknown> | undefined, tables: {t: string, p: string, w: string}}} `mods` undefined where the grid does not answer
 */
export function dayThrows(climate, season) {
  const mods = /** @type {Record<string, unknown> | undefined} */ (optTable(WEATHER_DOC, "climateModifiers")?.[climate]?.[season]);
  return { mods, tables: { t: Number(mods?.tDay) <= 0 ? TEMPERATURE_TABLES.low : TEMPERATURE_TABLES.high, p: "dailyPrecipitation", w: "dailyWind" } };
}

/**
 * The words each daily table's bands are named by; a table naming others says no weather.
 * @type {Readonly<Record<string, object>>}
 */
const DAILY_WORDS = Object.freeze({ [TEMPERATURE_TABLES.low]: TEMPERATURE_BANDS, [TEMPERATURE_TABLES.high]: TEMPERATURE_BANDS, dailyPrecipitation: PRECIPITATION_KINDS, dailyWind: WIND_BANDS });

/**
 * Whether every band of a decoded daily table names a weather this module knows.
 * @type {(tableId: string, bands: {key: string}[]) => boolean}
 */
export const namesWeather = (tableId, bands) => bands.length > 0 && bands.every(({ key }) => Object.hasOwn(DAILY_WORDS[tableId] ?? {}, key));

/** @typedef {{id: string, natural: number, modifier: number, by: number}} DayThrow One throw as the day read it: the climate's modifier by its id, and a hand's change to it. */

/**
 * A day's weather from the registered tables.
 *
 * @param {object} o
 * @param {string} o.climate a CLIMATES key
 * @param {string} o.season a SEASONS entry
 * @param {{t,p,w}} [o.prior] yesterday's naturals, for the fronts drift
 * @param {boolean} [o.fronts] apply the drift
 * @param {function} [o.rng] uniform [0,1) source, injectable for tests
 * @param {{t,p,w}} [o.rolls] fixed naturals instead of rolling (tests)
 * @param {{t?: number, p?: number, w?: number}} [o.by] a hand's change to each throw's modifier
 * @returns {{ok, missing: string[], temperature, temperatureNight,
 *   precipitation, wind, rolls: {t,p,w}, rolled: string, throws: DayThrow[]}} — `ok: false` names what the
 *   registry lacks, and the caller leaves the manual picks standing.
 */
export function generateDay({ climate = "", season = "spring", prior = null, fronts = false, rng = uniform, rolls = null, by = {} } = {}) {
  const missing = [];
  if (!CLIMATES[climate]) missing.push("climate");
  const { mods, tables } = dayThrows(climate, season);
  if (!missing.length && !mods) missing.push("climateModifiers");

  const [tempTable, precipTable, windTable] = [tables.t, tables.p, tables.w].map((id) => optTable(WEATHER_DOC, id));
  if (mods && !Array.isArray(tempTable)) missing.push(tables.t);
  if (!Array.isArray(precipTable)) missing.push(tables.p);
  if (!Array.isArray(windTable)) missing.push(tables.w);
  if (missing.length) return { ok: false, missing };

  let n = rolls ?? { t: roll2d6(rng), p: roll2d6(rng), w: roll2d6(rng) };
  if (fronts && prior) {
    n = { t: frontShift(n.t, prior.t), p: frontShift(n.p, prior.p), w: frontShift(n.w, prior.w) };
  }

  const band = (table, total, vocab) => {
    const key = bracketRow(table, total)?.key;
    return vocab[key] ? key : "";
  };
  const modOf = (/** @type {string} */ id, change = 0) => Number(mods[id] || 0) + change;
  const thrown = (/** @type {string} */ id, /** @type {number} */ natural, change = 0) => ({ id, natural, modifier: modOf(id), by: change });
  const temperature = band(tempTable, n.t + modOf("tDay", by.t), TEMPERATURE_BANDS);
  const temperatureNight = band(tempTable, n.t + modOf("tNight", by.t), TEMPERATURE_BANDS);
  const wind = band(windTable, n.w + modOf("w", by.w), WIND_BANDS);
  const rolled = band(precipTable, n.p + modOf("p", by.p), PRECIPITATION_KINDS);
  const precipitation = applyRewrites({ temperature, precipitation: rolled, wind });

  const dice = /** @type {{t: number, p: number, w: number}} */ (n);
  const throws = [thrown("tDay", dice.t, by.t), thrown("tNight", dice.t, by.t), thrown("p", dice.p, by.p), thrown("w", dice.w, by.w)];
  return { ok: true, missing: [], temperature, temperatureNight, precipitation, wind, rolls: n, rolled, throws };
}

/**
 * A finished day settles onto the ground: the footing state machine.
 *
 * The transitions ship: snow lies after enough snowy or flurry days; snow
 * leaves under warm days, and its melt-water is mud; rain muds the terrains
 * that take mud; a freezing fair day hardens mud and a thaw softens it again;
 * fair days dry it. Every threshold is read from the `accumulation` table;
 * absent, the footing holds still and the Judge's manual controls are the
 * weather. See docs/formation/DECISIONS.md, "Weather: the sky's structure ships, its numbers do not".
 *
 * Consecutive-day counters live in `runs` and reset the day their condition breaks.
 */
export function advanceGround(footing, { temperature = "", precipitation = "", mudProne = true } = {}) {
  const th = optTable(WEATHER_DOC, "accumulation");
  const f = { ...freshFooting(), ...footing };
  if (!th) return { ...f, missing: true };

  const p = PRECIPITATION_KINDS[precipitation] ?? {};
  const t = TEMPERATURE_BANDS[temperature] ?? {};
  const fair = Boolean(p.fair);
  const freezing = Boolean(t.freezing);
  const sweltering = temperature === "sweltering";
  const moderate = !freezing && !sweltering && Boolean(temperature);

  const r = { ...f.runs };
  const step = (key, on) => { r[key] = on ? Math.min(999, (Number(r[key]) || 0) + 1) : 0; };
  step("drizzly", precipitation === "drizzly");
  step("rainy", precipitation === "rainy");
  step("flurry", precipitation === "flurry");
  step("snowy", precipitation === "snowy");
  step("fairModerate", fair && moderate);
  step("fairSweltering", fair && sweltering);
  step("fairFreezing", fair && freezing);
  step("tempModerate", moderate);
  step("tempSweltering", sweltering);

  const met = (run, key) => Number.isFinite(Number(th[key])) && run >= Number(th[key]);
  let { mud, snow } = f;

  // A day that creates mud does not also count as its first drying day.
  const freshMud = () => {
    mud = "muddy";
    r.fairModerate = 0;
    r.fairSweltering = 0;
  };
  if (!snow && (met(r.snowy, "snowFromSnowy") || met(r.flurry, "snowFromFlurry"))) snow = true;
  if (snow && (met(r.tempSweltering, "snowMeltSweltering") || met(r.tempModerate, "snowMeltModerate"))) {
    snow = false;
    freshMud();
    r.tempModerate = 0;
    r.tempSweltering = 0;
  }
  if (mud === "none" && mudProne && (met(r.rainy, "mudFromRainy") || met(r.drizzly, "mudFromDrizzly"))) mud = "muddy";
  if (mud === "frozen" && !freezing) freshMud();
  if (mud === "muddy" && met(r.fairFreezing, "mudFreeze")) mud = "frozen";
  if (mud === "muddy" && (met(r.fairSweltering, "mudDrySweltering") || met(r.fairModerate, "mudDryModerate"))) mud = "none";

  return { mud, snow, runs: r };
}

/** Whether the terrain under the march takes mud at all. */
export function terrainMudProne(terrain) {
  return Boolean(TERRAIN[String(terrain)]?.mudProne);
}

/** Whether the registry holds enough of the `weather` document to generate. */
export function generatorReady() {
  return Boolean(optTable(WEATHER_DOC, "climateModifiers")
    && optTable(WEATHER_DOC, "dailyPrecipitation")
    && optTable(WEATHER_DOC, "dailyWind")
    && (optTable(WEATHER_DOC, "dailyTemperatureLow") || optTable(WEATHER_DOC, "dailyTemperatureHigh")));
}
