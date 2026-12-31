// @ts-check
/**
 * What a party's travel record says: its day, slots, pace, country and seat on the map,
 * read from the formation and never written here but for the seat (`seatJourneyHex`).
 * `travel.mjs` runs the day.
 */
import { numOrNull } from "../lib/util.mjs";
import { tokenCentre } from "../lib/token-centre.mjs";
import { patchFormation, derivedMovementMode } from "./formation-model.mjs";
import { TRAVEL_PACE } from "../lib/movement-scales.mjs";
import { atRestAncillaryHours, atRestKnown } from "./at-rest.mjs";
import { hexLabelFromOffset, isHexScene } from "../battlemap/terrain-paint.mjs";
import { COUNTRY_KEYS, countryAt, riverTableFor } from "../battlemap/country.mjs";
import { FOLLOWING_KINDS, TERRITORY_KEYS } from "../lib/country-keys.mjs";
import { isIndoors, TRAVEL_MODES } from "../lib/vocab.mjs";
import { seaIn } from "./sea-record.mjs";
import { SLOT_HOURS } from "./march.mjs";
import { CLIMATES, freshFooting } from "./weather.mjs";
import { ROAD_KINDS } from "../vehicles/vehicle-speed.mjs";
import { settlementOf, HOUR_MODES } from "./settlement.mjs";
import { headsOf } from "./camp-head.mjs";
import { isMode } from "../lib/movement-modes.mjs";
import { FLIGHT_LOADS } from "./flight.mjs";
import { lostOf } from "./lost.mjs";
import { shadowFor } from "./shadow.mjs";

/**
 * How many ancillary activities a fresh day budgets: the imported ancillary
 * hours (the `travel` document's `expedition` table, RR p. 272, stored on the
 * party actor by the figure keeper: `at-rest.mjs`), cut into slots of
 * `SLOT_HOURS`. Null while those hours are not imported, and a fresh day then
 * carries no slots. A stored day keeps the slots it was made with. Null also
 * while the hours are not yet computed: a writer that stores a day built from it
 * checks `slotsKnown` first.
 * @param {unknown} [formation] the formation record, which names its party actor
 * @returns {number|null}
 */
export function ancillarySlots(formation) {
  const hours = atRestAncillaryHours(formation);
  return hours == null ? null : Math.floor(hours / SLOT_HOURS);
}

/** Whether `ancillarySlots` is the party's answer: its actor stores the hours (or it has none to). */
export const slotsKnown = atRestKnown;

/**
 * How the day itself is spent: a forced march spends every ancillary slot on
 * the road, and camp is a day that goes nowhere.
 */
export const DAY_KINDS = /** @type {*} */ (Object.freeze({
  march: { label: "ACKS-FORMATION.travel.day.march", pace: "dedicated", travels: true },
  forced: { label: "ACKS-FORMATION.travel.day.forced", pace: "forced", travels: true, consumesAncillary: true },
  camp: { label: "ACKS-FORMATION.travel.day.camp", pace: null, travels: false },
}));

/** A declared count as a whole number of at least zero. */
export const trapCount = (/** @type {*} */ n) => Math.max(0, Math.floor(Number(n) || 0));

/**
 * A fresh, unspent day board, with the slots the formation's party stores.
 * @param {string} [kind]
 * @param {unknown} [formation] the formation record, which names its party actor
 */
export function freshDay(kind = "march", formation = null) {
  const spec = DAY_KINDS[kind] ? kind : "march";
  const slots = ancillarySlots(formation) ?? 0;
  return {
    kind: spec,
    activities: Array.from({ length: slots }, () => null),
    hexesEntered: 0,
    // Extra distance the day's bends cost over straight crossings, in hexes.
    winding: 0,
    // What the day has spent, unrounded: miles walked, the hours those miles
    // took (the march's hours, not a resolved ancillary slot's), the miles and
    // seconds not yet worth a cadence unit or a whole second (`spendMarch`),
    // and the seconds the world clock has advanced for the day, slots included.
    miles: 0,
    hours: 0,
    cadenceCarry: 0,
    carrySeconds: 0,
    secondsAdvanced: 0,
    // Which ancillary slots have been resolved (a search hour, a forage).
    done: Array.from({ length: slots }, () => false),
    /** Whether the party has been asked to call this day done; a kind change resets it. */
    offered: false,
    // The dawn of the night whose encounters are thrown for already (`rest-stop.mjs`), or 0.
    nightThrown: 0,
    // The day's own declaration: how many traps the order managed. It ends
    // with the day. Going without sleep is a head's (`camp-head.mjs`).
    traps: 0,
    // Who called the plan settled and when (`dayConfirmedOf`); null until
    // someone does, and null again after any change to the kind, a box or the
    // traps (`dayPlanChanged`).
    confirmed: null,
  };
}

