// @ts-check
/* global game */
/**
 * Attacks set off by others (MM p. 21): a strike that names the attack it
 * `follows` comes on once every attack of that name in the routine has struck
 * the same creature in one round. The count is this client's own, since one
 * client makes a creature's attacks.
 */
import { MODULE_ID } from "./constants.mjs";
import { strikeOf } from "./item-sheet/poison-fields.mjs";
import { attackerToken } from "./attack-row.mjs";
import { fightOf } from "../lib/actor-read.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/** @typedef {import("./poison-logic.mjs").Poison} Poison */
/** @typedef {{type: string, name: string, system: unknown, flags?: unknown}} Attack */

/**
 * The hits each attacker's strikes have counted, and the round they were counted in.
 * @type {WeakMap<object, {round: string, hits: Map<string, number>}>}
 */
const tallies = new WeakMap();

/** @type {(item: Attack, key: string) => unknown} */
const ownFlag = (item, key) => {
  const own = isRecord(item.flags) ? item.flags[MODULE_ID] : null;
  return isRecord(own) ? own[key] : undefined;
};

/**
 * Whether an attack is one a strike follows: by its natural weapon, or by how its name opens.
 * @param {Attack} item
 * @param {string} follows
 */
const isFollowed = (item, follows) => item.type === ITEM_TYPE.weapon && follows !== "" && (ownFlag(item, "naturalWeapon") === follows || item.name.toLowerCase().startsWith(follows));

/**
 * How many times an attack is made in a routine.
 * @param {Attack} item
 */
function timesOf({ system }) {
  const counter = isRecord(system) ? system["counter"] : null;
  const max = isRecord(counter) ? Number(counter["max"]) : 1;
  return Number.isFinite(max) && max > 1 ? max : 1;
}

/**
 * The hits that set a strike off: every attack of the name in the routine the hit belongs to.
 * @param {Attack[]} items
 * @param {Attack} struckWith
 * @param {string} follows
 */
function hitsNeeded(items, struckWith, follows) {
  /** @type {(item: Attack) => number} */
  const mode = (item) => Number(ownFlag(item, "attackMode") ?? 0);
  return items.filter((item) => isFollowed(item, follows) && mode(item) === mode(struckWith)).reduce((sum, item) => sum + timesOf(item), 0);
}

/**
 * The round a creature's attacks are counted in: its fight's, else the world's clock.
 * @param {Actor.Implementation} actor
 */
function roundKey(actor) {
  const token = attackerToken(actor);
  const combat = token && fightOf(token)?.combat;
  return combat ? `${combat.id}.${combat.round}` : `${game.time.worldTime}`;
}

/**
 * Count a hit, and answer the strikes it sets off.
 * @param {{actor: Actor.Implementation, item: Item.Implementation, targetUuid: string}} hit
 * @returns {{item: Item.Implementation, poison: Poison}[]}
 */
export function setOffBy({ actor, item, targetUuid }) {
  const items = /** @type {Item.Implementation[]} */ (/** @type {unknown} */ (actor.items.contents));
  const waiting = items.flatMap((each) => {
    const poison = strikeOf(each);
    return poison && isFollowed(item, poison.follows) ? [{ item: each, poison }] : [];
  });
  if (waiting.length === 0) return [];
  const round = roundKey(actor);
  const kept = tallies.get(actor);
  /** @type {{round: string, hits: Map<string, number>}} */
  const tally = kept?.round === round ? kept : { round, hits: new Map() };
  tallies.set(actor, tally);
  return waiting.filter(({ item: { id }, poison: { follows } }) => {
    const key = `${id}.${targetUuid}`;
    const hits = (tally.hits.get(key) ?? 0) + 1;
    const isDue = hits >= hitsNeeded(items, item, follows);
    tally.hits.set(key, isDue ? 0 : hits);
    return isDue;
  });
}
