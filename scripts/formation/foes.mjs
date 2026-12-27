// @ts-check
/* global game, foundry, CONST */
/**
 * Counting the creatures a party overcomes onto its record, for the Rewards
 * window to pay out (RR ch. 6, Experience from Monsters). A fight is counted
 * as it ends, and a body that leaves it early, down, as it leaves, so none is
 * lost with its token. One that surrendered or was captured is overcome too. Runs on the primary GM's client; a seat's own edits
 * arrive through `applyFoes`.
 */
import { inService } from "../lib/actor-read.mjs";
import { MODULE_ID } from "./constants.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { GROUP_FLAG, STACK_FLAG, isGroupActor } from "../lib/group-logic.mjs";
import { GROUP_STATE } from "../lib/data/group-data.mjs";
import { combatantYielded, outOfFight } from "../lib/hp-logic.mjs";
import { xpFactsOf } from "../lib/monster-xp.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { fightOf } from "./fight-of.mjs";
import { countIn, plainName, readCount, setField } from "./foes-logic.mjs";
import { patchFormation, readFormations } from "./formation-model.mjs";

/** @typedef {import("./foes-logic.mjs").FoeCount} FoeCount */
/** @typedef {import("./foes-logic.mjs").FoeRow} FoeRow */
/** @typedef {FoeCount & {stack?: string, taken?: string, yielded?: boolean}} Body one body, with the group stack it came from where it is one of a group's, and the name `foesFelled` keeps it under once it has yielded */
/** @typedef {{key: string, template?: {uuid?: string, label?: string, snapshot?: Record<string, unknown>}, size?: {current?: number, initial?: number}, roster?: {state?: string}[]}} Stack */
/** @typedef {{id: string, uuid?: string, name: string, type: string, isToken?: boolean, hasPlayerOwner?: boolean, system: Record<string, unknown> & {stacks?: Stack[]}, flags?: Record<string, unknown>}} FoeActor */
/** @typedef {{id: string, name?: string, disposition?: number, actor?: FoeActor | null, flags?: Record<string, unknown>}} FoeToken */
/** @typedef {{id: string, name?: string, hidden?: boolean, actorId?: string | null, tokenId?: string | null, token?: FoeToken | null, actor?: FoeActor | null}} Fighter */
/** @typedef {{id: string, combatants: Iterable<Fighter>}} Fight */
/** @typedef {{foes?: FoeRow[], foesFelled?: Record<string, number>, treasurePaid?: Record<string, number>, members?: ({actorId?: string} | null)[], combat?: {active?: boolean, combatId?: string | null} | null}} PartyRecord */

/** The most rows one edit adds. */
const ADD_LIMIT = 50;

/** @returns {Record<string, PartyRecord>} */
const parties = () => /** @type {Record<string, PartyRecord>} */ (readFormations());

/**
 * The parties a fight is counted for: one the fight took over, or one with a member of its own fighting.
 * @param {Fight} combat
 * @returns {string[]}
 */
function partiesIn(combat) {
  const fighting = new Set([...combat.combatants].map((c) => c.actorId).filter(Boolean));
  return Object.entries(parties())
    .filter(([, party]) => (party.combat?.active === true && party.combat.combatId === combat.id) || party.members?.some((m) => m?.actorId && fighting.has(m.actorId)))
    .map(([id]) => id);
}

/**
 * Whether a fighter stands against the party: no player's, no hireling, no member of any party, no vehicle, and its token not friendly.
 * A hostile token is a foe whoever else shares its actor: a party's guard and a guard it fights can be copies of one.
 * @param {FoeActor | null | undefined} actor
 * @param {FoeToken | null | undefined} token
 * @returns {actor is FoeActor}
 */
function isFoe(actor, token) {
  if (!actor || actor.type === VEHICLE_TYPE || actor.hasPlayerOwner || inService(actor)) return false;
  if (token?.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY) return false;
  return token?.disposition === CONST.TOKEN_DISPOSITIONS.HOSTILE || Object.values(parties()).every((party) => !party.members?.some((m) => m?.actorId === actor.id));
}

/**
 * How a stack is named in `foesFelled`.
 * @param {string} group the group's id or uuid
 * @param {string} stack
 * @returns {string}
 */
const stackName = (group, stack) => `${group.split(".").pop() ?? ""}-${stack}`;

/**
 * @param {...(string | undefined)} names
 * @returns {string} the first that is not blank
 */
const firstName = (...names) => names.find(Boolean) ?? "";