/**
 * A stored confirmation as `{by, at}` (the confirming user's id and the world
 * clock's seconds), or null for anything that is not one.
 * @param {*} raw
 */
export function dayConfirmedOf(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.by !== "string" || !raw.by) return null;
  return { by: raw.by, at: Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0 };
}

/**
 * What each country key answers when no source says anything: the module's
 * own defaults, the last source `travelOf` consults.
 */
export const COUNTRY_DEFAULTS = /** @type {*} */ (Object.freeze({
  ground: "grassland",
  encounterTerrain: "",
  territory: "borderlands",
  climate: "",
  road: "none",
  following: "none",
}));

/**
 * Which values each country key may take, from any source. An encounter
 * terrain is checked against its own vocabulary at use, by the encounter
 * engine, so travel takes any non-empty key without importing it.
 */
export const COUNTRY_VALID = /** @type {*} */ (Object.freeze({
  ground: (/** @type {*} */ v) => typeof v === "string" && v !== "",
  encounterTerrain: (/** @type {*} */ v) => typeof v === "string" && v !== "",
  territory: (/** @type {string} */ v) => TERRITORY_KEYS.includes(v),
  climate: (/** @type {*} */ v) => typeof v === "string" && Object.hasOwn(CLIMATES, v),
  road: (/** @type {*} */ v) => ROAD_KINDS.includes(v),
  following: (/** @type {*} */ v) => FOLLOWING_KINDS.includes(v),
}));

/** The movement mode that carries a party on the water (`MOVEMENT_MODES.vessel`). */
const WATER_BORNE = "vessel";

/**
 * The modes that stand on the Judge's word alone: hours aloft are declared, and
 * a boat nobody holds a sheet for has no attachment to read.
 */
const DECLARED_MODES = Object.freeze(["flying", WATER_BORNE]);

/**
 * The Judge's word on how the whole party moves (`movement.set`), a mode key,
 * or null for the automatic reading.
 * @param {*} t
 */
function movementSetOf(t) {
  const set = t.movement?.set;
  return isMode(set) ? set : null;
}

/** The mode in force: a declared mode's word, else what the attachments say. */
const movementModeOf = (/** @type {*} */ formation, /** @type {*} */ set) => (DECLARED_MODES.includes(set) ? set : derivedMovementMode(formation));

/**
 * The map's cached reading (`travel.map`) where it still describes the party:
 * written on the scene the party's token stands on now. Anywhere else, or with
 * no party token, the map says nothing.
 * @param {*} formation
 * @param {*} t
 */
function mapReadingOf(formation, t) {
  const map = t.map;
  if (!map || typeof map !== "object") return null;
  if (!map.sceneId || map.sceneId !== formation?.sceneId || !formation?.tokenId) return null;
  return map;
}

/**
 * The six country keys resolved, each by the first source that answers it:
 * the Judge's override (`travel.override`), the map's reading of the party's
 * hex (`travel.map`), the declared record, then the module's default. A
 * declared value equal to the default reads as the default.
 *
 * The map's provenance is the reading's own `source` passed through: `map`,
 * `scene`, or the key of the layer that derived the value; a reading naming no
 * source is the map's.
 *
 * While the party moves on the water and a water line runs under it, the map's
 * encounter terrain is the river's table for the ground. An overridden ground
 * takes the table with it: the map's and the record's tables describe the
 * ground they were read with, so neither answers and the ground's own table
 * (`encounterTerrainFor`) does. The river's table stands.
 *
 * `mapValues` is what the map alone answers for each key, null where it says
 * nothing, whether or not a source above it won.
 *
 * @param {*} formation
 * @param {*} t
 * @param {*} movementMode
 * @returns {{values: Record<string, string>, provenance: Record<string,
 *   string>, mapValues: Record<string, string|null>, map: object|null}}
 *   `provenance` is `override`, `map`, `scene`, a deriving layer's key,
 *   `declared` or `default`
 */
