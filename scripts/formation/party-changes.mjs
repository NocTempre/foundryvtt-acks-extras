// @ts-check
/**
 * Members brought into a party and taken out of it, and a party ended: the writes that
 * put a member's token away or back on the map.
 */
import { FLAG_FORMATION_ID, MODULE_ID } from "./constants.mjs";
import { SUMMON_COPY_FLAG, summonOfData } from "../lib/summons-logic.mjs";
import { KEEP_HIT_POINTS_OPTION } from "../lib/constants.mjs";
import { atRestKnown } from "./at-rest.mjs";
import { actorFlagLights, writeActorLights } from "../lib/light.mjs";
import { placeBodies } from "../lib/body-placement.mjs";
import { clearShadows } from "./shadow.mjs";
import { saveSubgroupRoles, takeSubgroupRoles } from "./subgroups.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { storedPosition } from "../lib/token-centre.mjs";
import { isSceneLeaving } from "../lib/leaving.mjs";
import {
  addSummonMembers,
  blockOrigin,
  cellPosition,
  deleteFormationRecord,
  ensurePartyToken,
  getFormation,
  getFormations,
  getMemberActor,
  getPartyActor,
  getPartyScene,
  getPartyToken,
  heldByFight,
  heldFast,
  isMemberDeployed,
  isSummonMember,
  memberStash,
  missingRoleGear,
  partyAnchor,
  partyFloor,
  patchFormation,
  readAs,
  snapHeading,
  syncPartyActorSpeed,
  tokenSquares,
  updateFormation,
} from "./formation-model.mjs";

/** @typedef {import("./formation-model.mjs").MemberRecord} MemberRecord */

/**
 * Add an actor to a formation. If a canvas token for the actor is supplied
 * (or found on the current scene), it is stashed for later restoration and
 * removed from the canvas. The first member's token position seeds the party
 * token.
 *
 * While the party's combat is running the token is kept instead: it may be a
 * combatant's, and a combatant with no token cannot roll initiative. The
 * member is recorded as deployed in that combat, with the token and scene it
 * stands as, which is what the combat's end gathers.
 *
 * An actor another party holds is refused, unless `judge` is set: the Judge's
 * own press moves the actor out of that party (`removeMember`, nothing
 * restored) and warns which party it left. The flag is the caller's to pass,
 * for the Judge's own press only, because this runs on the Judge's client for
 * a player's request too.
 *
 * ORDERING INVARIANT (data-loss guard): the member record — including the
 * stashed token — is PERSISTED to the world setting BEFORE the canvas token
 * is deleted, and before a mover leaves its old party. Anything that fails or
 * interleaves after that point can at worst leave a duplicate, never lose the
 * character.
 * @param {*} formation
 * @param {*} actor
 */
