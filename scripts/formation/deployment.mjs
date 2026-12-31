/* global game, foundry */
import { KEEP_HIT_POINTS_OPTION, MODULE_ID } from "../lib/constants.mjs";
import { GROUP_FLAG, bodyCount, deployedTree, groupTree } from "../lib/group-logic.mjs";
import { bodyDown } from "../lib/hp-logic.mjs";
import {
  blockOrigin,
  cellPosition,
  cellPositions,
  formationHeading,
  getMemberActor,
  getPartyToken,
  isDown,
  isMemberDeployed,
  isStackMember,
  isSummonMember,
  memberStash,
  partyFloor,
  patchDeployments,
  patchFormation,
  readFormations,
  updateFormation,
} from "./formation-model.mjs";
import { columnPlacement, columnSpacing, deploySpot, spotFits } from "./column.mjs";
import { announce } from "./announce.mjs";
import { atBase, squaresBeside } from "./base-logic.mjs";
import { gatherSummons } from "./summon-members.mjs";
import { campActors, wakeBody } from "./camp-sleep.mjs";
import { setTokenDown, storedPosition } from "../lib/token-centre.mjs";

/**
 * Putting members on the map and gathering them back in: the combat deploy
 * and the deliberate detach. A member never leaves the formation while
 * deployed — only which token carries their vision and torch changes.
 *
 * Write ordering matters on both paths: deployed token ids are recorded
 * before anything else can fail, and a member's token snapshot is stashed
 * before the canvas token is destroyed.
 */

/**
 * The group lifecycle ops (deploy/recall of a stack's bodies), loaded on
 * demand: `lib/group.mjs` reaches a data model that subclasses a Foundry
 * class, and this file's predicates must stay importable with no
 * Foundry globals at all.
 */
function groupOps() {
  return import("../lib/group.mjs");
}

/* -------------------------------------------- */
/*  Who is on the canvas                        */
/* -------------------------------------------- */

export { isMemberDeployed };

/**
 * The token an individual member went out under, on whichever scene it now
 * stands (`deployedSceneId`), or null: gone, or the member is a stack.
 */
function ownToken(member) {
  const id = member?.deployedTokenId;
  return id ? (game.scenes.get(member.deployedSceneId)?.tokens.get(id) ?? null) : null;
}

/**
 * Does this member hold token `tokenId` on scene `sceneId`? Both, never the id
 * alone: core keeps a token's id when it moves it to another scene, and a
 * duplicated scene holds the same ids.
 */
const holdsToken = (member, tokenId, sceneId) =>
  Boolean(tokenId) && member?.deployedTokenId === tokenId && member.deployedSceneId === sceneId;

/**
 * Is `token` one of this member's bodies on the map? An individual's own token
 * on the scene it stands on (`holdsToken`); a stack's, any token carrying the
 * stack's group. Never by actor: an unlinked member shares its actor with
 * every other token placed from it.
 */
export function standsAs(formation, member, token) {
  if (!token || !isMemberDeployed(member)) return false;
  if (member.deployedStack) {
    const group = getMemberActor(member);
    const flag = token.getFlag?.(MODULE_ID, GROUP_FLAG);
    return Boolean(group?.uuid) && Boolean(flag) && (flag === group.uuid || groupTree(group).some((g) => g.uuid === flag));
  }
  return holdsToken(member, token.id, token.parent?.id);
}

/**
 * Every token on `scene` this member is standing on: one for an individual,
 * one per body for a stack, none for a member inside the party token, already
 * gone, or standing on another scene. A stack's bodies are found by
 * `deployedTree`, the read `groups.recall` gathers them by. Enumeration
 * only: nothing here writes. The one answer to "is this member out on this
 * scene": an empty list means no, whatever other tokens carry the actor.
 *
 * @param {object} member the formation member record
 * @param {Scene} scene the scene the party is standing on
 * @returns {TokenDocument[]} the member's tokens, in placement order
 */
export function deployedTokens(member, scene) {
  if (!scene || !isMemberDeployed(member)) return [];
  if (member.deployedStack) return deployedTree(getMemberActor(member), [scene]);
  if (member.deployedSceneId !== scene.id) return [];
  const token = scene.tokens.get(member.deployedTokenId);
  return token ? [token] : [];
}

/**
 * Is this member out on another scene than `scene`, with nothing of theirs on
 * it? An individual whose own token stands elsewhere; a stack whose every body
 * still on the map does. A member whose token is gone stands nowhere, and is
 * not elsewhere.
 */
