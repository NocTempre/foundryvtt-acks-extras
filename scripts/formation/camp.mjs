/* global game, ui */
/**
 * The camp night: Make camp stands the party's members around its token, asleep
 * (RR ch. 6, Sleep); Break camp wakes whoever the camp put to sleep and gathers
 * everyone. Neither closes the day: End day is the night, and its throws post
 * with the camp standing (`day-close.mjs`).
 *
 * A camp is a `camped` field on each member it holds: "out" for a body on the
 * map, "in" for one left inside the party token, which is what a map whose cells
 * span miles gets (`isExpeditionScale`). The camp stands while any member has it.
 * Only a patch moves the field (`patchDeployments`), and every route that gathers
 * a member (`recallMembers`) wakes it first through `camp-sleep.mjs`.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { isExpeditionScale } from "../lib/distance-units.mjs";
import { announce } from "./announce.mjs";
import { arrangeAtDawn } from "./conveyance.mjs";
import { campActors, campEffects, sleepBody, wakeBody, CAMP_SLEEP_FLAG, CAMP_STATUS } from "./camp-sleep.mjs";
import { gatherRecalled, isMemberDeployed, deployMembers, deployedTokens, recallMembers } from "./deployment.mjs";
import { getFormation, getMemberActor, getPartyToken, isDown, patchDeployments, realMembers } from "./formation-model.mjs";
import { SETTLEMENT_LOCATIONS } from "./settlement.mjs";
import { travelOf } from "./travel.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** Does a camp stand: does any member hold the `camped` field? */
export const campStands = (formation) => (formation?.members ?? []).some((m) => m?.camped);

/**
 * Whether the party sheet draws its Camp tab: a camp stands and the party is
 * travelling or in a city, the two modes that make one. A `camped` field left on
 * a member by a switch to the delve draws no tab, as `campNightView` draws no
 * block there. The sheet's parts, its tab row and its stale-part sweep all ask
 * this one test.
 * @param {object|null} formation
 * @returns {boolean}
 */
export function campTabStands(formation) {
  if (!formation) return false;
  const mode = travelOf(formation).mode;
  return (mode === "journey" || mode === "settlement") && campStands(formation);
}

/**
 * Why a camp cannot be made now, or null. A camp is a journey's, or a city
 * stay's while the party is holed up; a dungeon has none. A party token is the
 * place to stand the camp around. A seat that is not the Judge's is stopped
 * while a fight runs, and the Judge's is let through (the press warns it).
 * @returns {"noCamp"|"notHoledUp"|"noToken"|"inCombat"|null}
 */
export function campRefusal(formation, user) {
  const t = travelOf(formation);
  if (t.mode === "settlement") {
    if (!SETTLEMENT_LOCATIONS[t.settlement?.where]?.stationary) return "notHoledUp";
  } else if (t.mode !== "journey") return "noCamp";
  if (!getPartyToken(formation)) return "noToken";
  if (formation.combat?.active && !user?.isGM) return "inCombat";
  return null;
}

/**
 * Make camp: deploy, then sleep, every member not down, left or detached, and
 * not already in a fight. Pressed again it takes in whoever is not yet in the
 * camp; a member the camp already holds is left as the Judge has it, awake or
 * asleep. A body already slumbering from another cause stays as it is.
 *
 * The refusal `campRefusal` gives `user` holds for every route in: a camp the
 * seat may not make is not made, and a Judge's camp in a fight is made after
 * the one warning.
 *
 * @param {string} formationId
 * @param {{user?: User}} [opts] the seat making it, the local user by default
 * @returns {Promise<{names: string[]}|null>} the members put to sleep, or null
 *   when the camp is refused or nobody joined it
 */
