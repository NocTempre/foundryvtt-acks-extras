// @ts-check
/**
 * A wounded body kept to its bed (RR p. 301): the mark its timed condition
 * carries, and what it holds healing to. The figure is the import's, kept on the
 * condition when the rest starts; a rest that carries none holds nothing.
 */
import { MODULE_ID } from "./constants.mjs";
import { HP_MODE } from "./hp-logic.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** The flag under `flags["acks-extras"]` on the condition a bed rest is, holding the card it came from and the most hit points it can be healed to: `{message, healsTo}`. */
export const BED_REST_FLAG = "bedRest";

/** @typedef {{flags?: Record<string, Record<string, unknown> | undefined>}} Flagged */

/**
 * The bed rests an actor holds.
 * @template {Flagged} Effect
 * @param {{effects?: Iterable<Effect>} | null | undefined} actor
 * @returns {Effect[]}
 */
export const bedRests = (actor) => [...(actor?.effects ?? [])].filter((effect) => effect.flags?.[MODULE_ID]?.[BED_REST_FLAG] !== undefined);

/**
 * Whether a body is kept to its bed.
 * @param {unknown} actor
 * @returns {boolean}
 */
export const inBed = (actor) => bedRests(/** @type {{effects?: Iterable<Flagged>}} */ (actor)).length > 0;

/** What one bed rest holds healing to, or null where it carries no figure. */
const healsTo = (/** @type {Flagged} */ effect) => {
  const mark = effect.flags?.[MODULE_ID]?.[BED_REST_FLAG];
  return isRecord(mark) && typeof mark["healsTo"] === "number" ? mark["healsTo"] : null;
};

/**
 * A change to a body's hit points with its healing held to what bed rest allows; damage, a set and a body out of bed go through as asked.
 * @template {{mode?: string, amount: number, multiplier?: number}} Change
 * @param {{effects?: Iterable<Flagged>} | null | undefined} actor
 * @param {Change} change
 * @param {number | undefined} value the hit points it has
 * @returns {Change}
 */
export function heldToBed(actor, change, value) {
  if (change.mode !== HP_MODE.heal || value === undefined) return change;
  const limits = bedRests(actor).map(healsTo).filter((limit) => limit !== null);
  if (limits.length === 0) return change;
  return { ...change, amount: Math.min(change.amount * (change.multiplier ?? 1), Math.max(0, Math.min(...limits) - value)), multiplier: 1 };
}
