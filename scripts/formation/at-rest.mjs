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
/* global game, foundry */
import { MODULE_ID } from "../lib/constants.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";

/** The key under `flags["acks-extras"]` of the figure a party actor stores. */
export const AT_REST_FLAG = "atRest";

/** The `formation` tables the stored figure reads, each a figure of its own name. */
export const FORMATION_AT_REST_KEYS = Object.freeze(["marchFrontageFeet", "wideFrontageFeet", "rankIntervalFeet", "restInterval"]);

/** The party actors being dissolved after their own delete, by id: the deleted document keeps the figure it stored. */
/** @type {Map<string, unknown>} */
const departed = new Map();

/**
 * Run a formation's dissolve while the party actor just deleted still answers
 * for it: restoring the member tokens places them by the spacing that actor
 * stored, as it did before the delete.
 * @template T
 * @param {{id?: string | null}} actor the deleted party actor, as `deleteActor` hands it over
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export async function dissolvingDeleted(actor, run) {
  const id = actor.id ?? "";
  departed.set(id, actor);
  try {
    return await run();
  } finally {
    departed.delete(id);
  }
}

/**
 * The party actor a record names, or null where it names none or the actor is gone.
 * @param {unknown} formation the formation record, which names its party actor
 * @returns {Record<string, unknown> | null}
 */
function partyActorOf(formation) {
  const id = isRecord(formation) ? formation["actorId"] : null;
  const actors = /** @type {{get: (id: string) => unknown} | undefined} */ (/** @type {unknown} */ (typeof game === "undefined" ? undefined : game.actors));
  const actor = typeof id === "string" ? actors?.get(id) ?? departed.get(id) : null;
  return isRecord(actor) ? actor : null;
}

/**
 * The figure the party actor stores, or null where it stores none.
 * @param {unknown} formation the formation record, which names its party actor
 * @returns {Record<string, unknown> | null}
 */
export function atRestStored(formation) {
  const flags = partyActorOf(formation)?.["flags"];
  const mine = isRecord(flags) ? flags[MODULE_ID] : null;
  const stored = isRecord(mine) ? mine[AT_REST_FLAG] : null;
  return isRecord(stored) ? stored : null;
}

/**
 * One stored figure of the party: a positive number, or null where the actor stores none.
 * @param {unknown} formation the formation record, which names its party actor
 * @param {typeof FORMATION_AT_REST_KEYS[number]} key
 * @returns {number | null}
 */
export function atRestFormation(formation, key) {
  const value = atRestStored(formation)?.[key];
  return typeof value === "number" ? value : null;
}

/**
 * The ancillary hours of a day the party stores, or null.
 * @param {unknown} formation the formation record, which names its party actor
 * @returns {number | null}
 */
export function atRestAncillaryHours(formation) {
  const value = atRestStored(formation)?.["ancillaryHours"];
  return typeof value === "number" ? value : null;
}

/**
 * Whether a null figure of the party means "not imported": its actor stores the figure, or it has no actor to store one.
 * @param {unknown} formation the formation record, which names its party actor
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
  return foundry.utils.hasProperty(changes, `flags.${MODULE_ID}.${AT_REST_FLAG}`);
}
