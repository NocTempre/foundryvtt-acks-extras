// @ts-check
/* global game */
/**
 * What a fight says of a creature's morale (RR p. 307): the group it fights in,
 * the figures of the morale page the fight can answer, and whose morale roll is
 * due as a round ends. Every share is imported (`moraleChecks`); one not read
 * answers nothing.
 *
 * A group is the tracker's own group, else the bodies one group actor sent out,
 * else the combatants of one actor on one side. Its starting creatures are
 * every body a round's end has seen in it, so one taken off the tracker counts
 * as lost.
 *
 * A mount under a rider rolls on its own whoever's side it is on, and one its
 * rider calmed rolls again as the next round ends (RR p. 308).
 */
import { MODULE_ID } from "./constants.mjs";
import { MORALE_DOC } from "./printed.mjs";
import { areEnemies } from "../lib/actor-read.mjs";
import { CONDITIONS, conditionSet } from "../lib/conditions.mjs";
import { GROUP_FLAG } from "../lib/group-logic.mjs";
import { riderOf, riderWaivers } from "../lib/mount.mjs";
import { outOfFight } from "../lib/hp-logic.mjs";
import * as services from "../lib/services.mjs";
import { optTable } from "../lib/tables.mjs";
import { numOrNull } from "../lib/util.mjs";

/** @typedef {Combat.Implementation} Fight */
/** @typedef {Combatant.Implementation} Fighter */

/** @typedef {{tokens: string[], felled: number, hp: number | null}} Watched  a group as the last round's end left it; `hp` a lone creature's */

/** @typedef {{fighters: Fighter[], standing: Fighter[], start: number, felled: number, tokens: string[], before: Watched | null}} Group */

/** @typedef {{creatureHp: number, outnumber: number, groupLosses: number}} FightRungs  each the place of a rung on the page's ladder, 0 for none */

/** @typedef {{group: Group, speaker: Fighter, hp: {value: number, max: number} | null, rider: string | null}} DueRoll  `hp` where a lone creature's hit points brought it, `rider` the one who may calm it */

/** The `morale` table of the shares the page counts by. */
export const CHECKS_TABLE = "moraleChecks";

/** The combat flag holding the groups as the last round's end left them. */
export const WATCH_FLAG = "moraleWatch";

/** The combat flag holding the uuids of the mounts calmed since. */
export const CALMED_FLAG = "moraleCalmed";

/** What opens an `auto` source the fight answers. */
const FIGHT_SOURCE = "fight:";

/** The slack a share is met within, against the rounding of a third. */
const SLACK = 1e-9;

/**
 * A figure of the shares' table, or null where it was not read.
 * @param {string} key
 * @returns {number | null}
 */
function figure(key) {
  const row = /** @type {Record<string, unknown> | null} */ (optTable(MORALE_DOC, CHECKS_TABLE) ?? null);
  return numOrNull(row?.[key]);
}

/**
 * The place of the greatest rung a loss reaches, each rung a printed fraction: 0 for none.
 * @param {number} lost
 * @param {number} whole
 * @param {string} ladder  the prefix of the rungs' keys
 * @returns {number}
 */
function lossRung(lost, whole, ladder) {
  const reached = [1, 2].filter((place) => {
    const [top, of] = [figure(`${ladder}${place}Top`), figure(`${ladder}${place}Of`)];
    return top !== null && of !== null && whole > 0 && lost * of >= top * whole;
  });
  return Math.max(0, ...reached);
}

/**
 * An actor's hit points where it has a maximum, or null.
 * @param {unknown} actor
 * @returns {{value: number, max: number} | null}
 */
function hpOf(actor) {
  const hp = /** @type {{system?: {hp?: {value?: unknown, max?: unknown}}} | null} */ (actor)?.system?.hp;
  const [value, max] = [numOrNull(hp?.value), numOrNull(hp?.max)];
  return value === null || max === null || max <= 0 ? null : { value, max };
}

/**
 * The condition ids a combatant holds, implied ones included.
 * @param {Fighter} fighter
 * @returns {Set<string>}
 */
const heldBy = (fighter) => new Set(conditionSet(fighter.actor?.statuses ?? []));

/**
 * Whether a combatant is out of its group's fight: down, yielded, or helpless.
 * @param {Fighter} fighter
 * @returns {boolean}
 */