/** The actor in the sidebar a body was made from: a token's own sheet goes with its token. */
const sheetOf = (/** @type {FoeActor} */ actor) => (actor.isToken ? game.actors.get(actor.id)?.uuid : actor.uuid) ?? "";

/**
 * The bodies a stack has lost: a body no record was made for leaves only the count it left.
 * @param {Stack} stack
 * @returns {number}
 */
function fallenOf(stack) {
  const roster = stack.roster ?? [];
  const inState = (/** @type {string} */ state) => roster.filter((m) => m.state === state).length;
  return Math.max(inState(GROUP_STATE.dead), (stack.size?.initial ?? 0) - (stack.size?.current ?? 0) - inState(GROUP_STATE.detached));
}

/**
 * A group's stacks as counts: every body, and the fallen no earlier count took. `felled` is moved on to the fallen now.
 * Every body of a group that yielded is overcome, and one that dies later is not counted again.
 * @param {FoeActor} group
 * @param {Record<string, number>} felled the fallen already counted, by group and stack
 * @param {boolean} [yielded]
 * @returns {FoeCount[]}
 */
function groupCounts(group, felled, yielded = false) {
  return (group.system.stacks ?? []).map((stack) => {
    const dead = fallenOf(stack);
    const living = stack.size?.current ?? 0;
    const key = stackName(group.id, stack.key);
    const before = felled[key] ?? 0;
    const spared = felled[`${key}-taken`] ?? 0;
    const fresh = Math.max(0, dead + (yielded ? living : 0) - before - spared);
    felled[key] = dead;
    if (yielded || spared > 0) felled[`${key}-taken`] = Math.max(0, before + spared + fresh - dead);
    return { name: firstName(stack.template?.label, group.name), met: yielded ? fresh : living + fresh, down: fresh, facts: xpFactsOf(stack.template?.snapshot ?? {}), uuid: firstName(stack.template?.uuid, group.uuid) };
  }).filter((foe) => foe.met > 0);
}

/**
 * One body as a count, naming the group's stack its token was sent out from.
 * @param {FoeActor} actor
 * @param {FoeToken | null | undefined} token
 * @param {boolean} down
 * @returns {Body}
 */
function bodyCount(actor, token, down) {
  const flags = token?.flags?.[MODULE_ID];
  const { [GROUP_FLAG]: group, [STACK_FLAG]: stack } = isRecord(flags) ? flags : {};
  return {
    name: plainName(firstName(token?.name, actor.name)),
    met: 1,
    down: down ? 1 : 0,
    facts: xpFactsOf(actor),
    uuid: sheetOf(actor),
    ...(token?.id ? { taken: `taken-${token.id}` } : {}),
    ...(typeof group === "string" && typeof stack === "string" ? { stack: stackName(group, stack) } : {}),
  };
}

/**
 * Count creatures onto parties' records. A group's body counted here is marked
 * as its stack's, so the group's own token fighting later does not count it again.
 * @param {string[]} ids
 * @param {Body[]} bodies
 * @param {{actor: FoeActor, yielded: boolean}[]} [groups] groups that fought as one token
 * @returns {Promise<void>}
 */
async function record(ids, bodies, groups = []) {
  if (bodies.length === 0 && groups.length === 0) return;
  for (const id of ids) {
    await patchFormation(id, (/** @type {PartyRecord} */ party) => {
      const felled = { ...party.foesFelled };
      const met = groups.flatMap(({ actor, yielded }) => groupCounts(actor, felled, yielded));
      for (const { stack, taken = "", yielded = false, ...foe } of bodies) {
        // Counted when it yielded: whatever becomes of it since is no second victory.
        if (taken && felled[taken]) continue;
        if (taken && yielded) felled[taken] = 1;
        met.push(foe);
        if (stack) felled[stack] = (felled[stack] ?? 0) + foe.down;
      }
      party.foes = countIn(party.foes ?? [], met, () => foundry.utils.randomID());
      party.foesFelled = felled;
    });
  }
}

/**
 * Count a fight that has ended. Everything is read before the first wait,
 * while the fallen still have their tokens. A hidden creature still standing
 * was never met.
 * @param {unknown} ended the deleted Combat
 * @returns {Promise<void>}
 */