export function standsElsewhere(formation, member, scene) {
  if (!scene || !isMemberDeployed(member)) return false;
  if (!member.deployedStack) {
    const token = ownToken(member);
    return Boolean(token) && token.parent?.id !== scene.id;
  }
  const actor = getMemberActor(member);
  if (deployedTree(actor, [scene]).length) return false;
  return deployedTree(actor, [...(game.scenes ?? [])].filter((s) => s.id !== scene.id)).length > 0;
}

/**
 * Does the record send this member out while nothing of theirs stands on any
 * scene? An individual whose token is gone, a stack with no body left. Such a
 * marker is a leftover: the member is inside the party token as far as the map
 * is concerned, and `recallMembers` clears it without touching the stash.
 */
export function hasStaleDeployment(formation, member) {
  if (!isMemberDeployed(member)) return false;
  if (!member.deployedStack) return !ownToken(member);
  return deployedTree(getMemberActor(member), game.scenes ?? []).length === 0;
}

/**
 * Create tokens for `members` around the party token, in marching-order
 * shape. Blanks leave gaps; the down are carried rather than deployed;
 * members already on the map are skipped. A stack goes out as the bodies
 * it holds, laid into the squares its cell occupies; those bodies belong
 * to the group actor, and the cell only records that it is out. A column
 * that walked a bend lays everyone on its own cells, and a spaced column on
 * the points the book spaces it by wherever the token fits there
 * (`columnPlacement`, `deploySpot`); otherwise the block is oriented to the
 * party token's heading and fitted (shifted, never squashed) onto the scene
 * before anyone is placed.
 *
 * @param {object} formation
 * @param {object[]} members  which members to send out (default: all of them)
 * @param {boolean} [detached] mark these as a deliberate detach rather than a
 *   combat deploy
 * @param {string} [combatId] the combat these go out for, recorded on each
 *   with their tokens (`deployedCombatId`)
 * @param {boolean} [withDown] place a down member too, as a Judge's override
 *   of the carry
 * @param {{sceneId: string, tokenId: string}} [from] whose token they come out of: the party's, or its base's, beside which they stand in rows
 * @returns {Promise<TokenDocument[]>} the tokens created
 */
