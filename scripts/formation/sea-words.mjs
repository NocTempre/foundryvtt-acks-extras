// @ts-check
/* global game */
/** The voyage in words: the winds, the headings, and each line of what makes a vessel's miles. */
import { COMPASS } from "../vehicles/sea-pace.mjs";
import { WIND } from "../vehicles/vehicle-speed.mjs";
import { fractionLabel, makeLoc, tenths } from "../lib/util.mjs";

const LANG_PREFIX = "ACKS-FORMATION.sea";
const loc = makeLoc(LANG_PREFIX);

/** @typedef {{value: string, label: string}} Choice */
/** @typedef {import("../vehicles/sea-pace.mjs").PaceStep} PaceStep */

/**
 * A wind's strength by name.
 * @param {string} key
 * @returns {string}
 */
export const windName = (key) => game.i18n.localize(`ACKS-VEHICLES.wind.${key}`);

/**
 * A heading by name.
 * @param {string} key
 * @returns {string}
 */
const compassName = (key) => game.i18n.localize(`ACKS-FORMATION.where.compass.${key}`);

/**
 * Where the wind blows from, by name; one nobody has said is so named.
 * @param {string} key
 * @returns {string}
 */
export const windFromName = (key) => (key ? loc("from", { heading: compassName(key) }) : loc("unsaid"));

/**
 * A heading by name; one nobody has said is so named.
 * @param {string} key
 * @returns {string}
 */
export const headingName = (key) => (key ? compassName(key) : loc("unsaid"));

/** @returns {Choice[]} the headings, a blank one first */
export const headingOptions = () => [{ value: "", label: loc("unsaid") }, ...COMPASS.map((value) => ({ value, label: compassName(value) }))];

/**
 * The winds by where they blow from, under a blank first choice.
 * @param {string} blank
 * @returns {Choice[]}
 */
export const compassOptions = (blank) => [{ value: "", label: blank }, ...COMPASS.map((value) => ({ value, label: windFromName(value) }))];

/** @returns {Choice[]} the winds by strength */
export const strengthOptions = () => Object.keys(WIND).map((value) => ({ value, label: windName(value) }));

/**
 * What one line of her miles is called, with what stands for it today.
 * @param {PaceStep} step
 * @returns {{name: string, today: string}}
 */
export function stepWords({ key, factor, note = "" }) {
  const share = factor === null ? "" : `×${fractionLabel(factor)}`;
  if (key === "wind") return { name: loc("step.wind"), today: [windName(note), share].filter(Boolean).join(", ") };
  if (key === "point") return { name: loc("step.point"), today: [loc(`point.${note}`), share].filter(Boolean).join(", ") };
  return { name: loc(`step.${key}`), today: share };
}

/**
 * The lines of her miles on one line; a share that changes nothing is left out.
 * @param {import("../vehicles/sea-pace.mjs").SeaPace} pace
 * @returns {string}
 */
export function paceLine({ steps }) {
  return steps.filter(({ factor }) => factor !== 1).map((step) => {
    const { name, today } = stepWords(step);
    const said = today ? `${name}: ${today}` : name;
    return step.milesPerDay === null ? said : loc("stepMiles", { said, miles: tenths(step.milesPerDay) });
  }).join(" · ");
}
