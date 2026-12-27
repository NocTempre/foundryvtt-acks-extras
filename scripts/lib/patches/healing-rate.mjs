// @ts-check
/* global CONFIG */
/**
 * Core patch: an actor not yet stored has no healing die written.
 *
 * The system works out a character's healing die from its hit points while the
 * actor is prepared, and writes the die where it differs from the stored one. A
 * new actor is prepared before it has an id, so that write is refused with an
 * error. The wrapper holds the step back until the actor has an id, as the system
 * does for the most a character carries; the stored actor is prepared again and
 * its die written then. The only owner of the wrapped method.
 */
import { MODULE_ID } from "../constants.mjs";

/** @typedef {() => void} HealingDie */

/**
 * @this {{_id: string | null}}
 * @param {HealingDie} wrapped
 */
function onComputeBHR(wrapped) {
  if (this._id) wrapped();
}

/** Install at `ready`, when the system's Actor class is final. */
export function installHealingRatePatch() {
  const proto = /** @type {{computeBHR?: HealingDie} | undefined} */ (/** @type {unknown} */ (CONFIG.Actor.documentClass.prototype));
  if (typeof proto?.computeBHR !== "function" || !globalThis.libWrapper?.register) {
    console.warn(`${MODULE_ID} | no Actor#computeBHR to wrap; a new character's healing die is written as the system writes it.`);
    return;
  }
  globalThis.libWrapper.register(MODULE_ID, "CONFIG.Actor.documentClass.prototype.computeBHR", onComputeBHR, "MIXED");
}
