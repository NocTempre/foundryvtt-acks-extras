// @ts-check
/**
 * What a vessel makes in the wind she has: her voyage speed by the hour, the
 * point of sail her heading puts her on (RR p. 318), and what fog and snow
 * leave her (RR p. 321). Which point a heading comes to, who may tack and what
 * stands in place of what is here; every share is read from the `voyages`
 * document, and one that is not imported counts for nothing and is named.
 */
import { optTable } from "../lib/tables.mjs";
import { numOrNull } from "../lib/util.mjs";
import { VOYAGES_DOC, WIND, windSpec } from "./vehicle-speed.mjs";
import { voyageDay, voyageHours } from "./voyage.mjs";

/** The eight winds, clockwise from the north. */
export const COMPASS = Object.freeze(["n", "ne", "e", "se", "s", "sw", "w", "nw"]);

/** The points of sail, by the eighths of the compass between the heading and where the wind blows from. */
const POINTS = Object.freeze(["tacking", "closeHauled", "beam", "broad", "running"]);

/** The vessel's ways of spending a day. */
export const WAYS = Object.freeze(["sail", "oar", "anchor"]);

/**
 * How many eighths of the compass lie between two of its winds; null where either is none of them.
 * @param {string} a
 * @param {string} b
 * @returns {number | null}
 */
function eighthsBetween(a, b) {
  const [i, j] = [COMPASS.indexOf(a), COMPASS.indexOf(b)];
  if (i < 0 || j < 0) return null;
  const apart = Math.abs(i - j);
  return Math.min(apart, COMPASS.length - apart);
}

/**
 * A figure of a `voyages` record above zero, else null.
 * @param {string} table
 * @param {string} key
 * @returns {number | null}
 */