export async function addMember(formation, actor, tokenDoc = null, { scene: searched = game.scenes.viewed ?? getPartyScene(formation), judge = false } = {}) {
  if (!actor) return formation;
  // A summoning cast's creature joins under an id of its own, and the copy it
  // was made from never joins: both checks below key on the actor's id, which
  // every wolf of one copy shares.
  if (actor.getFlag?.(MODULE_ID, SUMMON_COPY_FLAG)) {
    const token = tokenDoc ?? actor.token ?? null;
    const { summonedBy, summon } = token ? summonOfData(token.toObject?.() ?? token) : {};
    // A party in a fight is no place a summoning joins, whoever drops it: the
    // token stays in the fight and nothing is written.
    if (summon && formation.combat?.active) {
      notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.warn.summonInCombat", { name: actor.name, party: formation.name }));
      return formation;
    }
    // A summon marches only in its own summoner's party.
    const summonerIn = summon && formation.members.some((/** @type {*} */ m) => m?.actorId && !isSummonMember(m) && `Actor.${m.actorId}` === summonedBy);
    if (summonerIn) return addSummonMembers(formation.id, [token], formation);
    notifyGuidance("warn", game.i18n.format(summon ? "ACKS-FORMATION.warn.summonerAbsent" : "ACKS-FORMATION.warn.summonCopy", { name: actor.name }));
    return formation;
  }
  if (formation.members.some((/** @type {*} */ m) => m.actorId === actor.id)) {
    notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.warn.alreadyMember", { name: actor.name }));
    return formation;
  }
  // One party at a time. A player's request is refused when another party holds
  // the actor (`membership.bringInRefusal`). The Judge's own press (`judge`,
  // never read off `game.user`: the Judge's client also writes a player's
  // request) moves the actor and says which party it left, unless a fight, a
  // camp or a stack out on the map holds the member (`heldFast`).
  const holding = Object.values(getFormations()).find((f) => f.id !== formation.id && f.members.some((/** @type {*} */ m) => m?.actorId === actor.id));
  const leaving = holding?.members.find((/** @type {*} */ m) => m?.actorId === actor.id) ?? null;
  if (holding && (!judge || heldFast(holding, leaving))) {
    notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.membership.refused.inParty", { name: actor.name, party: holding.name }));
    return formation;
  }

  // Find the actor's token on its scene if not given one explicitly. Never a
  // summon's: another character's creature is no stand-in for this actor.
  tokenDoc ??= /** @type {*} */ (searched?.tokens?.find((t) => t.actorId === actor.id && !t.getFlag(MODULE_ID, FLAG_FORMATION_ID) && !summonOfData(t.toObject()).summonedBy) ?? null);
  // A member out on the map under a token of the old party stands as that
  // token wherever it is, so it is the one stashed and the map keeps no second.
  if (leaving?.deployedTokenId) tokenDoc ??= /** @type {*} */ (game.scenes.get(leaving.deployedSceneId)?.tokens.get(leaving.deployedTokenId) ?? null);

  // With no token in hand a mover brings the stash the old party held.
  /** @type {*} */
  const member = { actorId: actor.id, roles: [], tokenData: tokenDoc ? /** @type {*} */ (tokenDoc).toObject() : (leaving ? memberStash(leaving) : null) };
  const inFight = Boolean(tokenDoc) && Boolean(formation.combat?.active) && Boolean(formation.combat.combatId);
  if (inFight) {
    member.deployedTokenId = /** @type {*} */ (tokenDoc).id;
    member.deployedSceneId = /** @type {*} */ (tokenDoc).parent?.id;
    member.deployedCombatId = formation.combat.combatId;
  }

  // Stash before destroy: the member (and its token snapshot) hit storage now.
  // Placed in the record read inside the lock: a whole `members` list written
  // from this copy would drop whoever joined since it was read.
  const outcome = { joined: false };
  const stored = /** @type {MemberRecord | null} */ (await patchFormation(formation.id, (/** @type {MemberRecord} */ record) => {
    if (record.members.some((m) => m?.actorId === actor.id)) return false;
    // A group that named this actor kept the roles it held when it left; they
    // come back where its kit allows, and the entry is emptied.
    member.roles = /** @type {*} */ (takeSubgroupRoles(record, actor.id, (role) => missingRoleGear(actor, role).length === 0));
    // New members fill the first empty slot in the grid, else march at the rear.
    const blankIndex = record.members.findIndex((m) => m?.blank);
    if (blankIndex === -1) record.members.push(member);
    else record.members[blankIndex] = member;
    outcome.joined = true;
    return true;
  }));
  if (stored) {
    const copies = /** @type {(MemberRecord | undefined)[]} */ ([formation, readAs.get(formation)]);
    for (const held of copies.filter((copy) => copy !== undefined)) {
      held.members = foundry.utils.deepClone(stored.members);
      held.subgroups = foundry.utils.deepClone(stored.subgroups);
    }
  }
  if (!outcome.joined) return formation;
  for (const role of member.roles) Hooks.callAll(/** @type {*} */ ("acksExtras.roleChanged"), actor, { actorId: actor.id, role, held: true });

  // The mover leaves the old party only now that the new record holds them and
  // their stash, so a failed write can leave a duplicate, never a lost
  // character. Nothing is restored: the stash is the new record's. The old
  // party's lights, spells and roles for them go with the member.
  if (holding) {
    await removeMember(getFormation(holding.id) ?? holding, actor.id, { restore: false });
    notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.membership.moved", { name: actor.name, party: holding.name, into: formation.name }));
  }

  // The lights the actor carries on its own flag (struck alone, or handed back
  // by the party it just left) burn with this party from here. Stored first and
  // the flag emptied after, so a failed write leaves a duplicate and never
  // loses a light.
  const carried = actorFlagLights(actor);
  if (carried.length) {
    formation.lights.push(...carried.map((l) => ({ ...l, bearerId: actor.id })));
    await updateFormation(formation);
    await writeActorLights(actor, []);
  }

  if (tokenDoc) {
    const scene = /** @type {*} */ (tokenDoc).parent;
    // The first stashed token seeds the party token, wherever it stood.
    const needsPartyToken = !getPartyToken(formation);
    const { x, y } = storedPosition(tokenDoc);
    const floor = partyFloor(tokenDoc);
    if (!inFight) await scene.deleteEmbeddedDocuments("Token", [/** @type {*} */ (tokenDoc).id]);
    if (needsPartyToken) await ensurePartyToken(formation, scene, x, y, floor);
  }

  // No second write: the member is already stored, and `ensurePartyToken`
  // persists its own linkage. Re-saving the record here would only replay a
  // copy that is now older than what those steps wrote.
  await syncPartyActorSpeed(formation);
  Hooks.callAll(/** @type {*} */ ("acksExtras.memberJoined"), { formationId: formation.id, actorId: actor.id });
  return formation;
}

