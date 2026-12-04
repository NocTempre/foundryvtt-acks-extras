/**
 * A vessel's own clock (RR ch. 7): a ship's day is not a party's day. An
 * expedition speed is miles over a dedicated march's hours; a voyage speed is
 * miles over the vessel's own day — so the two live in separate
 * modules, agreeing only on the HOUR, never a single "miles per day" field.
 *
 * The length of the vessel's day is printed and is read from the imported
 * `voyages` table `day` (RR p. 316); until it is imported the hour-based
 * figures are null. The ruling is docs/vehicles/DECISIONS.md, 2026-08-15.
 */
import { paceFigures } from "../lib/movement-scales.mjs";
import { seaSpeeds, VOYAGES_DOC } from "./vehicle-speed.mjs";
import { optTable } from "../lib/tables.mjs";
import { speedFactor, roundVoyage, roundCombat } from "./vessel-damage.mjs";

/**
 * Hours a crew works a vessel in a day — not the dedicated march's a party
 * walks — from the imported `day` table; null until imported.
 */
export function voyageHours() {
  const hours = Number(optTable(VOYAGES_DOC, "day")?.hours);
  return Number.isInteger(hours) && hours >= 1 ? hours : null;
}

/** Hours in a day when sail, sea room, a navigator and a full crew allow it. */
export const ROUND_THE_CLOCK_HOURS = 24;

/** A voyage speed is a day's distance; this is the hour inside it. Null while the day's hours are not imported. */
export const milesPerHour = (milesPerDay) => {
  const hours = voyageHours();
  return hours == null ? null : (Number(milesPerDay) || 0) / hours;
};

/**
 * Whether this vessel may keep sailing after dark.
 *
 * All four conditions, and the rule names each for a reason: under oar the
 * rowers must sleep, in sight of land the risk is grounding, without a
 * navigator she cannot hold a course she cannot check, and short-handed there
 * is nobody to relieve the watch.
 */
export function canSailRoundTheClock({ underSail = false, openSea = false, navigator = false, fullCrew = false } = {}) {
  const missing = [];
  if (!underSail) missing.push("underSail");
  if (!openSea) missing.push("openSea");
  if (!navigator) missing.push("navigator");
  if (!fullCrew) missing.push("fullCrew");
  return { allowed: missing.length === 0, missing };
}

/**
 * A vessel's day, as it actually stands: her printed speed, less what the
 * wind, her belly, her missing hands and her broken hull take from it.
 *
 * Crew and hull do not stack — `speedFactor` has already taken the worse of
 * the two — so this applies it once, to a speed the wind has already scaled.
 *
 * @param {object} vehicle the vehicle's `system` data
 * @param {object} [o]
 * @param {string} [o.wind] a key of WIND
 * @param {boolean} [o.underSail] sailing rather than rowing
 * @param {boolean} [o.roundTheClock] sailing through the night as well
 * @param {object[]} [o.roles] the EFFECTIVE crew rows (typed plus named), fed
 *   to BOTH derivations so the divide-back-out below stays honest
 * @returns {{milesPerDay, milesPerHour, hours, combatFeet, factor, worst, doubled, reasons}}
 *   A figure is null where a figure it stands on is not imported (`seaSpeeds`);
 *   `hours` and `milesPerHour` are null while the day's hours are not, and
 *   a round-the-clock day then has no distance, since it is scaled by the
 *   day's length over the ordinary day's.
 */
export function voyageDay(vehicle, { wind = "moderate", underSail = true, roundTheClock = false, roles = null } = {}) {
  const speeds = seaSpeeds(vehicle, { wind, roles });
  const { factor, worst, crew, hull } = speedFactor(vehicle, { roles });

  // seaSpeeds already applied the CREW shortfall. Re-applying it here would
  // square it, so the hull is divided back out against the crew figure and
  // only the worse of the two is left standing.
  const applied = crew > 0 ? factor / crew : factor;
  const base = underSail ? speeds.voyageSail : speeds.voyageOar;
  const hours = voyageHours();
  const reach = base == null ? null : roundVoyage(base * applied);
  // Sailing round the clock covers the listed distance again for each further
  // ordinary day it spans.
  const stretch = roundTheClock ? (hours == null ? null : ROUND_THE_CLOCK_HOURS / hours) : 1;
  const combatBase = underSail ? speeds.sail : speeds.oarCruise;

  const reasons = [...speeds.reasons];
  if (hull < 1) reasons.push({ key: "hullDamage", factor: hull });
  if (worst === "hull" && hull < crew) reasons.push({ key: "hullGoverns", factor: hull });

  return {
    milesPerDay: reach == null || stretch == null ? null : reach * stretch,
    // The HOUR does not change when the day lengthens: she sails longer, not faster.
    milesPerHour: reach == null ? null : milesPerHour(reach),
    hours: roundTheClock ? ROUND_THE_CLOCK_HOURS : hours,
    combatFeet: combatBase == null ? null : roundCombat(combatBase * applied),
    factor,
    worst,
    doubled: roundTheClock,
    reasons,
  };
}

/**
 * A party marches its dedicated day's hours and a ship works her own, so the
 * only honest way to state one against the other is per hour. The party's hours
 * are the imported dedicated day (`paceFigures`); without them the party's hour
 * and the comparison are null, never a default.
 *
 * @param {number} vesselMilesPerDay her voyage speed
 * @param {number} partyMilesPerDay the formation's expedition speed
 * @returns {{vesselPerHour: number|null, partyPerHour: number|null, marchHours: number|null,
 *   voyageHours: number|null, faster: "vessel"|"party"|"equal"|null}}
 */
export function compareToMarch(vesselMilesPerDay, partyMilesPerDay) {
  const marchHours = paceFigures("dedicated").hours;
  const ship = milesPerHour(vesselMilesPerDay);
  const march = marchHours == null ? null : (Number(partyMilesPerDay) || 0) / marchHours;
  return {
    vesselPerHour: ship,
    partyPerHour: march,
    marchHours,
    voyageHours: voyageHours(),
    faster: march == null || ship == null ? null : ship > march ? "vessel" : ship < march ? "party" : "equal",
  };
}

