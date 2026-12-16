/* global Hooks */
import { HOOKS, MODULE_ID } from "./constants.mjs";

/**
 * The rows `HOOKS.INFLUENCE_MODIFIERS` adds for one pairing of influencer and
 * target, behind the caller's own. The one place the hook fires: opening the
 * roller, a dialog following a new target and Reset defaults all call it, so
 * the rows a dialog shows are always those of the target it shows.
 *
 * The caller's rows are copied, never written through, so a second call for
 * another target starts from the same rows and none of the first target's. A
 * caller whose rows depend on who is rolling passes a function of
 * `{ actor, targetActor }` instead of an array, and it is asked again for
 * every pairing, so a row never outlives the actor it was worked out for. A
 * listener's own throw is logged and leaves the roller with the rows pushed
 * before it.
 * @param {object} pairing
 * @param {Actor|null} pairing.actor the influencer
 * @param {Actor|null} pairing.targetActor the target the page will use
 * @param {string|null} [pairing.mode] the external page's id, or null
 * @param {Array<{label?: string, value?: number}>|function({actor: Actor|null, targetActor: Actor|null}): Array<{label?: string, value?: number}>} [pairing.callerModifiers] rows the caller passed in, or a function that gives them for a pairing
 * @returns {Array<{label?: string, value?: number}>} caller rows, then listener rows
 */
export function collectModifiers({ actor, targetActor, mode = null, callerModifiers = [] }) {
  const own = typeof callerModifiers === "function" ? callerModifiers({ actor, targetActor }) : callerModifiers;
  const modifiers = [...(own ?? [])];
  try {
    Hooks.callAll(HOOKS.INFLUENCE_MODIFIERS, { actor, targetActor, mode, modifiers });
  } catch (error) {
    console.error(`${MODULE_ID} | ${HOOKS.INFLUENCE_MODIFIERS} listener failed`, error);
  }
  return modifiers;
}
