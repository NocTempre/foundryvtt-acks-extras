/* global game, foundry */
/**
 * The `party-roster` service (contract: docs/lib/API.md): the parties this
 * world holds and who is in each, for a tool that works on a whole party at
 * once. Each member is handed over with the document an update reaches them
 * through. A linked member's is the world actor; a deployed unlinked
 * member's is their live token's actor; an unlinked member riding in the
 * party token has none, because their state lives in the stashed token, so
 * that member's hit points are written here, into the stash. A member made
 * from a summoning cast is read for its summoner and cast record
 * (`summonOfData`), and one of them is let go by `release`.
 *
 * Contract v4 adds `summonerParty` and `admitSummons` (`membership.mjs`): the
 * party a caster marches inside, and the write that makes a cast's creatures
 * members of it with no token on any scene. A reader takes both as optional.
 *
 * Contract v5 adds `amendSummons`: the write that rewrites the stashed token
 * of summon members still riding in the party token, as a cast's control ending
 * must. A reader takes it as optional.
 *
 * Contract v6 adds `ejectSummons`: the write that takes a cast's creatures out
 * of the party when their control ends hostile. A reader takes it as optional;
 * with none, such a creature is amended and stays a member.
 *
 * Contract v7 adds `changeStashedHp`: a stashed member's hit points written
 * from any seat, through the Judge's client for one that is not a Judge's. A
 * reader takes it as optional.
 *
 * Contract v8 adds `down` to each member: at or below zero hit points or marked
 * defeated (`isDown`), whatever kind of body the member is. A reader takes it as
 * optional.
 */
import * as services from "../lib/services.mjs";
import { executeAsGM, registerHandler } from "../lib/sockets.mjs";
import { hpChangeOf, planHpChange } from "../lib/hp-logic.mjs";
import { summonOfData } from "../lib/summons-logic.mjs";
import { ATTACH_ROLES, attachmentOf, rootCarrierOf } from "../lib/attachment.mjs";
import { capacityStone, explorationSpeedBearing } from "../lib/capacity.mjs";
import { STONE } from "../lib/item-model.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { ROLES } from "./constants.mjs";
import { monsterExplorationSpeed } from "./monster-traits.mjs";
import { findDeployedMember } from "./deployment.mjs";
import { admitSummons, summonerParty } from "./membership.mjs";
import {
  carriedLoad,
  carrierSpeedFor,
  encumbranceOf,
  explorationSpeedOf,
  formationForToken,
  getFormation,
  getMemberActor,
  ejectSummonMembers,
  isDown,
  isSummonMember,
  memberHp,
  memberOwnToken,
  patchFormation,
  readFormations,
  realMembers,
  syncPartyActorSpeed,
} from "./formation-model.mjs";

/** One member, as the contract hands it over. */
function rosterMember(member) {
  const actor = getMemberActor(member);
  if (!actor) return null;
  const own = memberOwnToken(member);
  // A live token is a document; a stash is plain data with no `actor`.
  const live = own?.actor ?? null;
  // A live token holds its delta as a document, a stash as plain data.
  const { summonedBy, summon } = summonOfData(own?.toObject?.() ?? own);
  return {
    actorId: member.actorId,
    actor,
    name: own?.name || actor.name,
    document: own ? live : actor,
    stashed: !member.deployedTokenId && !member.deployedStack,
    unlinked: !!own,
    hp: memberHp(member, actor),
    down: isDown(actor, member),
    summonedBy,
    summon,
  };
}

/**
 * Write a stashed unlinked member's hit points into their stashed token, on a
 * Judge's client. `next(hp)` is handed the value found inside the save lock and
 * returns the new value, or null to write nothing. A summon member left at zero
 * or below ends there, as a dismissal ends it (`release`): it is no person to
 * be carried.
 * @returns {Promise<{ok: true, before: number, after: number, max: number|null}|{ok: false, why: string}>}
 *   `why` is `moved` for a member no longer stashed and unlinked in this party,
 *   `noHp` for one with no value to change, `failed` when `next` declined
 */
