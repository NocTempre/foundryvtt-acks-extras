// @ts-check
import { poolState } from "../classes/casting.mjs";
import { classForActor } from "../classes/registry.mjs";

/**
 * @typedef {{atLevel: number}} At
 * @typedef {{casting?: {key: string, slots?: At[], pool?: At[]}[], ladders?: {values?: At[]}[]}} ClassSystem
 */

/**
 * Which of the lists a character's class casts from give nothing yet and start at a later level, in the order of
 * `listNames`. None does where no list has started, so a character made a caster by hand keeps every list; a list
 * that never gives slots, points or a rung is not waiting.
 * @param {{system: {details?: {level?: number}}}} actor
 * @returns {boolean[]}
 */
export function listsWaiting(actor) {
  const { casting = [], ladders = [] } = /** @type {{system: ClassSystem} | null} */ (classForActor(actor))?.system ?? {};
  const listed = casting.filter((t) => t.key);
  const givenAt = (/** @type {number} */ level) => new Set(/** @type {{key: string}[]} */ (poolState(actor, level)).map((pool) => pool.key));
  const level = Math.max(1, Number(actor.system.details?.level) || 1);
  const now = givenAt(level);
  if (!now.size || now.size === listed.length) return listed.map(() => false);
  const rows = [...listed.flatMap((t) => [...(t.slots ?? []), ...(t.pool ?? [])]), ...ladders.flatMap((l) => l.values ?? [])];
  const later = new Set([...new Set(rows.map((row) => row.atLevel))].filter((at) => at > level).flatMap((at) => [...givenAt(at)]));
  return listed.map((t) => !now.has(t.key) && later.has(t.key));
}