export function resolveCountry(formation, t, movementMode) {
  const map = mapReadingOf(formation, t);
  const override = t.override && typeof t.override === "object" ? t.override : {};
  /** @type {*} */
  const declared = {
    ground: t.ground ?? formation?.ground,
    encounterTerrain: t.encounterTerrain,
    territory: t.territory,
    climate: t.weather?.climate,
    road: t.road,
    following: t.following,
  };
  const waterBorne = movementMode === WATER_BORNE && Boolean(map?.water);
  /** @type {*} */
  const values = {};
  /** @type {*} */
  const provenance = {};
  /** @type {*} */
  const mapValues = {};
  for (const key of COUNTRY_KEYS) {
    const valid = COUNTRY_VALID[key];
    // `ground` is first in COUNTRY_KEYS, so the river's table reads the resolved ground.
    const river = key === "encounterTerrain" && waterBorne;
    const fromMap = river ? riverTableFor(values.ground) : map?.[key];
    mapValues[key] = valid(fromMap) ? fromMap : null;
    if (valid(override[key])) {
      values[key] = override[key];
      provenance[key] = "override";
      continue;
    }
    // A table read with another ground is not the overridden ground's.
    const grounded = key === "encounterTerrain" && !river && provenance.ground === "override";
    if (mapValues[key] != null && !grounded) {
      values[key] = fromMap;
      // Afloat, the river's table is the map's water.
      provenance[key] = (!river && map.source?.[key]) || "map";
      continue;
    }
    if (!grounded && valid(declared[key]) && declared[key] !== COUNTRY_DEFAULTS[key]) {
      values[key] = declared[key];
      provenance[key] = "declared";
      continue;
    }
    values[key] = COUNTRY_DEFAULTS[key];
    provenance[key] = "default";
  }
  return { values, provenance, mapValues, map };
}

/**
 * What a player's seat is shown of the hex the party stands in, the Judge's
 * choice (`travel.shown`): `believed`, the party token's hex as the map reads
 * it, and the default; `unknown`, a blank plate and no country at all.
 */
export const SHOWN_KINDS = Object.freeze(["believed", "unknown"]);

/** How many navigation throws `travel.navigation.history` keeps, newest first. */
export const NAVIGATION_HISTORY = 10;

/** Who made a navigation throw: the day's first step off a road, or the Judge's own press. */
export const NAVIGATION_BY = Object.freeze(["step", "judge"]);

/** The Judge's answer to "is there anything here" as the record keeps it: the stock's, yes or no; null where nothing was said. */
const PRESENT_ANSWERS = Object.freeze(["stock", "yes", "no"]);

export const campPresent = (/** @type {*} */ v) => (PRESENT_ANSWERS.includes(v) ? v : null);

/** What the search looks for: a point's id, `elsewhere`, or `anything` for an empty or missing word. */
export const campTarget = (/** @type {*} */ v) => (typeof v === "string" && v ? v : "anything");

/** A day key as `journeyDayKey` writes it, or null for anything that is not a non-empty string. */
const dayKeyOrNull = (/** @type {*} */ v) => (typeof v === "string" && v ? v : null);

/** A whole day count, or null for anything that is not a finite number. */
const dayCountOrNull = (/** @type {*} */ v) => {
  const n = numOrNull(v);
  return n == null ? null : Math.floor(n);
};

/**
 * One stored throw normalized, or null for anything that is not one.
 * @param {*} e
 */
