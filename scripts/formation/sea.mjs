// @ts-check
/**
 * The voyage the party is on, read from where each fact lives: the vessel's own
 * sheet for her speeds, hull, crew and waters, the people aboard for their arts,
 * the day's weather for the wind and the sky, and `travel.sea` for the course.
 */
import { vesselOf } from "./formation-model.mjs";
import { effectiveSeason } from "./travel.mjs";
import { travelOf } from "./travel-state.mjs";
import { seaIn } from "./sea-record.mjs";
import { conditionsOf } from "./weather.mjs";
import { optTable } from "../lib/tables.mjs";
import { derivedSkills, occupantsOf } from "../vehicles/occupants.mjs";
import { seaPace } from "../vehicles/sea-pace.mjs";
import { bestSeafaring, seaChoice } from "../vehicles/sea-throws.mjs";
import { effectiveCrewRoles } from "../vehicles/stations.mjs";
import { isMasterMariner, sailShare, VOYAGES_DOC, WIND } from "../vehicles/vehicle-speed.mjs";
import { canSailRoundTheClock } from "../vehicles/voyage.mjs";

/** @typedef {import("./sea-record.mjs").SeaRecord} SeaRecord */
/** @typedef {import("../vehicles/sea-pace.mjs").SeaPace} SeaPace */
/** @typedef {import("../vehicles/sea-pace.mjs").Hull & {speeds?: object}} ShipSystem */
/** @typedef {import("../vehicles/sea-throws.mjs").Vessel & {id: string, name: string, system: ShipSystem}} Ship */
/** @typedef {{wind: string, temperature: string, precipitation: string}} DayWeather */
/** @typedef {{mode: string, movement: {mode: string}, dayCount: number, weather: DayWeather, day: {miles?: number, kind?: string}}} Travel What a voyage reads of `travelOf`. */

/**
 * The journey as a voyage reads it.
 * @param {unknown} formation
 * @returns {Travel}
 */
export const voyageTravel = (formation) => /** @type {Travel} */ (/** @type {unknown} */ (travelOf(formation)));

/**
 * The vessel the party is making its journey in, null for a party not at sea.
 * @param {unknown} formation
 * @returns {Ship | null}
 */
export function shipAtSea(formation) {
  if (!formation) return null;
  const t = voyageTravel(formation);
  return t.mode === "journey" && t.movement.mode === "vessel" ? /** @type {Ship | null} */ (/** @type {unknown} */ (vesselOf(formation))) : null;
}

/**
 * Whether the party is making its journey aboard a vessel.
 * @param {unknown} formation
 * @returns {boolean}
 */
export const aboard = (formation) => shipAtSea(formation) !== null;

/**
 * One figure of a `voyages` record as printed, null while it is not imported.
 * @param {string} table
 * @param {string} key
 * @returns {unknown}
 */
export function seaFigure(table, key) {
  /** @type {unknown} */
  const row = optTable(VOYAGES_DOC, table);
  return row !== null && typeof row === "object" ? /** @type {unknown} */ (Reflect.get(row, key)) ?? null : null;
}

/**
 * What the sky puts on the course-keeping throw (RR p. 321).
 * @param {string[]} conditions
 * @returns {number}
 */
function courseModifier(conditions) {
  const worth = (/** @type {string} */ condition, /** @type {string} */ key) => (conditions.includes(condition) ? Number(seaFigure("seaWeather", key)) || 0 : 0);
  return worth("foggy", "fogNavigation") + worth("rainy", "rainNavigation");
}

/**
 * The voyage as it stands: `pace` her day's sailing, `night` whether she may
 * sail on and what is missing for it, `nightPace` what she would make, `crew` the hands at her stations.
 * @typedef {{ship: Ship, sea: SeaRecord, wind: string, water: string, conditions: string[], courseSky: number, pace: SeaPace, night: {allowed: boolean, missing: string[]}, nightPace: SeaPace, dayKey: number, crew: number}} Voyage
 */

/**
 * Read the voyage, with what a hand has put in place of the record's own.
 * @param {unknown} formation
 * @param {{wind?: string, from?: string, heading?: string}} [said]
 * @returns {Voyage | null} null for a party not at sea
 */
export function voyageOf(formation, { wind: windSaid, from, heading } = {}) {
  const ship = shipAtSea(formation);
  if (!ship) return null;
  const t = voyageTravel(formation);
  const held = seaIn(t);
  const sea = { ...held, from: from ?? held.from, heading: heading ?? held.heading };
  const wind = [windSaid, t.weather.wind].find((key) => key !== undefined && Object.hasOwn(WIND, key)) ?? "moderate";
  // A gale brings its rain, whatever the day's sky says (RR p. 319).
  const conditions = /** @type {string[]} */ (conditionsOf({ ...t.weather, wind, ...(wind === "gale" ? { precipitation: "rainy" } : {}) }));
  const { water } = seaChoice(ship);
  /** @type {unknown} */
  const hands = effectiveCrewRoles(ship.system, occupantsOf(/** @type {never} */ (ship)));
  const roles = /** @type {(import("../vehicles/vehicle-speed.mjs").CrewRow & {heads?: number})[]} */ (hands);
  const fullCrew = sailShare(roles, "even") >= 1;
  const leg = {
    sys: ship.system, roles, wind, course: sea,
    sky: { water, foggy: conditions.includes("foggy"), snowy: conditions.includes("snowy") },
    master: fullCrew && isMasterMariner(bestSeafaring(ship)),
  };
  return {
    ship, sea, wind, water, conditions, courseSky: courseModifier(conditions), dayKey: t.dayCount,
    crew: roles.reduce((sum, row) => sum + (row.heads ?? row.aboard ?? 0), 0),
    pace: seaPace(leg),
    night: canSailRoundTheClock({ underSail: sea.way === "sail", openSea: water === "openSea", navigator: derivedSkills(/** @type {never} */ (ship)).charts.has, fullCrew }),
    nightPace: seaPace({ ...leg, night: true }),
  };
}

/**
 * Whether the season's own bonus to the wind's strength applies.
 * @param {unknown} formation
 * @returns {boolean}
 */
export const inWinter = (formation) => effectiveSeason(voyageTravel(formation)).season === "winter";
