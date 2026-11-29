/* global game */
/**
 * The sleep a camp puts on its members: a plain slumbering effect carrying the
 * party's id under `campSleep`, so the camp takes off only what it put on. A
 * body already slumbering (a spell's sleep) is never marked, and a release never
 * touches an effect without the mark. The effect is plain, not a held condition
 * (`lib/held-condition.mjs`): damage, the Token HUD and the system's own tracker
 * button delete it as they delete any other.
 *
 * A leaf of the deployment: `deployment.mjs` releases through it, so it imports
 * nothing of the camp's presses.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { statusEffectData } from "../lib/held-condition.mjs";
import { deployedTree } from "../lib/group-logic.mjs";
import { getMemberActor, isStackMember, memberStash } from "./formation-model.mjs";

/** Flag key under `flags["acks-extras"]` on a camp's sleep; its value is the party's id. */
export const CAMP_SLEEP_FLAG = "campSleep";

/** The status a camp puts its members under. */
export const CAMP_STATUS = "slumbering";

/** The camp's own sleep effects on `actor`: those marked for `formationId`, or for any party when none is given. */
export function campEffects(actor, formationId = null) {
  return [...(actor?.effects ?? [])].filter((e) => {
    const mark = e.getFlag?.(MODULE_ID, CAMP_SLEEP_FLAG);
    return formationId ? mark === formationId : !!mark;
  });
}

/**
 * Put one body to sleep for the camp: the status effect Foundry builds for the
 * status, plus the mark. A body already slumbering is left as it is.
 * @param {Actor} actor a world actor, or the actor of an unlinked token
 * @param {string} formationId
 * @returns {Promise<boolean>} whether an effect was written
 */
export async function sleepBody(actor, formationId) {
  if (!actor?.effects || actor.statuses?.has?.(CAMP_STATUS)) return false;
  const data = await statusEffectData(CAMP_STATUS);
  data.flags = { ...(data.flags ?? {}), [MODULE_ID]: { ...(data.flags?.[MODULE_ID] ?? {}), [CAMP_SLEEP_FLAG]: formationId } };
  await actor.createEmbeddedDocuments("ActiveEffect", [data]);
  return true;
}

/** Take the camp's sleep off one body: every effect carrying the mark, and nothing else. */
export async function wakeBody(actor, formationId = null) {
  const mine = campEffects(actor, formationId);
  if (!mine.length) return false;
  await actor.deleteEmbeddedDocuments("ActiveEffect", mine.map((e) => e.id));
  return true;
}

/**
 * The tokens this member stands as on `scene`: the one an individual went out
 * under, every body of a stack; none for a member inside the party token.
 */
export function campTokens(member, scene) {
  if (!scene) return [];
  if (member?.deployedStack) return deployedTree(getMemberActor(member), [scene]);
  const id = member?.deployedTokenId;
  const token = id ? game.scenes.get(member.deployedSceneId)?.tokens.get(id) : null;
  return token ? [token] : [];
}

/**
 * The actors a member's sleep is held on. A body standing on the map holds it
 * on its token's actor, which for an unlinked token is the token's own copy and
 * never the world actor everyone placed from it shares. A member inside the
 * party token holds it on the world actor when that actor is linked, and on
 * nothing otherwise: an unlinked member is only a stash, and a stack has no
 * body to hold it.
 * @param {object} member
 * @param {TokenDocument[]} tokens the member's bodies on the map (`campTokens`)
 * @returns {Actor[]}
 */
export function campActors(member, tokens) {
  if (tokens.length) return tokens.map((t) => t.actor).filter(Boolean);
  if (isStackMember(member)) return [];
  const actor = getMemberActor(member);
  if (!actor) return [];
  const stash = memberStash(member);
  const linked = stash ? !!stash.actorLink : !!actor.prototypeToken?.actorLink;
  return linked ? [actor] : [];
}