export function navigationEntryOf(e) {
  if (!e || typeof e !== "object") return null;
  return {
    day: dayKeyOrNull(e.day),
    count: dayCountOrNull(e.count),
    hexLabel: String(e.hexLabel ?? ""),
    target: numOrNull(e.target),
    total: numOrNull(e.total),
    natural: numOrNull(e.natural),
    success: typeof e.success === "boolean" ? e.success : null,
    by: NAVIGATION_BY.includes(e.by) ? e.by : NAVIGATION_BY[0],
  };
}

/**
 * The navigation record of a travel subtree, normalized: `thrownOn`, the day
 * key of the last throw (null when none was made); `lastResult`, that throw;
 * `history`, the last `NAVIGATION_HISTORY` throws, newest first. A throw is
 * `{ day, count, hexLabel, target, total, natural, success, by }`: `day` the
 * key it was claimed under (`journeyDayKey`), `count` the End-day counter it
 * was made on, which the sheet shows as the log shows its days; `success` is
 * null for a throw that could not be made (its target unimported).
 * @param {*} travel
 */
export function navigationOf(travel) {
  const n = travel?.navigation && typeof travel.navigation === "object" ? travel.navigation : {};
  return {
    thrownOn: dayKeyOrNull(n.thrownOn),
    lastResult: navigationEntryOf(n.lastResult),
    history: (Array.isArray(n.history) ? n.history : []).map(navigationEntryOf).filter(Boolean).slice(0, NAVIGATION_HISTORY),
  };
}

/**
 * The travel subtree with every key but the country's answered: what
 * `travelOf` resolves the country over, and `storedTravelOf` keeps it raw in.
 * @param {*} formation
 */
export function travelBase(formation) {
  const t = formation?.travel ?? {};
  return {
    mode: TRAVEL_MODES.includes(t.mode) ? t.mode : "delve",
    pace: /** @type {*} */ (TRAVEL_PACE)[t.pace] ? t.pace : "dedicated",
    weather: {
      raining: false,
      snowing: false,
      auto: false,
      fronts: false,
      climate: "",
      season: "spring",
      temperature: "",
      temperatureNight: "",
      precipitation: "",
      wind: "",
      // The night's light (`NIGHT_LIGHTS`), "" while nobody set it.
      moonlight: "",
      rolls: null,
      ...t.weather,
      footing: { ...freshFooting(), ...t.weather?.footing },
    },
    // Where day-or-night comes from (`HOUR_MODES`): the world clock unless the
    // Judge says otherwise.
    hour: Object.hasOwn(HOUR_MODES, t.hour ?? "") ? t.hour : "clock",
    hex: { label: "", note: "", i: null, j: null, ...t.hex },
    // `done` is one boolean per slot the day carries, however many it was made with.
    day: {
      ...freshDay("march", formation),
      ...t.day,
      done: (Array.isArray(t.day?.activities) ? t.day.activities : freshDay("march", formation).activities).map((/** @type {*} */ _, /** @type {*} */ n) => Boolean(t.day?.done?.[n])),
      traps: trapCount(t.day?.traps),
      confirmed: dayConfirmedOf(t.day?.confirmed),
    },
    // The camp's declarations: water is at hand (the hex's, one throw reads
    // it), the night's answers one head at a time (`camp-head.mjs`), and the
    // search's two answers, kept so the selects re-draw what the Judge chose.
    camp: {
      water: Boolean(t.camp?.water), heads: headsOf(t.camp?.heads),
      present: campPresent(t.camp?.present), target: campTarget(t.camp?.target),
    },
    // Traps declared on a day that did not make a whole batch, carried to the
    // next; and the runs the sky has kept a condition, keyed by condition.
    trapsCarry: trapCount(t.trapsCarry),
    weatherRuns: { ...t.weatherRuns },
    dayCount: Number(t.dayCount) || 0,
    lost: lostOf(t),
    // What a player's seat is shown of the party's hex (`SHOWN_KINDS`).
    shown: SHOWN_KINDS.includes(t.shown) ? t.shown : SHOWN_KINDS[0],
    navigation: navigationOf(t),
    // How the order moves (flying, afloat, on foot), independent of `mode`
    // above, which is the kind of adventuring. `mode` is the answer and is
    // never stored (`storedTravelOf`); `set` is the Judge's word.
    movement: {
      mode: movementModeOf(formation, movementSetOf(t)),
      set: movementSetOf(t),
      hoursAloft: Math.max(0, Number(t.movement?.hoursAloft) || 0),
      // The length of the travelling day, declared and never assumed, so a
      // flier that spent part of it aloft is priced on the share. Zero means the
      // whole travelling day was spent flying.
      dayHours: Math.max(0, Number(t.movement?.dayHours) || 0),
      load: /** @type {*} */ (FLIGHT_LOADS)[t.movement?.load] ? t.movement.load : "normal",
    },
    settlement: settlementOf(t),
    // The voyage: the wind's direction and the course, read while a vessel carries the party.
    sea: seaIn(t),
    // The arrangement as the last group press found it, for its Undo.
    lastArrangement: t.lastArrangement && typeof t.lastArrangement === "object" ? t.lastArrangement : null,
    log: Array.isArray(t.log) ? t.log : [],
  };
}

