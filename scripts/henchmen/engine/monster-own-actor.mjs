// @ts-check
/**
 * A creature hired off the map becomes an actor of its own. An unlinked token
 * answers for a synthetic actor, which no roster can list, so the hire is made
 * on a world actor copied from it, and the token is linked to that actor. Also
 * which creatures may be offered service.
 */
import { MODULE_ID } from "../constants.mjs";

import * as adapter from "../acks-adapter.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";

/** @typedef {Actor.Implementation} Creature */
/** @typedef {{targetUuid?: string | null}} AttitudeSystem */

/**
 * The world actor a hire is written on: the creature itself, or a new one in
 * place of an unlinked token's. The employer's stored attitude follows it.
 * @param {Creature} creature
 * @param {Creature} employer
 * @returns {Promise<Creature>}
 */
export async function ownActorOf(creature, employer) {
  if (!creature.isToken) return creature;
  const { token } = creature;
  const uuid = String(creature.uuid);
  /** @type {Record<string, unknown>} */
  const { _id: _dropped, ...data } = creature.toObject();
  const made = await Actor.implementation.create(/** @type {Actor.CreateData} */ (/** @type {unknown} */ (foundry.utils.mergeObject(data, { folder: null, prototypeToken: { actorLink: true } }))));
  if (!made) return creature;
  await token?.update({ actorId: made.id, actorLink: true });
  const attitudes = employer.items.filter((item) => String(item.type) === `${MODULE_ID}.attitude` && /** @type {AttitudeSystem} */ (/** @type {unknown} */ (item.system)).targetUuid === uuid);
  const moved = attitudes.map((item) => ({ _id: item.id, system: { targetUuid: made.uuid } }));
  if (moved.length > 0) await employer.updateEmbeddedDocuments("Item", /** @type {Item.UpdateData[]} */ (/** @type {unknown} */ (moved)));
  return /** @type {Creature} */ (/** @type {unknown} */ (made));
}

/**
 * Whether a creature may be made the peaceful offer: a monster in nobody's
 * service, with fewer Hit Dice than the character's level (RR 286).
 * @param {Creature} creature
 * @param {Creature} employer
 * @returns {boolean}
 */
export function mayOfferService(creature, employer) {
  const kinds = creature.type === ACTOR_TYPE.monster && employer.type === ACTOR_TYPE.character;
  return kinds && !adapter.isInService(creature) && adapter.getWageLevel(creature) < adapter.getLevel(employer);
}