export async function deployMembers(formation, { members = formation.members, detached = false, combatId = null, withDown = false, from = formation } = {}) {
  const partyToken = getPartyToken(from);
  const scene = partyToken?.parent;
  if (!scene) return [];
  const wanted = new Set(members.filter(Boolean));
  // Read once and passed to every placement below.
  const heading = formationHeading(formation);
  // The stored corner: on a client drawing the party token, `x`/`y` are a
  // move's tween, which starts at the corner the token is leaving.
  const at = partyToken._source ?? partyToken;
  const origin = blockOrigin(formation, scene, { x: at.x, y: at.y }, { heading });
  const besideSpots = squaresBeside(members, partyToken);
  // A column that walked a bend deploys onto its own cells, a spaced one onto its points.
  const column = besideSpots ? null : columnPlacement(formation, partyToken);
  const fits = column ? spotFits(formation, partyToken) : null;
  const gs = Number(scene.grid?.size);
  // Above the party token, so that one standing on its square is the one the pointer takes, also while the token is hidden for a fight.
  const stand = { ...partyFloor(partyToken), sort: at.sort + 1 };

  const toCreate = [];
  const stacked = [];
  for (let cell = 0; cell < formation.members.length; cell++) {
    const member = formation.members[cell];
    if (!member || member.blank || !member.actorId) continue;
    if (!wanted.has(member)) continue;
    if (isMemberDeployed(member)) continue; // already out
    const actor = getMemberActor(member);
    // A casualty is carried rather than deployed, unless the party left them.
    if (isDown(actor, member) && !member.left && !withDown) continue;
    if (isStackMember(member)) {
      // Held out of the individuals' batch: the group model does its own batched
      // creation, once per stack, after theirs.
      stacked.push({ member, actor, cell });
      continue;
    }
    let data = memberStash(member);
    if (!data && actor) data = (await actor.getTokenDocument()).toObject();
    if (!data) continue;
    // A fresh id kept through the create tells each token back to its member.
    data._id = foundry.utils.randomID();
    const spot = column?.[cell]?.[0];
    const { x, y } = spot ? deploySpot(spot, { w: data.width, h: data.height, gs, fits }) : cellPosition(formation, scene, origin, cell, heading);
    data.x = x;
    data.y = y;
    Object.assign(data, besideSpots?.(1)[0], stand);
    data.hidden = false;
    toCreate.push({ member, data });
  }
  if (!toCreate.length && !stacked.length) return [];

  const created = [];
  const placed = [];
  if (toCreate.length) {
    const tokens = await scene.createEmbeddedDocuments(
      "Token",
      toCreate.map((c) => c.data),
      { [KEEP_HIT_POINTS_OPTION]: true, keepId: true },
    );
    // Core promises no order for the documents a batch returns, and drops one
    // a hook refuses, so a token is matched by its id and never by position.
    const memberOf = new Map(toCreate.map((c) => [c.data._id, c.member]));
    for (const token of tokens) {
      const member = memberOf.get(token.id);
      if (!member) continue;
      placed.push(member);
      member.deployedTokenId = token.id;
      member.deployedSceneId = scene.id;
      if (detached) member.detached = true;
    }
    created.push(...tokens);
  }

  const groups = stacked.length ? await groupOps() : null;
  for (const { member, actor, cell } of stacked) {
    const squares = besideSpots?.(bodyCount(actor)) ?? cellPositions(formation, scene, origin, cell, heading);
    const spots = column?.[cell]?.length ? column[cell] : squares.map((p) => ({ point: null, cell: p }));
    const before = created.length;
    let body = 0;
    // The member's own stacks, then those of every group inside it.
    for (const owner of groupTree(actor)) {
      for (const stack of owner.system.stacks ?? []) {
        const n = stack.size?.current ?? 0;
        if (n <= 0) continue;
        const first = body;
        // One creation call per stack. The last square catches a stack that
        // grew after the squares were measured.
        const bodies = await groups.deploy(owner, scene, {
          stackKey: stack.key,
          count: n,
          // The party's own are at home nowhere it goes.
          settles: false,
          // A stack's bodies are one cell each.
          place: (k) => ({ ...deploySpot(spots[first + k] ?? spots.at(-1), { gs, fits }), ...stand }),
        });
        created.push(...bodies);
        body += n;
      }
    }
    // Marked only once bodies are really on the map. No token id to keep —
    // the bodies belong to the group.
    if (created.length > before) {
      member.deployedStack = true;
      if (detached) member.detached = true;
      placed.push(member);
    }
  }
  // Record the deployed tokens at once so a recall can always gather them,
  // even if whatever the caller does next fails.
  if (combatId) for (const member of placed) member.deployedCombatId = combatId;
  await patchDeployments(formation, placed);
  return created;
}

/**
 * The corner the party token re-forms on, from the first token standing on its
 * scene. A spaced column stands tokens between cells, and the party token's
 * footprint is a cell, so it takes the nearest cell corner; an unspaced column
 * stands them on cells and the token's own corner is the anchor.
 */
function settledAnchor(token, scene, formation) {
  const gs = Number(scene?.grid?.size);
  const corner = storedPosition(token);
  if (!columnSpacing(scene, formation) || !(gs > 0)) return corner;
  return { x: Math.round(corner.x / gs) * gs, y: Math.round(corner.y / gs) * gs };
}

/** The floor a body stands on, where it is another than the party token's: a body in the air over the same floor lifts no party. */
function otherFloor(/** @type {object} */ body, /** @type {object} */ partyToken) {
  const floor = partyFloor(body);
  return floor.level === partyFloor(partyToken).level ? null : floor;
}

/**
 * Bring members back inside the party token, keeping everything that
 * happened to them while they were out. A cell that went out as a stack
 * comes back through the group model, which folds every body's delta home
 * and reports losses under the actor's own name, one entry per body.
 *
 * @returns {Promise<{fallen: string[], anchor: {x, y}|null, floor: {level, elevation}|null}>} the names of any
 *   who came back down (`bodyDown`: to be carried or abandoned), the position to
 *   re-anchor the party token and its movement tracking at, and the floor its
 *   people ended on where that is another than the token's.
 */