export async function makeCamp(formationId, { user = game.user } = {}) {
  const formation = getFormation(formationId);
  const scene = formation ? getPartyToken(formation)?.parent : null;
  if (!scene) return null;
  if (campRefusal(formation, user)) return null;
  if (formation.combat?.active) ui.notifications.warn(loc("campNight.fightWarn"));
  const standsOut = !isExpeditionScale(scene);
  const joining = formation.members.filter((m) => m && !m.blank && m.actorId && !m.camped && !m.left && !m.detached && !m.deployedCombatId
    && !isDown(getMemberActor(m), m));
  if (!joining.length) return null;

  if (standsOut) await deployMembers(formation, { members: joining });
  const campers = joining.filter((m) => !standsOut || isMemberDeployed(m));
  if (!campers.length) return null;
  for (const member of campers) member.camped = isMemberDeployed(member) ? "out" : "in";
  await patchDeployments(formation, campers);

  const names = [];
  const unmarked = [];
  for (const member of campers) {
    const bodies = campActors(member, deployedTokens(member, scene));
    if (!bodies.length) unmarked.push(getMemberActor(member)?.name ?? "");
    let slept = false;
    for (const actor of bodies) slept = (await sleepBody(actor, formationId)) || slept;
    if (slept) names.push(getMemberActor(member)?.name ?? "");
  }
  const party = formation.name;
  const said = names.length ? loc("campNight.card.made", { party, names: names.join(", ") }) : loc("campNight.card.madeNone", { party });
  await announce(formation, unmarked.length ? `${said} ${loc("campNight.card.unmarked", { names: unmarked.join(", ") })}` : said);
  return { names };
}

/**
 * Break camp: wake what the camp put to sleep and gather everyone, with the
 * party token the camp. A camper a combat took over keeps its token and its
 * combatant (the fight's end gathers it): it only wakes and leaves the camp.
 * The party's arrangement is taken up again afterwards when `dawn` is true.
 *
 * @param {string} formationId
 * @param {object} [options]
 * @param {boolean} [options.dawn] run the day's arrangement afterwards
 * @returns {Promise<boolean>} whether a camp stood
 */
export async function breakCamp(formationId, { dawn = false } = {}) {
  const formation = getFormation(formationId);
  if (!formation || !campStands(formation)) return false;
  const scene = getPartyToken(formation)?.parent ?? game.scenes.get(formation.sceneId);
  const campers = formation.members.filter((m) => m?.camped);
  const fighting = campers.filter((m) => m.deployedCombatId);
  const gathering = campers.filter((m) => !m.deployedCombatId);

  for (const member of fighting) {
    for (const actor of campActors(member, deployedTokens(member, scene))) await wakeBody(actor);
    delete member.camped;
  }
  if (fighting.length) await patchDeployments(formation, fighting);
  let fallen = [];
  if (gathering.length) {
    ({ fallen } = await recallMembers(formation, { members: gathering }));
    await gatherRecalled(formation, gathering);
  }
  await announce(formation, loc("campNight.card.broke", { party: formation.name }));
  if (fallen.length) await announce(formation, loc("chat.combatFallen", { names: fallen.join(", ") }));
  if (dawn) await arrangeAtDawn(formationId);
  return true;
}

/** The member of the record under this actor id, or null. */
const memberOf = (formation, actorId) => formation?.members?.find((m) => m?.actorId === actorId && m.camped) ?? null;

/** The Judge wakes one camper (the camp's own sleep only). @returns {Promise<boolean>} whether a body woke */
export async function wakeCamper(formationId, actorId) {
  const formation = getFormation(formationId);
  const member = memberOf(formation, actorId);
  const scene = getPartyToken(formation ?? {})?.parent ?? game.scenes.get(formation?.sceneId);
  if (!member) return false;
  let woke = false;
  for (const actor of campActors(member, deployedTokens(member, scene))) woke = (await wakeBody(actor)) || woke;
  return woke;
}

/** The Judge puts one camper back to sleep. @returns {Promise<boolean>} whether a body was put to sleep */
export async function sleepCamper(formationId, actorId) {
  const formation = getFormation(formationId);
  const member = memberOf(formation, actorId);
  const scene = getPartyToken(formation ?? {})?.parent ?? game.scenes.get(formation?.sceneId);
  if (!member) return false;
  let slept = false;
  for (const actor of campActors(member, deployedTokens(member, scene))) slept = (await sleepBody(actor, formationId)) || slept;
  return slept;
}

/** The Judge wakes everyone the camp put to sleep. @returns {Promise<number>} how many campers woke */
export async function wakeAll(formationId) {
  const formation = getFormation(formationId);
  let woke = 0;
  for (const member of formation?.members ?? []) {
    if (member?.camped && (await wakeCamper(formationId, member.actorId))) woke += 1;
  }
  return woke;
}

