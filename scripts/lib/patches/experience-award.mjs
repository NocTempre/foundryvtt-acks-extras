// @ts-check
/* global CONFIG */
/**
 * Core patch: the system's experience award to the nearest point (RR p. 10).
 *
 * `getExperience` adds the sheet's own percentage to what it is handed and
 * drops the fraction. The award is still core's, its write and its chat line:
 * it is handed the amount whose fraction, once core has dropped it, leaves the
 * figure the page's rounding gives.
 */
import { MODULE_ID } from "../constants.mjs";
import { roundHalfEven } from "../hp-logic.mjs";

/** The part of a point that core's dropped fraction takes back off. */
const HALF = 0.5;

/** @typedef {{system?: {details?: {xp?: {bonus?: unknown}}}}} ExperienceActor */
/** @typedef {(value: unknown) => unknown} Award core's `getExperience` */

/**
 * The amount to hand core so that its award is `value` with `bonus` percent, to
 * the nearest point. An amount or a percentage that is no figure, or a
 * percentage that leaves nothing, is handed on as it is.
 * @param {unknown} value
 * @param {unknown} bonus
 * @returns {unknown}
 */
export function amountForNearest(value, bonus) {
  const amount = Number(value);
  const factor = 1 + (Number(bonus) || 0) / 100;
  if (!Number.isFinite(amount) || factor <= 0) return value;
  return (roundHalfEven(amount * factor) + HALF) / factor;
}

/**
 * @this {ExperienceActor}
 * @param {Award} wrapped
 * @param {unknown} value
 * @returns {unknown}
 */
function onGetExperience(wrapped, value) {
  return wrapped(amountForNearest(value, this.system?.details?.xp?.bonus));
}

/**
 * Core's config, read for the Actor document class, which is absent before the system sets it.
 * @returns {{Actor?: {documentClass?: {prototype?: {getExperience?: Award}}}}}
 */
function actorConfig() {
  /** @type {unknown} */
  const config = CONFIG;
  return /** @type {{Actor?: {documentClass?: {prototype?: {getExperience?: Award}}}}} */ (config);
}

/** Install at `ready`, when the system's Actor class is final. */
export function installExperienceAwardPatch() {
  if (typeof actorConfig().Actor?.documentClass?.prototype?.getExperience !== "function" || !globalThis.libWrapper?.register) {
    console.warn(`${MODULE_ID} | no Actor#getExperience to wrap; experience awards keep the system's own rounding.`);
    return;
  }
  globalThis.libWrapper.register(MODULE_ID, "CONFIG.Actor.documentClass.prototype.getExperience", onGetExperience, "WRAPPER");
}
