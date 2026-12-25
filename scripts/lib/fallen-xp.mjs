// @ts-check
/* global game */
/**
 * Experience dealt to a character already dead (RR ch. 6, Allocating XP). The
 * deal leaves a mark on the character; the Legacy window reads it to fill the
 * figure that goes to the player's reserve.
 */
import { MODULE_ID } from "./constants.mjs";
import { hirelingKind } from "./actor-read.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { SECONDS_PER_HOUR } from "./time-unit.mjs";

/** Actor flag: `{xp, at}`, what was dealt since the death and the world time it was first dealt. */
export const FLAG_FALLEN_XP = "fallenXp";

/** @typedef {{type?: string, statuses?: Set<string>, getFlag?: (scope: string, key: string) => unknown, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>, unsetFlag: (scope: string, key: string) => Promise<unknown>}} Mortal */

/**
 * Whether this is a player's own character, marked dead.
 * @param {Mortal | null | undefined} actor
 * @returns {boolean}
 */
export const isFallen = (actor) => actor?.type === "character" && actor.statuses?.has("dead") === true && !hirelingKind(actor);

/**
 * The mark as the Legacy window shows it, `hoursLeft` 0 once the wait has passed and null where no wait was imported; null where nothing is marked.
 * @param {Mortal} actor
 * @param {number} now world time
 * @param {number | null} [waitHours] how long the character may still be restored
 * @returns {{xp: number, at: number, hoursLeft: number | null} | null}
 */
export function fallenXp(actor, now, waitHours = null) {
  const mark = actor.getFlag?.(MODULE_ID, FLAG_FALLEN_XP);
  if (!isRecord(mark)) return null;
  const at = Number(mark["at"]) || 0;
  return { xp: Number(mark["xp"]) || 0, at, hoursLeft: waitHours === null ? null : Math.max(0, Math.ceil(waitHours + (at - now) / SECONDS_PER_HOUR)) };
}

/**
 * The line of the Legacy window under the figure, its key and data; null where nothing is marked.
 * @param {{xp: number, hoursLeft: number | null} | null} mark
 * @returns {[string, {xp: number, hours: number | null}] | null}
 */
export function fallenLine(mark) {
  if (!mark) return null;
  const { xp, hoursLeft: hours } = mark;
  if (hours === null) return ["fallenNoWait", { xp, hours }];
  return [hours > 0 ? "fallenHours" : "fallenDue", { xp, hours }];
}

/**
 * Mark what a deal gave a dead character, adding to an earlier mark; a deal to
 * a living one clears a mark left from before it was restored.
 * @param {Mortal} actor
 * @param {number} xp
 * @returns {Promise<void>}
 */
export async function markFallenXp(actor, xp) {
  const held = fallenXp(actor, 0);
  if (isFallen(actor)) await actor.setFlag(MODULE_ID, FLAG_FALLEN_XP, { xp: xp + (held?.xp ?? 0), at: held?.at ?? game.time.worldTime });
  else if (held) await actor.unsetFlag(MODULE_ID, FLAG_FALLEN_XP);
}