/**
 * Bring every deployed member of `members` back inside the party token before
 * their stashes are read.
 *
 * `tokenData` and `deployedTokenId` are two records of one fact — where this
 * member's body is — and only the recall knows they are mutually exclusive. It
 * refreshes the stash from the LIVE token before deleting it, so damage and
 * effects taken while detached survive into the restored token.
 *
 * Imported lazily: `deployment.mjs` imports this file, so a static import here
 * would close a cycle.
 * @param {*} formation
 * @param {*} members
 */
async function recallDeployed(formation, members) {
  // A member asleep in the party token is recalled too: the recall wakes it.
  const deployed = (members ?? []).filter((/** @type {*} */ m) => isMemberDeployed(m) || m?.camped);
  if (!deployed.length) return;
  try {
    // A camper wakes first, from the bodies the camp laid inside the party token.
    const { campActors, wakeBody } = await import("./camp-sleep.mjs");
    const { deployedTokens, recallMembers } = await import("./deployment.mjs");
    for (const member of deployed.filter((/** @type {*} */ m) => m.camped)) {
      for (const actor of campActors(member, deployedTokens(member, /** @type {*} */ (getPartyScene(formation))))) await wakeBody(actor);
      delete member.camped;
    }
    await recallMembers(formation, { members: deployed });
  } catch (error) {
    console.error(`${MODULE_ID} | failed to recall deployed members before restoring their tokens`, error);
  }
}

/**
 * Put stashed member tokens back on the map in one creation call. `grid`
 * restores the marching-order shape; otherwise each token takes the next
 * free square spiralling out from the party. Either way the block is
 * fitted to the scene. Consumes `tokenData` on the member records it is
 * given, clearing the stash as the cue that these characters are back on
 * the canvas.
 *
 * @param {*} formation
 * @param {object[]} members the member records to restore
 * @returns {Promise<number>} how many tokens were created
 */
async function restoreMemberTokens(formation, members, { grid = false } = {}) {
  // A stash whose actor is gone cannot be re-created (core's own
  // TokenDocument._preCreate resolves it to null), and Foundry creates the
  // batch in one call, so one dead member would abort every live one too.
  // A deployed member's stash is the stale pre-detach snapshot; callers
  // recall first (`recallDeployed`), and this filter guards the rest.
  const stashed = members.filter((/** @type {*} */ m) => m?.tokenData && !isMemberDeployed(m) && getMemberActor(m));
  if (!stashed.length) return 0;
  const scene = getPartyScene(formation) ?? game.scenes.viewed;
  if (!scene) return 0;

  /** @type {*} */
  const partyToken = getPartyToken(formation);
  const anchor = partyToken ? { x: partyToken.x, y: partyToken.y } : null;
  // Read once and passed down.
  const heading = snapHeading(partyToken?.rotation);
  const origin = anchor && grid ? blockOrigin(formation, scene, anchor, { heading }) : null;
  // A column that walked a bend restores onto its own cells, a spaced one onto
  // its points where the token fits. Imported here, not at the top: column.mjs
  // imports this file.
  /** @type {*} */
  const columns = anchor && grid && partyToken.parent?.id === scene.id ? await import("./column.mjs") : null;
  const column = columns?.columnPlacement(formation, /** @type {*} */ (partyToken)) ?? null;
  const fits = column ? columns.spotFits(formation, /** @type {*} */ (partyToken)) : null;

  /** @type {*} */
  const toCreate = [];
  for (const member of stashed) {
    const data = memberStash(member) ?? (await /** @type {*} */ (getMemberActor)(member).getTokenDocument()).toObject();
    delete data._id;
    toCreate.push(data);
  }
  // Off the grid of the marching order the members stand on the free squares beside the party token, all laid out at once.
  /** @type {*} */
  const spots = anchor && !grid ? placeBodies(scene, partyAnchor(partyToken), toCreate.map(tokenSquares)) : null;
  if (anchor) {
    stashed.forEach((member, i) => {
      const data = toCreate[i];
      const cell = formation.members.indexOf(member);
      const spot = column?.[cell]?.[0];
      const { x, y } = /** @type {*} */ (grid
        ? (spot ? columns.deploySpot(spot, { w: data.width, h: data.height, gs: Number(scene.grid?.size), fits }) : cellPosition(formation, scene, origin, cell, heading))
        : spots[i]);
      Object.assign(data, { x, y }, partyFloor(partyToken));
    });
  }

  await scene.createEmbeddedDocuments("Token", toCreate, { [KEEP_HIT_POINTS_OPTION]: true });
  for (const member of /** @type {*} */ (stashed)) member.tokenData = null;
  return toCreate.length;
}