async function writeStashedHp(partyId, actorId, next) {
  let done = null;
  let why = "moved";
  let summon = false;
  await patchFormation(partyId, (record) => {
    const member = record.members?.find((m) => m?.actorId === actorId);
    // Deployed or linked, the member is written through a document instead.
    if (!member || member.deployedTokenId || member.deployedStack) return false;
    const stashed = member.tokenData;
    if (!stashed || stashed.actorLink) return false;
    const hp = memberHp(member);
    if (!hp) {
      why = "noHp";
      return false;
    }
    const after = next(hp);
    if (typeof after !== "number" || !Number.isFinite(after)) {
      why = "failed";
      return false;
    }
    // A token that matches its actor stashes its delta as null, which
    // `setProperty` will not build through.
    stashed.delta ??= {};
    foundry.utils.setProperty(stashed, "delta.system.hp.value", after);
    done = { ok: true, before: hp.value, after, max: hp.max };
    summon = isSummonMember(member);
  });
  if (done && summon && done.after <= 0) await release(partyId, [actorId]);
  return done ?? { ok: false, why };
}

/**
 * `writeStashedHp` for a function `next`, for a Judge's own code. Null for a
 * seat that is not a Judge, and when nothing was written.
 * @returns {Promise<{before: number, after: number, max: number|null}|null>}
 */
async function adjustStashedHp(partyId, actorId, next) {
  if (!game.user?.isGM) return null;
  const out = await writeStashedHp(partyId, actorId, next);
  return out.ok ? { before: out.before, after: out.after, max: out.max } : null;
}

/** The socket handler a seat's stashed-member hit-point change runs on. */
const HP_HANDLER = "partyStashedHp";

/**
 * A seat's change to a stashed member's hit points, on the Judge's client: the
 * sender Foundry attests (`requestUserId`, none for a Judge) must hold OWNER of
 * the member's actor, and the change is rebuilt from `hpChangeOf`'s four
 * checked fields, so the new value is always computed here.
 * @returns {Promise<{ok: true, before: number, after: number, max: number|null}|{ok: false, why: string}>}
 *   `why` is `notOwner` besides `writeStashedHp`'s
 */
async function handleStashedHp({ partyId, actorId, change, requestUserId } = {}) {
  const user = requestUserId ? game.users.get(requestUserId) : game.user;
  const plan = hpChangeOf(change);
  if (!user || !plan) return { ok: false, why: "failed" };
  const member = realMembers(getFormation(partyId)).find((m) => m.actorId === actorId);
  if (!member) return { ok: false, why: "moved" };
  if (!getMemberActor(member)?.testUserPermission?.(user, "OWNER")) return { ok: false, why: "notOwner" };
  return writeStashedHp(partyId, actorId, (hp) => planHpChange(hp, plan)?.after ?? null);
}

/**
 * Change a stashed unlinked member's hit points from any seat: a Judge's own
 * client writes it, any other sends `{partyId, actorId, change}` to the Judge's
 * client (`handleStashedHp`). `change` is `{mode, amount, multiplier,
 * floorAtZero}`.
 * @returns {Promise<{ok: true, before: number, after: number, max: number|null}|{ok: false, why: string}>}
 *   `why` is `noJudge` when no Judge is connected to relay it to, else
 *   `handleStashedHp`'s
 */
async function changeStashedHp(partyId, actorId, change) {
  const plan = hpChangeOf(change);
  if (!plan) return { ok: false, why: "failed" };
  if (game.user?.isGM) return handleStashedHp({ partyId, actorId, change: plan });
  if (!game.users?.activeGM) return { ok: false, why: "noJudge" };
  return (await executeAsGM(HP_HANDLER, { partyId, actorId, change: plan })) ?? { ok: false, why: "failed" };
}

/**
 * Rewrite the stashed tokens of summon members riding in a party. `edit` is
 * handed a deep copy of each stash and returns the token data to keep in its
 * place, or anything that is not an object to leave that stash as it is. Only
 * a summon member stashed and unlinked is written: a person, a deployed
 * member and a linked one are skipped, since a deployed creature is written
 * through its token. Every write lands in one patch and membership is never
 * changed. GM only.
 * @param {string} partyId
 * @param {string[]} actorIds  row `actorId`s
 * @param {(tokenData: object) => object|null} edit
 * @returns {Promise<{amended: string[]}>}  the row ids whose stash was rewritten
 */