export async function recallMembers(formation, { members = formation.members } = {}) {
  const partyToken = getPartyToken(formation);
  const scene = partyToken?.parent ?? game.scenes.get(formation.sceneId);
  const wanted = new Set(members.filter(Boolean));

  const fallen = [];
  const toDelete = [];
  let settled = null;

  for (const member of formation.members) {
    if (!wanted.has(member)) continue;
    // Collected while the bodies still stand, before the markers naming them
    // are cleared below: a stack's on the party's scene, all the anchor
    // reads; an individual's on whichever scene their token stands.
    const bodies = member.deployedStack ? deployedTokens(member, scene) : [ownToken(member)].filter(Boolean);
    const wasStack = member.deployedStack;
    // A camp's sleep comes off first, so the token stashed below and the folded
    // deltas of a stack's bodies carry none of it, and a body inside the party
    // token wakes where it lies.
    if (member.camped) {
      for (const actor of campActors(member, bodies)) await wakeBody(actor);
      delete member.camped;
    }
    delete member.deployedTokenId;
    delete member.deployedSceneId;
    delete member.deployedStack;
    delete member.deployedCombatId;
    delete member.detached;
    // The party re-forms where its people actually stood, on its own scene.
    const here = bodies.find((t) => t.parent?.id === scene?.id);
    settled ??= here ? { anchor: settledAnchor(here, scene, formation), floor: partyToken ? otherFloor(here, partyToken) : null } : null;
    if (wasStack) {
      const actor = getMemberActor(member);
      if (!actor) continue; // the stack's sheet is gone; the marker is cleared regardless
      const groups = await groupOps();
      // Every scene, as an individual's token is followed to its own: core
      // moves a body to another scene and the roster follows it there.
      const { casualties } = await groups.recall(actor);
      for (let i = 0; i < casualties; i++) fallen.push(actor.name);
      continue;
    }
    const [token] = bodies;
    if (!token) continue; // token already gone; keep the pre-deploy stash

    if (bodyDown(token) && !isSummonMember(member)) fallen.push(token.actor?.name ?? token.name);

    member.tokenData = token.toObject();
    toDelete.push(token);
  }

  // Stash before destroy: the snapshots must be in storage before the canvas
  // tokens are deleted, or a failure loses them. One deletion per scene the
  // tokens stand on.
  await patchDeployments(formation, formation.members.filter((m) => wanted.has(m)));
  await updateFormation(formation);
  const perScene = new Map();
  for (const token of toDelete) perScene.set(token.parent, [...(perScene.get(token.parent) ?? []), token.id]);
  for (const [where, ids] of perScene) await where.deleteEmbeddedDocuments("Token", ids);
  return { fallen, anchor: settled?.anchor ?? null, floor: settled?.floor ?? null };
}

/**
 * Set the party token down where its people were gathered, and show it. A token that did not arrive is shown where it stands, with
 * the clock's baseline, and the Judges are told.
 * @param {{name: string, clock: {lastPosition: {x: number, y: number}}}} formation
 * @param {{move: (to: object, how: object) => Promise<boolean>, update: (change: object) => Promise<unknown>}} partyToken
 * @param {{anchor?: {x: number, y: number}|null, floor?: object|null}} at what `recallMembers` answers
 */
export async function standUp(formation, partyToken, { anchor = null, floor = null }) {
  if (anchor) {
    try {
      await setTokenDown(partyToken, { ...anchor, ...floor });
    } catch (error) {
      console.error(`${MODULE_ID} | ${formation.name}'s token could not be moved to its people`, error);
    }
  }
  await partyToken.update({ hidden: false });
  const at = storedPosition(partyToken);
  if (!anchor || (at.x === anchor.x && at.y === anchor.y)) return;
  formation.clock.lastPosition = at;
  await updateFormation(formation);
  await announce(formation, game.i18n.localize("ACKS-FORMATION.chat.gatherShort"), { whisper: true });
}

/**
 * Bring the creatures the recalled members summoned while out into the party
 * with them: a cast made on the map left its creatures there as tokens, and
 * they join once their summoner is back inside. A failure is logged and never
 * undoes the recall.
 * @param {object} formation
 * @param {object[]} members the members just recalled
 */
export async function gatherRecalled(formation, members) {
  try {
    await gatherSummons(formation, members.filter((m) => !isSummonMember(m)).map((m) => m.actorId));
  } catch (error) {
    console.error(`${MODULE_ID} | a recalled summoner's creatures could not be gathered`, error);
  }
}

/**
 * Send one member out, or bring them back — the single entry point behind
 * the party sheet's detach button and a player's declaration. Refuses
 * mid-combat, and refuses to recall a member deployed by a combat rather
 * than by a detach.
 *
 * A down member is carried and not sent out, unless `override` (the Judge's own
 * press) sends them anyway.
 *
 * @returns {Promise<"detached"|"recalled"|null>} what happened, or null if the
 *   request was declined.
 */