/**
 * The travel subtree, defaults answered and the country resolved; never
 * mutates the record. The six country keys (`ground`, `encounterTerrain`,
 * `territory`, `road`, `following`, and the climate at `weather.climate`)
 * are each the first answer of override → map → scene default → declared →
 * default (`resolveCountry`), and `provenance` names which answered. `map` and
 * `override` are the record's own. This is the reader's view: a writer spreads
 * `storedTravelOf`, or the resolved values would be written back as the
 * Judge's declaration.
 * @param {*} formation
 */
export function travelOf(formation) {
  const t = formation?.travel ?? {};
  const base = travelBase(formation);
  const { values, provenance } = resolveCountry(formation, t, base.movement.mode);
  return {
    ...base,
    ground: /** @type {*} */ (values).ground,
    road: /** @type {*} */ (values).road,
    following: /** @type {*} */ (values).following,
    territory: /** @type {*} */ (values).territory,
    encounterTerrain: /** @type {*} */ (values).encounterTerrain,
    weather: { ...base.weather, climate: /** @type {*} */ (values).climate },
    ...(t.map !== undefined ? { map: t.map } : {}),
    ...(t.override !== undefined ? { override: t.override } : {}),
    provenance,
  };
}

/**
 * The travel subtree as a writer spreads it: every key `travelOf` defaults is
 * defaulted the same way, and the country keys are left as stored (absent where
 * the record holds none) with `map` and `override` carried, so a patch writes
 * back only what it changed.
 * @param {*} formation
 */
export function storedTravelOf(formation) {
  const t = formation?.travel ?? {};
  /** @type {*} */
  const stored = travelBase(formation);
  for (const key of ["ground", "road", "following", "territory", "encounterTerrain", "map", "override"]) {
    if (t[key] !== undefined) stored[key] = t[key];
  }
  // The mode is an answer, never a fact of the record.
  delete stored.movement.mode;
  return stored;
}

/**
 * The day as a party in a dungeon or kept together has it: it keeps the record of the
 * journey it left, so its weather, its country, the water beside its road and
 * the kind of day it marched are not where it stands. Any other day is as read.
 * @template {{mode: string, camp: object, day: object}} T
 * @param {T} travel  a `travelOf` answer
 * @returns {T}
 */
export const underRoof = (travel) => (isIndoors(travel.mode)
  ? { ...travel, weather: {}, ground: "", road: "", following: "", encounterTerrain: "", camp: { ...travel.camp, water: false }, day: { ...travel.day, kind: "march", activities: [] } }
  : travel);

/**
 * The map's reading at a point, in the shape `travel.map` caches it:
 * `countryAt`'s six keys with their `source` and the `water` under the point,
 * plus the scene and the hex they were read on (`i`/`j` null off a hex grid)
 * and the world time `at` which they were read.
 * @param {*} scene
 * @param {*} point
 */
