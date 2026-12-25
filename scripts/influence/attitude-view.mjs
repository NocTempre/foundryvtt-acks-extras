// @ts-check
/**
 * A stored relationship as a sheet shows it: its attitude on the scale every
 * window shares.
 */
import { scaleOf } from "../lib/scale.mjs";
import { attitudeLabels } from "./constants.mjs";

/** @typedef {{attitude?: number, cowed?: boolean, near?: number|null, nearWhy?: string}} StoredAttitude */

/**
 * A stored attitude on the scale, in the words its record reads in.
 * @param {StoredAttitude} system
 * @param {Partial<import("../lib/scale.mjs").ScaleSpec>} [how] what the scale is for in this place: a form's field, a press, a small one
 */
export function attitudeScale(system, how = {}) {
  return scaleOf({
    label: game.i18n.localize("ACKS-INFLUENCE.field.currentAttitude"),
    steps: attitudeLabels(system).map((/** @type {string} */ key, /** @type {number} */ value) => ({ value, label: game.i18n.localize(key) })),
    on: system.attitude ?? null,
    now: system.near ?? null,
    nowWhy: game.i18n.localize("ACKS-INFLUENCE.attitude.whileNear"),
    ...how,
  });
}