export async function countFight(ended) {
  const combat = /** @type {Fight} */ (ended);
  const ids = partiesIn(combat);
  // A skirmish is written to the sheets by its own fight.
  if (ids.length === 0 || fightOf(combat)) return;
  /** @type {Body[]} */
  const bodies = [];
  /** @type {{actor: FoeActor, yielded: boolean}[]} */
  const groups = [];
  for (const fighter of combat.combatants) {
    const { actor, token } = fighter;
    if (!isFoe(actor, token)) continue;
    const read = /** @type {Parameters<typeof outOfFight>[0]} */ (/** @type {unknown} */ (fighter));
    const [down, yielded] = [outOfFight(read), combatantYielded(read)];
    if (fighter.hidden && !down) continue;
    if (isGroupActor(actor)) groups.push({ actor, yielded });
    else bodies.push({ ...bodyCount(actor, token, down), yielded });
  }
  await record(ids, bodies, groups);
}

/** @type {Set<string>} The combatants counted as they left a fight: a body deleted from the map raises both hooks. */
const counted = new Set();

/**
 * Count one fighter leaving a fight that goes on, where it leaves down.
 * @param {unknown} left the deleted Combatant
 * @param {unknown} fight its Combat
 * @param {unknown} [body] its token, where the token was deleted first
 * @returns {Promise<void>}
 */
export async function countLeaver(left, fight, body) {
  const fighter = /** @type {Fighter} */ (left);
  const token = /** @type {FoeToken | null | undefined} */ (body ?? fighter.token);
  const actor = token?.actor;
  if (!token || counted.has(fighter.id) || !isFoe(actor, token) || isGroupActor(actor)) return;
  const read = /** @type {Parameters<typeof outOfFight>[0]} */ (/** @type {unknown} */ ({ id: fighter.id, isDefeated: /** @type {unknown} */ (Reflect.get(fighter, "isDefeated")), token }));
  if (!outOfFight(read)) return;
  counted.add(fighter.id);
  await record(partiesIn(/** @type {Fight} */ (fight)), [{ ...bodyCount(actor, token, true), yielded: combatantYielded(read) }]);
}

/**
 * Count a body deleted from the map while it fights.
 * @param {unknown} deleted the deleted TokenDocument
 * @returns {Promise<void>}
 */
export async function countToken(deleted) {
  const { id } = /** @type {FoeToken} */ (deleted);
  for (const combat of /** @type {Iterable<Fight>} */ (/** @type {unknown} */ (game.combats))) {
    const fighter = [...combat.combatants].find((c) => c.tokenId === id);
    if (fighter) await countLeaver(fighter, combat, deleted);
  }
}

/**
 * What a creature dropped on the Rewards window adds: a group's stacks, or one creature overcome.
 * @param {unknown} dropped an Actor
 * @returns {FoeCount[]}
 */
export function countsOf(dropped) {
  const actor = /** @type {FoeActor} */ (dropped);
  if (!isGroupActor(actor)) return [bodyCount(actor, null, true)];
  return groupCounts(actor, {}).map((foe) => ({ ...foe, down: foe.down || foe.met }));
}

/**
 * One edit of a party's rows, from a seat that may deal its experience: `set`
 * a field, `add` creatures, `clear` rows, or keep the worth of a pot whose
 * experience was `paid`.
 * @param {string} formationId
 * @param {unknown} payload
 * @returns {Promise<{ok: boolean}>}
 */
export async function applyFoes(formationId, payload) {
  const said = isRecord(payload) ? payload : {};
  /**
   * @param {unknown} value
   * @returns {unknown[]}
   */
  const list = (value) => (Array.isArray(value) ? /** @type {unknown[]} */ (value) : []);
  let ok = false;
  await patchFormation(formationId, (/** @type {PartyRecord} */ party) => {
    const rows = party.foes ?? [];
    switch (said["op"]) {
      case "set":
        party.foes = setField(rows, String(said["id"]), String(said["field"]), said["value"]);
        break;
      case "add":
        party.foes = countIn(rows, list(said["foes"]).slice(0, ADD_LIMIT).map(readCount).filter((foe) => foe !== null), () => foundry.utils.randomID());
        break;
      case "clear": {
        const ids = list(said["ids"]);
        party.foes = rows.filter((row) => !ids.includes(row.id));
        break;
      }
      case "paid": {
        const cp = Number(said["cp"]);
        if (typeof said["pot"] !== "string" || !Number.isFinite(cp)) return false;
        party.treasurePaid = { ...party.treasurePaid, [said["pot"]]: Math.max(0, cp) };
        break;
      }
      default: return false;
    }
    ok = true;
    return true;
  });
  return { ok };
}