const isOut = (fighter) => outOfFight(/** @type {Parameters<typeof outOfFight>[0]} */ (/** @type {unknown} */ (fighter))) || heldBy(fighter).has("helpless");

/**
 * What a combatant is grouped by: the tracker's group, the group actor that sent it out, or its actor and side.
 * @param {Fight} combat
 * @param {Fighter} fighter
 * @returns {string}
 */
function groupKey(combat, fighter) {
  const stored = /** @type {{acks?: {groups?: Array<{tokens?: unknown[]} | null>}}} */ (combat.flags).acks?.groups ?? [];
  const at = stored.findIndex((each) => each?.tokens?.includes(fighter.tokenId));
  if (at !== -1) return `tracker ${at}`;
  const sentBy = /** @type {Record<string, Record<string, unknown> | undefined> | undefined} */ (fighter.token?.flags)?.[MODULE_ID]?.[GROUP_FLAG];
  return typeof sentBy === "string" ? sentBy : `${fighter.actorId} ${fighter.token?.disposition}`;
}

/**
 * @param {Fight} combat
 * @returns {Fighter[]}
 */
const fightersOf = (combat) => /** @type {{contents: Fighter[]}} */ (/** @type {unknown} */ (combat.combatants)).contents;

/**
 * The groups the last round's end left on a fight.
 * @param {Fight} combat
 * @returns {Watched[]}
 */
function watchedOf(combat) {
  const held = /** @type {Record<string, Record<string, unknown> | undefined>} */ (combat.flags)[MODULE_ID]?.[WATCH_FLAG];
  return Array.isArray(held) ? /** @type {Watched[]} */ (held) : [];
}

/**
 * The mounts calmed since the last round's end.
 * @param {Fight} combat
 * @returns {string[]}
 */
export function calmedOf(combat) {
  const held = /** @type {Record<string, Record<string, unknown> | undefined>} */ (combat.flags)[MODULE_ID]?.[CALMED_FLAG];
  return Array.isArray(held) ? held.map(String) : [];
}

/**
 * Every group of a fight, a combatant with no token left out.
 * @param {Fight} combat
 * @returns {Group[]}
 */
function groupsOf(combat) {
  /** @type {Map<string, Fighter[]>} */
  const byKey = new Map();
  for (const fighter of fightersOf(combat)) {
    if (!fighter.token || !fighter.actor) continue;
    const key = groupKey(combat, fighter);
    byKey.set(key, [...(byKey.get(key) ?? []), fighter]);
  }
  const watched = watchedOf(combat);
  return [...byKey.values()].map((fighters) => {
    const now = fighters.flatMap(({ tokenId }) => tokenId ?? []);
    const before = watched.find(({ tokens }) => tokens.some((id) => now.includes(id))) ?? null;
    const tokens = [...new Set([...(before?.tokens ?? []), ...now])];
    const standing = fighters.filter((fighter) => !isOut(fighter));
    return { fighters, standing, start: tokens.length, felled: tokens.length - standing.length, tokens, before };
  });
}

/**
 * The option of a printed ladder a `fight:` source picks: the one holding the
 * rung at the place the fight answered, 0 for none and for a rung the page did
 * not give. Null for any other source.
 * @param {unknown} source
 * @param {unknown} facts  the page's own, the fight's under `fight`
 * @param {unknown} row
 * @returns {number | null}
 */
export function rungOption(source, facts, row) {
  if (typeof source !== "string" || !source.startsWith(FIGHT_SOURCE)) return null;
  const { fight } = /** @type {{fight?: FightRungs}} */ (facts);
  const { rungs = [], options = [] } = /** @type {{rungs?: unknown[], options?: Array<{rung?: unknown}>}} */ (row);
  const place = fight?.[/** @type {keyof FightRungs} */ (source.slice(FIGHT_SOURCE.length))] ?? 0;
  return place > 0 ? Math.max(0, options.findIndex(({ rung }) => rung !== undefined && rung === rungs[place - 1])) : 0;
}

/**
 * What the fight answers of the morale page for a creature. Outside a fight,
 * and in a group of one, its own hit points; in a group, the group's losses.
 * The numbers against it count the bodies the viewer may see.
 * @param {unknown} actor
 * @returns {FightRungs}
 */