async function amendSummons(partyId, actorIds, edit) {
  const amended = [];
  if (!game.user?.isGM || typeof edit !== "function") return { amended };
  const wanted = new Set((actorIds ?? []).filter(Boolean));
  if (!wanted.size) return { amended };
  await patchFormation(partyId, (record) => {
    for (const member of record.members ?? []) {
      if (!member?.actorId || !wanted.has(member.actorId) || !isSummonMember(member)) continue;
      if (member.deployedTokenId || member.deployedStack) continue;
      const stashed = member.tokenData;
      if (!stashed || stashed.actorLink) continue;
      const next = edit(foundry.utils.deepClone(stashed));
      if (!next || typeof next !== "object") continue;
      member.tokenData = next;
      amended.push(member.actorId);
    }
    if (!amended.length) return false;
  });
  return { amended };
}

/**
 * Take summon members out of a party because their control ended hostile: the
 * stashed ones are amended through `edit` and stood on the party's scene as
 * tokens (kept in the party, amended, where there is no scene to stand them on),
 * a deployed one's row goes and its token stays. Only a summon member carrying a
 * cast record is ever taken, whatever ids are named. GM only. See
 * `ejectSummonMembers`.
 * @param {string} partyId
 * @param {string[]} actorIds  row `actorId`s
 * @param {(tokenData: object) => object|null} [edit]  handed a deep copy of each stash
 * @returns {Promise<{left: {actorId: string, name: string, tokenUuid: string|null, deployed: boolean}[], kept: {actorId: string, name: string}[], amended: string[]}>}
 */
function ejectSummons(partyId, actorIds, edit) {
  return ejectSummonMembers(partyId, actorIds, edit);
}

/**
 * The member a live scene token is, as the party and the row id it is listed
 * under, or null for a token no member holds.
 */
function memberOfToken(tokenDoc) {
  const found = tokenDoc ? findDeployedMember(tokenDoc) : null;
  return found?.member?.actorId ? { partyId: found.formation.id, actorId: found.member.actorId } : null;
}

/**
 * End the named members' membership, stashed or deployed. The records go in
 * one patch first, taking the deployed tokens' ids with them, and those
 * tokens are deleted after it: a recall then has no record to restore a
 * deleted creature from, and the token's deletion finds no record left
 * behind. GM only.
 * @param {string} partyId
 * @param {string[]} ids  row `actorId`s
 * @returns {Promise<{released: number}>}
 */
async function release(partyId, ids) {
  if (!game.user?.isGM) return { released: 0 };
  const leaving = new Set((ids ?? []).filter(Boolean));
  const tokens = [];
  let released = 0;
  const record = leaving.size
    ? await patchFormation(partyId, (stored) => {
        const gone = (stored.members ?? []).filter((m) => m?.actorId && leaving.has(m.actorId));
        if (!gone.length) return false;
        for (const m of gone) {
          if (m.deployedTokenId && m.deployedSceneId) tokens.push({ sceneId: m.deployedSceneId, id: m.deployedTokenId });
        }
        stored.members = stored.members.filter((m) => !gone.includes(m));
        released = gone.length;
      })
    : null;
  if (!released) return { released: 0 };
  const perScene = new Map();
  for (const { sceneId, id } of tokens) perScene.set(sceneId, [...(perScene.get(sceneId) ?? []), id]);
  for (const [sceneId, tokenIds] of perScene) {
    const scene = game.scenes?.get?.(sceneId);
    const present = tokenIds.filter((id) => scene?.tokens?.get?.(id));
    if (present.length) await scene.deleteEmbeddedDocuments("Token", present);
  }
  await syncPartyActorSpeed(record);
  return { released };
}

