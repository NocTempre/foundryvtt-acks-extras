// @ts-check
/* global fromUuidSync, game, Hooks */
/**
 * What an attack made or taken and a move of its own cost a creature's states
 * (RR pp. 283-284): the attack's target loses those `attacked` costs, hit or
 * miss, and the states the creature's own deed spends (`conditions.mjs`,
 * `spent`) are marked to end with its turn. The tracker's half
 * (`status-effects.mjs`) lifts them.
 */
import { fightOf } from "./actor-read.mjs";
import { lostTo, spentBy } from "./conditions.mjs";
import { FLAG_SPELL_EFFECT, FLAG_TURN_LIFE, MODULE_ID } from "./constants.mjs";
import { POST_ATTACK_HOOK } from "./patches/attack-throw.mjs";

/** @typedef {{lose: (actor: Actor.Implementation, cause: string) => Promise<unknown>, holding: (actor: Actor.Implementation, id: string) => string[]}} Tracker `lose` takes off what a cause costs, `holding` lists the effects that hold a state alone */

/** The relay handler for an attacker who does not own the target. */
const ATTACKED_HANDLER = "statesAttacked";

/** The mark of a state in its last turn: a `turnLife` record that has already seen the one turn it counts. */
const LAST_TURN = Object.freeze({ edge: "end", count: 1, seen: 1 });

/** @param {unknown} error */
const report = (error) => {
  console.error(`${MODULE_ID} | could not write what a deed cost a creature's states`, error);
};

/**
 * Take off a target what being attacked costs it, on the Judge's client where this one may not.
 * @param {Actor.Implementation} attacker
 * @param {Actor.Implementation | null | undefined} target
 * @param {Tracker} tracker
 * @returns {Promise<void>}
 */
async function loseToAttack(attacker, target, { lose }) {
  if (!target || lostTo(target.statuses, "attacked").length === 0) return;
  if (target.isOwner) await lose(target, "attacked");
  else await (await import("./sockets.mjs")).executeAsGM(ATTACKED_HANDLER, { uuid: target.uuid, attackerUuid: attacker.uuid });
}

/**
 * Could this player have attacked that creature: it has a token they can see on the scene they view.
 * A player whose scene this client has not heard yet is not refused for it.
 * @param {string | null} requestUserId
 * @param {Actor.Implementation} target
 * @returns {boolean}
 */
function inReach(requestUserId, target) {
  const viewed = requestUserId ? game.users.get(requestUserId)?.viewedScene : null;
  return !viewed || (game.scenes.get(viewed)?.tokens.some((token) => !token.hidden && token.actor?.uuid === target.uuid) ?? false);
}

/**
 * Mark the states a creature's own deed spends to end with its turn. A creature
 * in no fight, and an effect that already ends by a turn, are left as they are.
 * So is a cast's record: what ends that is its spell (`ends-on.mjs`).
 * @param {Actor.Implementation | null | undefined} actor
 * @param {TokenDocument.Implementation | null | undefined} token
 * @param {"attack" | "moved"} deed
 * @param {Tracker} tracker
 * @returns {Promise<void>}
 */
export async function spendStates(actor, token, deed, { holding }) {
  const ids = spentBy(actor?.statuses, deed);
  const fight = actor && ids.length > 0 ? fightOf(token) : null;
  if (!actor || !fight) return;
  const held = new Set(ids.flatMap((id) => holding(actor, id)));
  const life = { ...LAST_TURN, combatId: fight.combat.id, combatantId: fight.combatant.id };
  const updates = actor.effects.contents
    .filter((effect) => held.has(effect.id) && !effect.getFlag(MODULE_ID, FLAG_TURN_LIFE) && !effect.getFlag(MODULE_ID, FLAG_SPELL_EFFECT))
    .map((effect) => ({ _id: effect.id, [`flags.${MODULE_ID}.${FLAG_TURN_LIFE}`]: life }));
  if (updates.length > 0) await actor.updateEmbeddedDocuments("ActiveEffect", /** @type {never} */ (updates)).catch(report);
}

/**
 * Listen for attacks, on the attacker's own client, and answer the relay.
 * @param {Tracker} tracker
 * @returns {void}
 */
export function registerDeeds(tracker) {
  const onAttack = (/** @type {Actor.Implementation} */ actor, /** @type {{token?: TokenDocument.Implementation | null, targetActor?: Actor.Implementation | null}} */ ctx) => {
    void spendStates(actor, ctx.token, "attack", tracker);
    loseToAttack(actor, ctx.targetActor, tracker).catch(report);
  };
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ (POST_ATTACK_HOOK)), /** @type {(...args: never[]) => void} */ (onAttack));
  // At once: this runs at `ready`, when no earlier hook is still to come.
  import("./sockets.mjs").then(({ registerHandler, senderOwns }) => {
    registerHandler(ATTACKED_HANDLER, (/** @type {{uuid: string, attackerUuid: string, requestUserId?: string | null}} */ { uuid, attackerUuid, requestUserId = null }) => {
      const [target, attacker] = [uuid, attackerUuid].map((id) => /** @type {Actor.Implementation | null} */ (fromUuidSync(id)));
      return target && senderOwns(requestUserId, attacker) && inReach(requestUserId, target) ? tracker.lose(target, "attacked") : [];
    });
  }).catch(report);
}
