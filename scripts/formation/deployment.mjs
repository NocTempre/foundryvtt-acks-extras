/* global game, foundry */
import { KEEP_HIT_POINTS_OPTION, MODULE_ID } from "../lib/constants.mjs";
import { GROUP_FLAG, deployedTree, groupTree } from "../lib/group-logic.mjs";
import { combatSpeedAtPace } from "../lib/capacity.mjs";
import {
  blockOrigin,
  cellPosition,
  cellPositions,
  formationHeading,
  getMemberActor,
  getPartyToken,
  isDown,
  isStackMember,
  isSummonMember,
  memberStash,
  patchDeployments,
  patchFormation,
  readFormations,
  updateFormation,
} from "./formation-model.mjs";
import { columnPlacement, columnSpacing, deploySpot, spotFits } from "./column.mjs";
import { gatherSummons } from "./membership.mjs";
import { campActors, wakeBody } from "./camp-sleep.mjs";

/**
 * Putting members on the map and gathering them back in: the combat deploy,
 * the deliberate detach, and the movement leash on a detached member. A
 * member never leaves the formation while deployed — only which token
 * carries their vision and torch changes.
 *
 * Write ordering matters on both paths: deployed token ids are recorded
 * before anything else can fail, and a member's token snapshot is stashed
 * before the canvas token is destroyed.
 */

/**
 * The group lifecycle ops (deploy/recall of a stack's bodies), loaded on
 * demand: `lib/group.mjs` reaches a data model that subclasses a Foundry
 * class, and this file's leash predicates must stay importable with no
 * Foundry globals at all.
 */
function groupOps() {
  return import("../lib/group.mjs");
}

/* -------------------------------------------- */
/*  Who is on the canvas                        */
/* -------------------------------------------- */

/**
 * Is this member out of the party token — standing on the map rather than
 * riding inside it? An individual names its own token; a stack carries no
 * member token id and answers via its own marker instead. The one place
 * both are checked.
 */
export function isMemberDeployed(member) {
  return !!(member?.deployedTokenId || member?.deployedStack);
}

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
  !!tokenId && member?.deployedTokenId === tokenId && member.deployedSceneId === sceneId;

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
    return !!group?.uuid && !!flag && (flag === group.uuid || groupTree(group).some((g) => g.uuid === flag));
  }
  return holdsToken(member, token.id, token.parent?.id);
}

/**
 * Every token on `scene` this member is standing on: one for an individual,
 * one per body for a stack, none for a member inside the party token, already
 * gone, or standing on another scene. A stack's bodies are found by
 * `deployedTree`, the read `groups.recall` gathers them by. Enumeration
 * only: nothing here writes.
 *
 * @param {object} member the formation member record
 * @param {Scene} scene the scene the party is standing on
 * @returns {Promise<TokenDocument[]>} the member's tokens, in placement order
 */
export async function deployedTokens(member, scene) {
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
    return !!token && token.parent?.id !== scene.id;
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
 *   combat deploy — this is what arms the movement leash
 * @param {string} [combatId] the combat these go out for, recorded on each
 *   with their tokens (`deployedCombatId`)
 * @param {boolean} [withDown] place a down member too, as a Judge's override
 *   of the carry
 * @returns {Promise<TokenDocument[]>} the tokens created
 */
export async function deployMembers(formation, { members = formation.members, detached = false, combatId = null, withDown = false } = {}) {
  const partyToken = getPartyToken(formation);
  const scene = partyToken?.parent;
  if (!scene) return [];
  const wanted = new Set(members.filter(Boolean));
  // Read once and passed to every placement below.
  const heading = formationHeading(formation);
  // The stored corner: on a client drawing the party token, `x`/`y` are a
  // move's tween, which starts at the corner the token is leaving.
  const at = partyToken._source ?? partyToken;
  const origin = blockOrigin(formation, scene, { x: at.x, y: at.y }, { heading });
  // A column that walked a bend deploys onto its own cells, a spaced one onto its points.
  const column = columnPlacement(formation, partyToken);
  const fits = column ? spotFits(formation, partyToken) : null;
  const gs = Number(scene.grid?.size);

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
      if (detached) {
        member.detached = true;
        // The leash measures from where they stood when they stepped out.
        member.detach = { anchor: { x: token.x, y: token.y } };
      }
    }
    created.push(...tokens);
  }

  const groups = stacked.length ? await groupOps() : null;
  for (const { member, actor, cell } of stacked) {
    const spots = column?.[cell]?.length ? column[cell] : cellPositions(formation, scene, origin, cell, heading).map((p) => ({ point: null, cell: p }));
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
          // A stack's bodies are one cell each.
          place: (k) => deploySpot(spots[first + k] ?? spots.at(-1), { gs, fits }),
        });
        created.push(...bodies);
        body += n;
      }
    }
    // Marked only once bodies are really on the map. No token id to keep —
    // the bodies belong to the group — and no leash anchor for a crowd.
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
function settledAnchor(token, scene) {
  const gs = Number(scene?.grid?.size);
  if (!columnSpacing(scene) || !(gs > 0)) return { x: token.x, y: token.y };
  return { x: Math.round(token.x / gs) * gs, y: Math.round(token.y / gs) * gs };
}

/**
 * Bring members back inside the party token, keeping everything that
 * happened to them while they were out. A cell that went out as a stack
 * comes back through the group model, which folds every body's delta home
 * and reports losses under the actor's own name, one entry per body.
 *
 * @returns {Promise<{fallen: string[], anchor: {x, y}|null}>} the names of any
 *   who came back at 0 hp (to be carried or abandoned), and the position to
 *   re-anchor the party token and its movement tracking at.
 */