/**
 * Hand the lights each of these members bears back to the member's own flag,
 * where `bearerLights` reads them once the member is in no party. A summon bears
 * none of its own: its actor is the copy every creature of its kind shares.
 * @param {*} formation
 * @param {*} members
 */
async function handBackLights(formation, members) {
  for (const member of members) {
    if (!member?.actorId || isSummonMember(member)) continue;
    const lights = (formation.lights ?? []).filter((/** @type {*} */ l) => l.bearerId === member.actorId);
    const actor = lights.length ? getMemberActor(member) : null;
    if (actor) await writeActorLights(actor, [...actorFlagLights(actor), ...lights]);
  }
}

/**
 * Take several members out of the formation at the cost of ONE write.
 *
 * The batched primitive: every departing member's token is restored in one
 * creation call and the record is saved once, so the sheet refresh and the
 * environment sync that ride on that save happen once too — not once per
 * character. `removeMember` is this called with a single id.
 *
 * @param {*} formation
 * @param {string[]} actorIds the actors to drop
 * @param {object} [opts]
 * @param {boolean} [opts.restore] put their stashed tokens back on the map. A
 *   member the party's running combat deployed is neither recalled nor restored:
 *   its token stays where it stands, since its combatant stands on it.
 */
export async function removeMembers(formation, actorIds, { restore = true } = {}) {
  const leaving = new Set((actorIds ?? []).filter(Boolean));
  if (!leaving.size) return formation;
  // A summoner takes its summons with it. The stash names the summoner, a
  // deployed summon's included: its pre-deploy stash is kept until recall.
  const summoners = new Set([...leaving].map((id) => `Actor.${id}`));
  for (const m of formation.members) {
    if (isSummonMember(m) && m.actorId && summoners.has(/** @type {*} */ (summonOfData(m.tokenData).summonedBy))) leaving.add(m.actorId);
  }
  const departing = formation.members.filter((/** @type {*} */ m) => m?.actorId && leaving.has(m.actorId));
  if (!departing.length) return formation;

  // The recall finds a member only while the record still lists it, so a
  // deployed member's token is brought in before the member is dropped.
  const returning = restore ? departing.filter((/** @type {*} */ m) => !heldByFight(formation, m)) : [];
  await recallDeployed(formation, returning);

  // A group that names a departing member keeps the roles it held, for a bring-in.
  for (const m of departing) saveSubgroupRoles(formation, m.actorId, m.roles);
  formation.members = formation.members.filter((/** @type {*} */ m) => !(m?.actorId && leaving.has(m.actorId)));
  // A leaver's lights go back to its own flag; spells cast by the departing members are dropped.
  await handBackLights(formation, departing);
  formation.lights = formation.lights.filter((/** @type {*} */ l) => !leaving.has(l.bearerId));
  formation.spells = (formation.spells ?? []).filter((/** @type {*} */ s) => !leaving.has(s.casterId));

  if (restore) await restoreMemberTokens(formation, returning);
  await syncPartyActorSpeed(formation);
  await updateFormation(formation);
  return formation;
}