export async function toggleDetachMember(formation, actorId, { override = false } = {}) {
  const member = formation.members.find((m) => m?.actorId === actorId);
  if (!member) return null;
  if (formation.combat?.active) return null;

  if (isMemberDeployed(member)) {
    if (!member.detached) return null; // deployed by a combat, not by a detach
    await recallMembers(formation, { members: [member] });
    await gatherRecalled(formation, [member]);
    return "recalled";
  }
  const created = await deployMembers(formation, { members: [member], detached: true, withDown: override });
  return created.length ? "detached" : null;
}

/**
 * Why a member's detach control is refused just now, as the key under
 * the Detach reasons, or null where it is open. The same
 * readings `toggleDetachMember` and the deploy act on, so the control and the
 * press agree. A fight refuses everyone; a down member is refused to a seat
 * that has no `override`.
 * @param {object} formation
 * @param {object} member
 * @param {Actor|null} actor
 * @param {{override?: boolean}} [o] the Judge's seat
 * @returns {"inFight"|"noToken"|"onMap"|"down"|null}
 */
export function detachRefusal(formation, member, actor, { override = false } = {}) {
  if (formation.combat?.active) return "inFight";
  if (!formation.tokenId) return "noToken";
  if (isMemberDeployed(member)) return member.detached ? null : "onMap";
  if (!override && isDown(actor, member)) return "down";
  return null;
}

/**
 * Leave a member where they stand, or go back for them: flips `left`, writes
 * the roster, and then drops their token where the party stood (or recalls
 * it). The roster records the decision mid-combat but the canvas is never
 * touched then. Deployed without the detached flag: that flag marks a
 * deliberate detach, and a body on the floor is not one.
 *
 * @returns {Promise<boolean|null>} the member's new `left`, or null when no
 *   such member is in the formation.
 */
export async function toggleMemberLeft(formation, actorId) {
  const member = formation.members.find((m) => m?.actorId === actorId);
  if (!member || atBase(member)) return null;
  const leaving = !member.left;
  member.left = leaving;
  await updateFormation(formation);

  if (!formation.combat?.active) {
    if (leaving && !isMemberDeployed(member)) {
      await deployMembers(formation, { members: [member] });
    } else if (!leaving && isMemberDeployed(member)) {
      await recallMembers(formation, { members: [member] });
      await gatherRecalled(formation, [member]);
    }
  }
  return leaving;
}

/** The formation and member owning a deployed token (`holdsToken`), or null. */
export function memberForDeployedToken(formations, tokenDoc) {
  const sceneId = tokenDoc?.parent?.id;
  for (const formation of formations) {
    const member = formation.members?.find((m) => holdsToken(m, tokenDoc?.id, sceneId));
    if (member) return { formation, member };
  }
  return null;
}

/**
 * The same answer as `memberForDeployedToken`, read straight out of storage
 * without copying it — what the `preUpdateToken` drag path asks on every
 * step. The result is read-only: it is the stored record itself.
 */
export function findDeployedMember(tokenDoc) {
  return memberForDeployedToken(Object.values(readFormations()), tokenDoc);
}

/**
 * A summon member's deployed token was deleted by hand (or by anything but a
 * recall, which clears the record first): the creature is gone, so its
 * membership ends with it, and a later recall has no stash to put it back from.
 * Decided against the ledger at write time, as every write fired from a hook is.
 *
 * @param {string} formationId
 * @param {TokenDocument} token the deleted token
 * @returns {Promise<boolean>} whether a member was removed
 */
export async function endSummonMembership(formationId, token) {
  let ended = false;
  await patchFormation(formationId, (record) => {
    const at = record.members?.findIndex((m) => isSummonMember(m) && holdsToken(m, token.id, token.parent?.id)) ?? -1;
    if (at < 0) return false;
    record.members.splice(at, 1);
    ended = true;
  });
  return ended;
}

/**
 * Core moved a member's own token to another scene (lib's
 * `replacementToken`): the record follows it, scene and id. Decided against
 * the ledger at write time, as every write fired from a hook is.
 *
 * @param {string} formationId
 * @param {TokenDocument} from the deleted token
 * @param {TokenDocument} to its replacement, resolved in the hook
 */
export function followMemberToken(formationId, from, to) {
  return patchFormation(formationId, (record) => {
    const member = record.members?.find((m) => holdsToken(m, from.id, from.parent?.id));
    if (!member) return false;
    member.deployedTokenId = to.id;
    member.deployedSceneId = to.parent.id;
  });
}