export function mapReadingAt(scene, point, { at = null } = {}) {
  /** @type {*} */
  const reading = countryAt(scene, point);
  const offset = isHexScene(scene) ? scene.grid.getOffset(point) : null;
  return {
    sceneId: scene?.id ?? null,
    i: offset?.i ?? null,
    j: offset?.j ?? null,
    at,
    ...Object.fromEntries(COUNTRY_KEYS.map((key) => [key, reading[key] ?? null])),
    source: { ...reading.source },
    water: reading.water ?? null,
  };
}

/**
 * Do two map readings say the same thing about the same place? `at` is not
 * compared, so a re-read that found nothing new is not worth a write.
 * @param {*} a
 * @param {*} b
 */
export function sameReading(a, b) {
  if (!a || !b) return a === b;
  if (a.sceneId !== b.sceneId || (a.i ?? null) !== (b.i ?? null) || (a.j ?? null) !== (b.j ?? null)) return false;
  for (const key of COUNTRY_KEYS) {
    if ((a[key] ?? null) !== (b[key] ?? null) || (a.source?.[key] ?? null) !== (b.source?.[key] ?? null)) return false;
  }
  return (a.water?.kind ?? null) === (b.water?.kind ?? null) && Boolean(a.water?.navigable) === Boolean(b.water?.navigable);
}

/**
 * Seat a journeying party under a token that was set down rather than walked
 * (stepped onto its true position): the hex and the map's reading of it change
 * and nothing is counted. Off a hex grid only the reading is written; a
 * formation not on a journey changes nothing. `at` is the corner to read at; a
 * caller hearing a move passes the stored one (`storedPosition`), since a drawn
 * token's own `x`/`y` lag it.
 * @param {*} tokenDoc
 * @param {*} formationId
 */
export function seatJourneyHex(tokenDoc, formationId, at = tokenDoc) {
  const scene = tokenDoc?.parent;
  if (!scene) return Promise.resolve(null);
  const corner = { x: at.x, y: at.y, width: tokenDoc.width, height: tokenDoc.height };
  const reading = mapReadingAt(scene, tokenCentre(corner, scene), { at: /** @type {*} */ (game.time?.worldTime ?? null) });
  const hexed = reading.i != null && reading.j != null;
  return patchFormation(formationId, /** @returns {*} */ (/** @type {*} */ record) => {
    /** @type {*} */
    const t = storedTravelOf(record);
    if (t.mode !== "journey") return false;
    const moved = hexed && !(t.hex.i === reading.i && t.hex.j === reading.j);
    if (!moved && sameReading(t.map, reading)) return false;
    record.travel = {
      ...t,
      ...(moved ? { hex: { ...t.hex, label: hexLabelFromOffset(reading), i: reading.i, j: reading.j } } : {}),
      map: reading,
    };
  });
}

/**
 * The travel subtree read where the party really is. While a lost episode is
 * open and its shadow stands on the episode's scene, this is `travelOf`
 * resolved over the map's reading at the shadow (hex, country, water), through
 * the Judge's override and the grounded rule as at the token; otherwise it is
 * `travelOf` itself. The reading is taken on the episode's scene even where
 * the party token has since been placed on another. The encounter column reads
 * this; the sheet reads `travelOf`, the hex the party believes it stands in.
 * Never written back.
 * @param {*} formation
 */
export function trueTravelOf(formation) {
  const t = travelOf(formation);
  if (!t.lost.phase) return t;
  /** @type {*} */
  const scene = game.scenes?.get(t.lost.sceneId ?? formation?.sceneId) ?? null;
  const shadow = scene ? shadowFor(scene, formation?.id) : null;
  if (!shadow) return t;
  const map = mapReadingAt(scene, tokenCentre(shadow, scene), { at: t.map?.at ?? null });
  const stored = formation.travel ?? {};
  const hex = map.i != null && map.j != null
    ? { ...stored.hex, label: hexLabelFromOffset(map), i: map.i, j: map.j }
    : stored.hex;
  return travelOf({ ...formation, sceneId: scene.id, travel: { ...stored, map, hex } });
}

/** The id a saved change to the land navigation throw is kept under on the party. */
export const NAVIGATION_THROW = "navigation";