/**
 * Removes one member from the formation, restoring its token unless `restore` is false; see `removeMembers`.
 * @param {*} formation
 * @param {string} actorId
 */
export async function removeMember(formation, actorId, { restore = true } = {}) {
  return removeMembers(formation, [actorId], { restore });
}

/** Whether the scene the party stood on is deleted, or its delete is on its way. A party never placed on one has none to lose. */
const partySceneGone = (/** @type {*} */ formation) => Boolean(formation.sceneId) && (!getPartyScene(formation) || isSceneLeaving(formation.sceneId));

/**
 * Dissolve a formation without touching its party actor: restore every
 * stashed member token, remove the party token, and delete the record. With the
 * party's scene deleted no token is put back, and the Judge is told.
 * Both the second half of `disband` and the cleanup for a formation whose
 * party actor is already gone. See docs/formation/DECISIONS.md, "Phantom
 * records are pruned before anything else".
 * @param {*} formation
 */
export async function dissolveFormation(formation) {
  // A lost party's true-position markers have no episode once the record goes.
  await clearShadows(formation.id).catch((error) => console.error(`${MODULE_ID} | failed to clear shadow tokens`, error));
  try {
    await recallDeployed(formation, formation.members);
    // Read after the recall, which waits on the server while a scene can go.
    const stranded = partySceneGone(formation) && formation.members.some((/** @type {*} */ m) => m?.tokenData);
    if (stranded) notifyGuidance("warn", game.i18n.format("ACKS-FORMATION.warn.disbandSceneGone", { name: formation.name }));
    const restored = stranded ? 0 : await restoreMemberTokens(formation, formation.members, { grid: true });
    // Clear every stash in one write, and only when there was a stash to clear.
    // The creation above is a single call, so there is no half-restored state to
    // guard against: either the tokens are on the canvas and the stashes go, or
    // nothing happened and a retry starts over from an untouched record.
    if (restored) {
      await patchFormation(formation.id, (/** @type {*} */ rec) => {
        for (const stored of rec.members ?? []) stored.tokenData = null;
      });
    }
  } catch (error) {
    console.error(`${MODULE_ID} | failed to restore member tokens`, error);
  }
  try {
    await handBackLights(formation, formation.members);
  } catch (error) {
    console.error(`${MODULE_ID} | failed to hand the members' lights back`, error);
  }
  // The scene can vanish while the restoration above awaits, and its delete can
  // throw regardless; the record goes either way, or it is left orphaned. A
  // scene whose delete this client has sent takes the token with it, and a
  // write to it now reaches the server after that delete and fails there.
  try {
    const scene = getPartyScene(formation);
    const live = scene && !isSceneLeaving(scene.id) ? game.scenes.get(scene.id) : null;
    if (live && formation.tokenId && live.tokens.get(formation.tokenId)) {
      await live.deleteEmbeddedDocuments("Token", [formation.tokenId]);
    }
  } catch (error) {
    console.error(`${MODULE_ID} | failed to delete the party token`, error);
  } finally {
    await deleteFormationRecord(formation.id);
  }
}

/**
 * Restore all member tokens, then remove the party token, actor, and record.
 * @param {*} formation
 */
export async function disband(formation) {
  await dissolveFormation(formation);
  // The record is already gone, so the deleteActor cleanup hook finds nothing
  // to do — no recursion.
  const actor = getPartyActor(formation);
  if (actor) await actor.delete();
}

/**
 * Drop every formation whose party actor no longer exists (restoring
 * anything stashed inside first). Runs once at ready on the primary GM,
 * the backstop for a record orphaned by a crash mid-flow, and again when the
 * column's stored frontage lands. Restoring member tokens places them by the
 * column's spacing, so it waits until that is known (`atRestKnown`)
 * and puts nobody back by an unspaced layout.
 */
export async function pruneFormations() {
  for (const formation of Object.values(getFormations())) {
    if (formation.actorId && game.actors.get(formation.actorId)) continue;
    if (!atRestKnown(formation)) return;
    console.info(`${MODULE_ID} | pruning formation "${formation.name}" — its party actor is gone`);
    try {
      await dissolveFormation(formation);
    } catch (error) {
      console.error(`${MODULE_ID} | failed to prune formation "${formation.name}"`, error);
    }
  }
}
