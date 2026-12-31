// @ts-check
/**
 * A party member's actor and the speed it explores at.
 */
import { creatureLoad, speedsOf } from "./capacity.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";

/**
 * The world actor a member entry is made from, or null. A summon member's own
 * `actorId` is minted for it, since several of one creature's tokens share one
 * world copy, and `baseActorId` names that copy; every other member's `actorId`
 * is the actor.
 * @param {*} member
 */
export function getMemberActor(member) {
  return game.actors.get(member?.baseActorId ?? member?.actorId) ?? null;
}

const FINE = 1e6;

/**
 * A creature's speed under what it bears, its rider and packs included (lib's
 * `creatureLoad`); its own speed where its load or the load rule is unknown. A
 * character's speeds already answer to their load.
 * @returns {number | null}
 */
export const underLoad = (/** @type {*} */ actor, /** @type {*} */ speed) => {
  if (typeof speed !== "number") return null;
  const share = actor?.type === ACTOR_TYPE.character ? null : creatureLoad(actor).speedFactor;
  // Rounded first, so that a third of a speed never falls a foot short.
  return share === null ? speed : Math.floor(Math.round(speed * share * FINE) / FINE);
};

/**
 * Exploration speed in feet/turn (lib's `speedsOf`), a creature's under its load.
 * @param {*} actor
 */
export function explorationSpeedOf(actor) {
  return underLoad(actor, speedsOf(actor).exploration) ?? 0;
}
