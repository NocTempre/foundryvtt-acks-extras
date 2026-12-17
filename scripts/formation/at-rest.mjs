/**
 * The figures the formation's objects read at rest, as the party actor stores
 * them: the column's three frontage figures, the rest interval and the day's
 * ancillary hours, computed from the rules tables by the figure keeper
 * (`party-at-rest-figure.mjs`) and stored at `flags["acks-extras"].atRest` on
 * the party actor a formation record names. A reader (a column's spacing, a
 * fresh day's slots, a rest check) reads that actor and loads no table.
 *
 * A figure not stored reads null: a column unspaced, a rest never due, a day of
 * no slots. `atRestKnown` tells a party whose actor has not stored the figure
 * yet (the keeper has not computed it) from one that has stored a blank, and a
 * WRITER at rest (a trail's bound, a day stored with its slots, an environment
 * sweep) writes nothing derived from a figure that is not known. A formation
 * that names no party actor, or whose actor is gone, has nothing to wait for
 * and reads blank.
 *
 * Imports only lib leaves, so `constants.mjs` and every reader of it may import
 * this file without a cycle.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";

/** The key under `flags["acks-extras"]` of the figure a party actor stores. */
export const AT_REST_FLAG = "atRest";

/** The `formation` tables the stored figure reads, each a figure of its own name. */
export const FORMATION_AT_REST_KEYS = Object.freeze(["marchFrontageFeet", "wideFrontageFeet", "rankIntervalFeet", "restInterval"]);

/**
 * A formation record as these readers see it: it names its party actor.
 * @typedef {{actorId?: string | null}} AtRestFormation
 */

/**
 * The party actor a record names, or null where it names none or the actor is gone.
 * @param {AtRestFormation | null | undefined} formation
 * @returns {{flags?: Record<string, unknown>} | null}
 */
function partyActorOf(formation) {
  const id = formation?.actorId;
  const actors = /** @type {{get?: (id: string) => {flags?: Record<string, unknown>} | undefined} | undefined} */ (globalThis.game?.actors);
  return id ? (actors?.get?.(id) ?? null) : null;
}

/**
 * The figure the party actor stores, or null where it stores none.
 * @param {AtRestFormation | null | undefined} formation
 * @returns {Record<string, unknown> | null}
 */
export function atRestStored(formation) {
  const stored = /** @type {{[key: string]: unknown} | undefined} */ (partyActorOf(formation)?.flags?.[MODULE_ID])?.[AT_REST_FLAG];
  return isRecord(stored) ? stored : null;
}

/**
 * One stored figure of the party: a positive number, or null where the actor stores none.
 * @param {AtRestFormation | null | undefined} formation
 * @param {typeof FORMATION_AT_REST_KEYS[number]} key
 * @returns {number | null}
 */
export function atRestFormation(formation, key) {
  const value = atRestStored(formation)?.[key];
  return typeof value === "number" ? value : null;
}

/**
 * The ancillary hours of a day the party stores, or null.
 * @param {AtRestFormation | null | undefined} formation
 * @returns {number | null}
 */
export function atRestAncillaryHours(formation) {
  const value = atRestStored(formation)?.["ancillaryHours"];
  return typeof value === "number" ? value : null;
}

/**
 * Whether a null figure of the party means "not imported": its actor stores the figure, or it has no actor to store one.
 * @param {AtRestFormation | null | undefined} formation
 * @returns {boolean}
 */
export function atRestKnown(formation) {
  return !partyActorOf(formation) || atRestStored(formation) !== null;
}

/**
 * Whether an `updateActor` change writes the stored figure: the hook the open columns, sheets and rest prompts redraw on.
 * @param {object} changes the update's diff
 * @returns {boolean}
 */
export function atRestChanged(changes) {
  return Boolean(globalThis.foundry?.utils?.hasProperty(changes, `flags.${MODULE_ID}.${AT_REST_FLAG}`));
}