export function fightRungs(actor) {
  const rungs = { creatureHp: 0, outnumber: 0, groupLosses: 0 };
  const uuid = /** @type {{uuid?: string} | null | undefined} */ (actor)?.uuid;
  if (!uuid) return rungs;
  const platoon = /** @type {{of: (actor: unknown) => {start: number, felled: number, standing: number, against: number} | null} | null} */ (services.get("skirmish-bodies"))?.of(actor);
  if (platoon) return { ...rungs, groupLosses: lossRung(platoon.felled, platoon.start, "groupLost"), outnumber: outnumberRung(platoon.standing, platoon.against) };
  const fights = /** @type {Fight[]} */ ([game.combat, .../** @type {{contents: unknown[]}} */ (/** @type {unknown} */ (game.combats)).contents].filter(Boolean));
  const combat = fights.find((each) => fightersOf(each).some((fighter) => fighter.actor?.uuid === uuid));
  const group = combat && groupsOf(combat).find(({ fighters }) => fighters.some((fighter) => fighter.actor?.uuid === uuid));
  const hp = hpOf(actor);
  if (hp && (group?.start ?? 1) === 1) rungs.creatureHp = lossRung(hp.max - hp.value, hp.max, "hpLost");
  const own = group?.fighters[0]?.token;
  if (!combat || !group || !own) return rungs;
  if (group.start > 1) rungs.groupLosses = lossRung(group.felled, group.start, "groupLost");
  const against = fightersOf(combat).filter((fighter) => fighter.token && (game.user.isGM || !fighter.hidden) && areEnemies(own, fighter.token) === true && !isOut(fighter)).length;
  rungs.outnumber = outnumberRung(group.standing.length, against);
  return rungs;
}

/** How far one side outnumbers another: 0 not at all, 2 by the page's own multiple, 1 between. */
function outnumberRung(/** @type {number} */ standing, /** @type {number} */ against) {
  if (against <= 0 || standing <= against) return 0;
  const twice = figure("outnumber2");
  return twice !== null && standing >= twice * against ? 2 : 1;
}

/**
 * Whether the Judge rolls morale for a group: not the party's side but for a mount under a rider, and not one whose conditions put it past morale.
 * @param {Group} group
 * @returns {boolean}
 */
function rollsMorale({ fighters, standing }) {
  const ridden = fighters.length === 1 && riderOf(fighters[0]?.actor) !== null;
  if (!ridden && fighters.some((fighter) => fighter.token?.disposition === CONST.TOKEN_DISPOSITIONS.FRIENDLY || fighter.actor?.hasPlayerOwner)) return false;
  return standing.some((fighter) => [...heldBy(fighter)].every((id) => !CONDITIONS[id]?.noMorale));
}

/**
 * Whether a group's morale roll is due as a round ends: enough of it felled and
 * one more since the last round's end, or a lone creature that lost enough hit
 * points and was hurt since, or was calmed.
 * @param {Group} group
 * @param {string[]} calmed
 * @returns {DueRoll | null}
 */
function dueFor(group, calmed) {
  const [speaker] = group.standing;
  if (!speaker) return null;
  if (group.start > 1) {
    const share = figure("groupDue");
    const due = share !== null && group.felled + SLACK >= share * group.start && group.felled > (group.before?.felled ?? 0);
    return due ? { group, speaker, hp: null, rider: null } : null;
  }
  const [share, hp] = [figure("creatureDue"), hpOf(speaker.actor)];
  if (!hp) return null;
  const again = calmed.includes(speaker.actor?.uuid ?? "");
  const hurt = hp.value < (group.before?.hp ?? hp.max);
  if (!again && (share === null || !hurt || hp.max - hp.value + SLACK < share * hp.max)) return null;
  const rider = riderOf(speaker.actor);
  return { group, speaker, hp, rider: rider && riderWaivers(rider).either ? rider.name : null };
}

/**
 * A round's end: the groups as they stand, for the next one, and the morale rolls that are due, read once the shares are in hand.
 * @param {Fight} combat
 * @returns {{due: () => DueRoll[], watched: Watched[]}}
 */
export function roundEnd(combat) {
  const groups = groupsOf(combat);
  const calmed = calmedOf(combat);
  return {
    due: () => groups.filter(rollsMorale).flatMap((group) => dueFor(group, calmed) ?? []),
    watched: groups.map((group) => ({ tokens: group.tokens, felled: group.felled, hp: group.start === 1 ? (hpOf(group.fighters[0]?.actor)?.value ?? null) : null })),
  };
}