export async function recallMembers(formation, { members = formation.members } = {}) {
  const partyToken = getPartyToken(formation);
  const scene = partyToken?.parent ?? game.scenes.get(formation.sceneId);
  const wanted = new Set(members.filter(Boolean));

  const fallen = [];
  const toDelete = [];
  let anchor = null;

  for (const member of formation.members) {
    if (!wanted.has(member)) continue;
    // Collected while the bodies still stand, before the markers naming them
    // are cleared below: a stack's on the party's scene, all the anchor
    // reads; an individual's on whichever scene their token stands.
    const bodies = member.deployedStack ? await deployedTokens(member, scene) : [ownToken(member)].filter(Boolean);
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
    delete member.detach;
    // The party re-forms where its people actually stood, on its own scene.
    const here = bodies.find((t) => t.parent?.id === scene?.id);
    if (!anchor && here) anchor = settledAnchor(here, scene);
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

    const hp = token.actor?.system?.hp?.value;
    if (typeof hp === "number" && hp <= 0 && !isSummonMember(member)) fallen.push(token.actor?.name ?? token.name);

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
  return { fallen, anchor };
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
  } catch (err) {
    console.error(`${MODULE_ID} | a recalled summoner's creatures could not be gathered`, err);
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
 * `ACKS-FORMATION.app.detachReason`, or null where it is open. The same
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
 * touched then. Deployed without the detached flag: that flag arms the
 * movement leash, and a body on the floor follows nobody.
 *
 * @returns {Promise<boolean|null>} the member's new `left`, or null when no
 *   such member is in the formation.
 */
export async function toggleMemberLeft(formation, actorId) {
  const member = formation.members.find((m) => m?.actorId === actorId);
  if (!member) return null;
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

/** The members currently out on a deliberate detach (not a combat deploy). */
export function detachedMembers(formation) {
  return formation.members.filter((m) => m?.detached && m.deployedTokenId);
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
 * `replacementToken`): the record follows it, scene and id, and a detached
 * member's leash anchors where they arrived, since a step through a portal is
 * not a walk. Decided against the ledger at write time, as every write fired
 * from a hook is.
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
    if (member.detach) member.detach = { anchor: { x: to.x, y: to.y } };
  });
}

/* -------------------------------------------- */
/*  The leash                                   */
/* -------------------------------------------- */

/**
 * One round of movement in feet: the sheet's combat figure, else the system's
 * combat figure for the sheet's exploration pace.
 */
export function oneRoundFeet(actor) {
  const combat = Number(actor?.system?.movementacks?.combat);
  if (Number.isFinite(combat) && combat > 0) return combat;
  const exploration = Number(actor?.system?.movementacks?.exploration);
  return Number.isFinite(exploration) && exploration > 0 ? (combatSpeedAtPace(exploration) ?? 0) : 0;
}

/**
 * Does this sheet state a speed at all? A stated zero is immobility; nothing
 * stated is a gap in the data, and the two must not be read alike.
 */
function statesASpeed(actor) {
  const m = actor?.system?.movementacks;
  return Number.isFinite(Number(m?.combat)) || Number.isFinite(Number(m?.exploration));
}

/** Distance in scene units between two token positions. */
function feetBetween(scene, a, b) {
  return (Math.hypot(b.x - a.x, b.y - a.y) / scene.grid.size) * scene.grid.distance;
}

/**
 * Would moving this detached member's token to `target` break the leash? The
 * actor is passed in rather than looked up, keeping this a pure predicate
 * over geometry and one speed — no world state, so offline tests exercise
 * the real arithmetic. A member left in place has no leash; one that simply
 * cannot move has no licence to — those are different answers to a zero
 * speed.
 *
 * @param {object} member the formation member record (carries `detach.anchor`
 *   and `left`)
 * @param {TokenDocument} tokenDoc the token being moved (for its scene grid)
 * @param {{x: number, y: number}} target where it is being moved to
 * @param {Actor} actor the member's actor, for its per-round speed
 * @returns {{distance: number, allowance: number}|null} the breach, or null when
 *   the move is fine — and whenever there is nothing to enforce: no anchor, no
 *   scene, or a speed we cannot read. Never invent a limit.
 */
export function leashBreach(member, tokenDoc, target, actor) {
  const anchor = member?.detach?.anchor;
  const scene = tokenDoc?.parent;
  if (!anchor || !scene) return null;

  // Left in place: no leash at all — nothing is following anybody.
  if (member.left) return null;

  const allowance = oneRoundFeet(actor);
  // A stated zero speed freezes the member (no limit would let it slip the
  // tether); an unstated speed invents no limit at all.
  if (allowance <= 0) {
    if (!statesASpeed(actor)) return null;
    const distance = feetBetween(scene, anchor, target);
    return distance > 0 ? { distance, allowance: 0, immobile: true } : null;
  }

  const distance = feetBetween(scene, anchor, target);
  return distance > allowance ? { distance, allowance } : null;
}

/**
 * The party moved: every detached member may range a fresh round from
 * wherever they now stand. Goes through `patchFormation`, not
 * `updateFormation`: a member's `detach` is one of the deployment fields a
 * whole write keeps at the ledger's value, so only a patch moves the anchor.
 * The patch reads each member's token inside the lock and declines when no
 * anchor moved.
 */
export async function reanchorDetached(formationId) {
  await patchFormation(formationId, (record) => {
    let dirty = false;
    for (const member of detachedMembers(record)) {
      const token = ownToken(member);
      if (!token) continue;
      const anchor = member.detach?.anchor;
      if (anchor?.x === token.x && anchor?.y === token.y) continue;
      member.detach = { anchor: { x: token.x, y: token.y } };
      dirty = true;
    }
    return dirty ? undefined : false; // false declines the write
  });
}