function share(table, key) {
  const row = /** @type {Record<string, unknown> | null | undefined} */ (optTable(VOYAGES_DOC, table));
  const n = Number(row?.[key]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * What a point of sail leaves of her speed: running takes nothing off, tacking
 * is close hauled by the part of it made good. Null where a figure is not imported.
 * @param {string} point
 * @returns {number | null}
 */
function pointShare(point) {
  if (point === "running") return 1;
  if (point === "beam" || point === "broad") return share("pointsOfSail", point);
  const hauled = share("tacking", "multiplier");
  if (point === "closeHauled") return hauled;
  const good = share("pointsOfSail", "madeGood");
  return hauled === null || good === null ? null : hauled * good;
}

/** @typedef {{point: string | null, share: number | null, barred: boolean, alone: boolean}} Sailed `alone` says the share stands in place of the wind's own. */

/**
 * The point of sail a heading comes to and what it leaves. A master mariner
 * with a full crew sails better by the imported points (RR p. 315), and is the only one who tacks where
 * the wind bars it, at a share of its own. No heading or no wind known names no point.
 * @param {{heading: string, from: string, wind: string, master?: boolean}} course
 * @returns {Sailed}
 */
function pointOfSail({ heading, from, wind, master = false }) {
  const apart = eighthsBetween(heading, from);
  if (apart === null) return { point: null, share: null, barred: false, alone: false };
  const noTack = Boolean(/** @type {Record<string, {noTack?: boolean} | undefined>} */ (WIND)[wind]?.noTack);
  if (apart === 0 && noTack) {
    if (!master) return { point: "tacking", share: 0, barred: true, alone: false };
    return { point: "tacking", share: share("pointsOfSail", "strongTack"), barred: false, alone: true };
  }
  const better = master ? share("pointsOfSail", "masterPoints") : 0;
  if (better === null && apart < POINTS.length - 1) return { point: POINTS[apart] ?? null, share: null, barred: false, alone: false };
  const point = POINTS[Math.min(POINTS.length - 1, apart + (better ?? 0))] ?? "running";
  return { point: POINTS[apart] ?? point, share: pointShare(point), barred: false, alone: false };
}

/** @typedef {{way: string, heading: string, from: string, hold: number | null}} Course */

/** @typedef {{key: string, factor: number | null, milesPerDay: number | null, note?: string}} PaceStep One line of what makes her miles, `milesPerDay` what she makes with it and every line above. */

/** @typedef {{milesPerHour: number | null, milesPerDay: number | null, hours: number | null, point: Sailed | null, steps: PaceStep[], missing: string[]}} SeaPace */

/** @typedef {{key: string, factor: number | null, note?: string}} Factor */

/** @typedef {{water: string, foggy: boolean, snowy: boolean}} SeaSky */

/**
 * The share the sky leaves her: fog off the open sea, and snow.
 * @param {SeaSky} sky
 * @returns {Factor[]}
 */
function skyShares({ water, foggy, snowy }) {
  const out = [];
  if (foggy && water !== "openSea") out.push({ key: "fog", factor: share("seaWeather", "fogSpeed") });
  if (snowy) out.push({ key: "snow", factor: share("seaWeather", "snowSpeed") });
  return out;
}

/**
 * The wind's own share of her speed under sail or oar; null where the row holds none.
 * @param {string} wind
 * @param {boolean} underSail
 * @returns {number | null}
 */
function windShare(wind, underSail) {
  /** @type {unknown} */
  const row = windSpec(wind);
  return row !== null && typeof row === "object" ? numOrNull(Reflect.get(row, underSail ? "sail" : "oar")) : null;
}

/**
 * The shares the wind and her point of sail put on her speed, in the order they are read.
 * @param {string} wind
 * @param {boolean} underSail
 * @param {Sailed | null} point
 * @returns {Factor[]}
 */
function windFactors(wind, underSail, point) {
  return [
    ...(point?.alone ? [] : [{ key: "wind", factor: windShare(wind, underSail), note: wind }]),
    ...(point?.point ? [{ key: "point", factor: point.share, note: point.point }] : []),
  ];
}

/**
 * Each factor as a line, `milesPerDay` what is left of `from` with it and those before.
 * @param {number} from
 * @param {Factor[]} factors
 * @returns {PaceStep[]}
 */
function runningSteps(from, factors) {
  let run = from;
  return factors.map((factor) => {
    run *= factor.factor ?? 1;
    return { ...factor, milesPerDay: run };
  });
}

/**
 * Her last line's miles with the speed she is held to put over them.
 * @param {PaceStep[]} steps
 * @param {number | null} hold  the miles of a sailing day she is held to
 * @returns {PaceStep[]}
 */
function heldSteps(steps, hold) {
  const free = steps.at(-1)?.milesPerDay ?? 0;
  return hold !== null && hold < free ? [...steps, { key: "hold", factor: null, milesPerDay: hold }] : steps;
}

/**
 * What the hands aboard and the state of the hull leave of the lines before, as the next one.
 * @param {PaceStep[]} steps
 * @param {number} milesPerDay
 * @returns {PaceStep}
 */
function crewStep(steps, milesPerDay) {
  const before = steps.at(-1)?.milesPerDay ?? 0;
  return { key: "crew", factor: before > 0 ? milesPerDay / before : null, milesPerDay };
}

/** @typedef {{speeds?: {voyageSail?: number, voyageOar?: number}}} Hull The figures of a vessel's sheet her pace opens on. */

/**
 * The miles of a sailing day her sheet gives her.
 * @param {Hull} sys
 * @param {boolean} underSail
 * @returns {number}
 */
const baseMiles = (sys, underSail) => (underSail ? sys.speeds?.voyageSail : sys.speeds?.voyageOar) ?? 0;

/** @typedef {{sys: Hull, roles: import("./vehicle-speed.mjs").CrewRow[], wind: string, course: Course, sky: SeaSky, master?: boolean, night?: boolean}} Leg */

/**
 * The miles an hour the hull, the crew and the wind's strength leave her, before her point of sail.
 * @param {Leg} leg
 * @param {string} wind  the wind to read her in
 * @returns {number | null}
 */
function mannedPace({ sys, roles, course, night = false }, wind) {
  const day = /** @type {{milesPerHour: number | null, nightMilesPerHour: number | null}} */ (voyageDay(sys, { wind, underSail: course.way === "sail", roundTheClock: night, roles }));
  return night ? day.nightMilesPerHour : day.milesPerHour;
}

/**
 * What she makes on one watch, by the hour and by the sailing day, with each line that got there.
 * @param {Leg} leg
 * @returns {SeaPace}
 */
export function seaPace(leg) {
  const { sys, wind, course, sky, master = false } = leg;
  const hours = /** @type {number | null} */ (voyageHours());
  if (course.way === "anchor") return { milesPerHour: 0, milesPerDay: 0, hours, point: null, steps: [], missing: [] };
  const underSail = course.way === "sail";
  const point = underSail ? pointOfSail({ heading: course.heading, from: course.from, wind, master }) : null;
  const manned = mannedPace(leg, point?.alone ? "moderate" : wind);
  const base = baseMiles(sys, underSail);

  const winds = windFactors(wind, underSail, point);
  const skies = skyShares(sky);
  const missing = [...winds, ...skies].filter(({ factor }) => factor === null).map(({ key }) => key);
  if (underSail && !point?.point) missing.push("course");
  const steps = [{ key: underSail ? "baseSail" : "baseOar", factor: null, milesPerDay: base }, ...runningSteps(base, winds)];
  if (manned === null || hours === null) return { milesPerHour: null, milesPerDay: null, hours, point, steps, missing };

  const crewed = manned * hours * (point?.share ?? 1);
  const made = heldSteps([...steps, crewStep(steps, crewed), ...runningSteps(crewed, skies)], course.hold === null ? null : course.hold * hours);
  const milesPerDay = made.at(-1)?.milesPerDay ?? crewed;
  return { milesPerHour: milesPerDay / hours, milesPerDay, hours, point, steps: made, missing };
}