/**
 * Sweep every sleep the camp left behind with no camp to answer for it: marked
 * for a party that is gone, or for an actor no camper of that party names. Run
 * once on the primary Judge's client at ready; a live gather wakes its own.
 * @param {Record<string, object>} formations the stored records by id
 * @returns {Promise<number>} the effects deleted
 */
export async function sweepStrayCampSleep(formations) {
  const actors = [...(game.actors ?? [])];
  for (const scene of game.scenes ?? []) {
    // An unlinked token keeps its own effects in its delta's source; a token
    // whose delta holds none marked for a camp has no sleep of its own to sweep,
    // and building its synthetic actor is the cost this check avoids.
    for (const token of scene.tokens ?? []) {
      if (token.actorLink) continue;
      const sourced = token._source?.delta?.effects;
      if (Array.isArray(sourced) && sourced.some((e) => e?.flags?.[MODULE_ID]?.[CAMP_SLEEP_FLAG]) && token.actor) actors.push(token.actor);
    }
  }
  // The bodies each standing camp holds, by uuid: what a camper's sleep is on is
  // the camp's own read (`campActors`), never an id the actor shares with others.
  const held = new Set();
  for (const record of Object.values(formations)) {
    const scene = game.scenes?.get(record.sceneId);
    for (const member of record.members ?? []) {
      if (member?.camped) for (const actor of campActors(member, deployedTokens(member, scene))) held.add(actor.uuid);
    }
  }
  let swept = 0;
  for (const actor of actors) {
    for (const effect of campEffects(actor)) {
      if (held.has(actor.uuid) && formations[effect.getFlag(MODULE_ID, CAMP_SLEEP_FLAG)]) continue;
      await actor.deleteEmbeddedDocuments("ActiveEffect", [effect.id]);
      swept += 1;
    }
  }
  return swept;
}

/**
 * What the Wilderness and City tabs show of the camp: the pills' state, the
 * block's count and one row for each member. Nothing here writes.
 * @param {object} formation
 * @param {{isGM: boolean}} seat
 * @returns {object|null} null in a mode that has no camp
 */
export function campNightView(formation, { isGM }) {
  const t = travelOf(formation);
  if (t.mode !== "journey" && t.mode !== "settlement") return null;
  const standing = campStands(formation);
  const scene = getPartyToken(formation)?.parent ?? game.scenes.get(formation.sceneId);
  const state = (key, extra = {}) => ({ state: key, label: loc(`campNight.state.${key}`), ...extra });
  const rows = realMembers(formation).map((member) => {
    const actor = getMemberActor(member);
    const base = { actorId: member.actorId, name: actor?.name ?? loc("app.missingActor") };
    if (!member.camped) {
      if (member.detached || member.left) return { ...base, ...state("out") };
      return { ...base, ...state(isDown(actor, member) ? "down" : "awake") };
    }
    const bodies = campActors(member, deployedTokens(member, scene));
    if (!bodies.length) return { ...base, ...state("unmarked") };
    const asleep = bodies.filter((a) => a.statuses?.has?.(CAMP_STATUS));
    if (!asleep.length) return { ...base, ...state("awake", { canSleep: isGM }) };
    const ours = asleep.some((a) => campEffects(a).length);
    if (ours) return { ...base, ...state("asleep", { canWake: isGM }) };
    const cause = asleep[0].effects?.find?.((e) => e.statuses?.has?.(CAMP_STATUS))?.name ?? "";
    return { ...base, ...state("other", { tip: cause }) };
  });
  const campers = rows.filter((r) => ["asleep", "awake", "other", "unmarked"].includes(r.state));
  const asleep = campers.filter((r) => r.state === "asleep" || r.state === "other").length;
  return {
    standing,
    // A city camp is made while holed up only; a camp already standing can always be broken.
    canMake: t.mode === "journey" || !!SETTLEMENT_LOCATIONS[t.settlement?.where]?.stationary,
    isGM,
    rows,
    count: loc("campNight.count", { a: asleep, b: campers.length }),
    countTip: rows.map((r) => `${r.name}: ${r.label}`).join(" · ") + ` (${loc("campNight.cite")})`,
    anyAsleep: rows.some((r) => r.canWake),
    endDayTip: loc("travel.endDayHint") + (standing ? ` ${loc("campNight.endDayCamp")}` : ""),
  };
}