/**
 * End a summon member whose deployed token's creature stands at zero hit
 * points or below: the record goes first and then the token, as a dismissal
 * removes it. Only a summon member ends; a person's token at zero is a
 * casualty, not an end. GM only.
 * @param {Actor} actor the token's actor, as core hands it to `updateActor`
 * @returns {Promise<boolean>} whether a member ended
 */
export async function endFallenSummon(actor) {
  const hp = actor?.system?.hp?.value;
  const token = actor?.isToken ? actor.token : null;
  if (!token || typeof hp !== "number" || hp > 0) return false;
  const found = findDeployedMember(token);
  if (!isSummonMember(found?.member) || !found.member.actorId) return false;
  return (await release(found.formation.id, [found.member.actorId])).released > 0;
}

/**
 * A character's pace in feet per turn bearing `adding6` more than they do,
 * through the system's own movement calculation (`explorationSpeedBearing`),
 * with `share` stone added for a casualty they carry. The stone is rounded the
 * way core rounds `encumbrance.value`, so the figure is the one the sheet will
 * show after the weight lands. Null with no maximum to bear against.
 */
function bearingWith(actor, adding6, share = 0) {
  const max = capacityStone(actor);
  if (max == null) return null;
  const exact = Number(actor.system?.encumbrance?.value6);
  const base6 = Number.isFinite(exact) ? exact : encumbranceOf(actor) * STONE;
  const stone = Math.round((base6 + adding6) / STONE) + (Number(share) || 0);
  return explorationSpeedBearing({ stone, max, mod: actor.system?.movement?.mod });
}

/**
 * What `memberPace` answers, with `adding6` more weight on the member: the
 * pacing carrier priced with it (a wagon's tier takes the load in stone), a
 * Carrier's own bearing with the casualties' share, a character on automatic
 * movement by their bearing, and everything else (a monster's speed table, a
 * fixed speed, a mount) at the figure it already has.
 */
function paceAdding(formation, member, actor, adding6) {
  const carrier = ATTACH_ROLES[attachmentOf(actor)?.role]?.setsPace ? rootCarrierOf(actor) : null;
  if (carrier) return carrierSpeedFor(carrier, formation, { adding: adding6 / STONE });
  if (member.roles?.includes(ROLES.CARRIER)) {
    const load = carriedLoad(formation);
    if (load.down.length) return bearingWith(actor, adding6, load.sharePerCarrier);
  }
  if (actor.type === ACTOR_TYPE.character && actor.system?.config?.movementAuto && typeof monsterExplorationSpeed(actor) !== "number") {
    const speed = bearingWith(actor, adding6);
    if (speed != null) return speed;
  }
  return explorationSpeedOf(actor);
}

/**
 * The member's pace if it bore `adding6` more weight than now: `{rank, speed}`
 * with `speed` in feet per turn and `rank` larger for slower (so it compares
 * as a pace), or null where no figure answers. Read-only and any seat.
 */
function pace(partyId, actorId, { adding6 = 0 } = {}) {
  const formation = getFormation(partyId);
  const member = realMembers(formation).find((m) => m?.actorId === actorId);
  const actor = member ? getMemberActor(member) : null;
  if (!actor) return null;
  const more = Number.isFinite(Number(adding6)) ? Math.max(0, Number(adding6)) : 0;
  const speed = paceAdding(formation, member, actor, more);
  return typeof speed === "number" && Number.isFinite(speed) ? { rank: 0 - speed, speed } : null;
}

/** Provide the `party-roster` contract. Called once, at init. */
export function registerPartyRoster() {
  registerHandler(HP_HANDLER, handleStashedHp);
  services.register("party-roster", {
    list: () => Object.values(readFormations()).map((f) => ({ id: f.id, name: f.name })),
    partyOf: (tokenDoc) => formationForToken(tokenDoc)?.id ?? null,
    members: (id) => realMembers(getFormation(id)).map(rosterMember).filter(Boolean),
    adjustStashedHp,
    changeStashedHp,
    memberOfToken,
    release,
    pace,
    summonerParty,
    admitSummons,
    amendSummons,
    ejectSummons,
  });
}
