// @ts-check
/**
 * The one way item-run writes its records (ActiveEffects) on an actor. Two
 * paths end the same record when a reach goes, its exit moment and its
 * teardown, and each reads the actor before the other's delete has come back;
 * the server refuses a delete that names an effect already gone, and the
 * refusal stops whatever the caller does next. Two paths hold the same
 * standing part when a reach is raised, and each reads the actor before the
 * other's create has come back; the server refuses a second create of a fixed
 * id. Writes on one actor therefore run one at a time on this client, and each
 * reads the actor when its turn comes. Module-internal: not on the lib api.
 */

import { keyedLanes } from "./lanes.mjs";

/** Each actor's writes on this client, one at a time. */
const turns = keyedLanes();

/** @typedef {{has?: (id: string) => boolean, get?: (id: string) => unknown} & Iterable<{id?: string | null} | null | undefined>} EffectHolder */

/**
 * Whether an actor still holds an effect, for a collection or a plain list of effects.
 * @param {Actor | null | undefined} actor
 * @param {string} id
 * @returns {boolean}
 */
function holds(actor, id) {
  /** @type {EffectHolder | null | undefined} */
  const effects = actor?.effects;
  if (typeof effects?.has === "function") return effects.has(id);
  if (typeof effects?.get === "function" && effects.get(id)) return true;
  return [...(effects ?? [])].some((effect) => effect?.id === id);
}

/**
 * Run `run` on `actor` after every write this client already has in flight on
 * it. A read of the actor that decides a write belongs inside `run`, since the
 * actor is only current once the writes before it have come back. A write that
 * throws leaves the actor's queue running for the next.
 * @template T
 * @param {object} actor the document its turn is taken on, held by identity
 * @param {() => Promise<T>} run
 * @returns {Promise<T>} what `run` answered
 */
export function inTurn(actor, run) {
  return turns(actor, run);
}

/**
 * Wait for every write this client has queued on `doc`. A mouse press takes the focus from a typed field, so the field's
 * own write is already on its way when the press begins: a press that reads what was typed waits for it here.
 * @param {object} doc
 * @returns {Promise<void>}
 */
export const writesLanded = (doc) => turns(doc, () => undefined);

/**
 * Delete the effects `ids` name from `actor`, after every write this client
 * already has in flight on it, passing over an id it no longer holds.
 * @param {Actor} actor
 * @param {string[]} ids
 * @param {object} [options]  the delete's options, as `deleteEmbeddedDocuments` takes them
 * @returns {Promise<string[]>} the ids this call deleted
 */
export function deleteRecords(actor, ids, options) {
  return inTurn(actor, async () => {
    const present = ids.filter((id) => holds(actor, id));
    if (present.length) await actor.deleteEmbeddedDocuments("ActiveEffect", present, ...(options === undefined ? [] : [options]));
    return present;
  });
}
