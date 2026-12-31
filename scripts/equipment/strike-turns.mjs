// @ts-check
/* global Hooks, fromUuidSync */
/**
 * The special attacks a turn's start brings on by itself (MM pp. 16-21): what a creature does to
 * itself, to an enemy whose turn starts within its reach or that moves there in it, and to each creature it holds or has swallowed. Each
 * posts the card a use would, and a press writes what it does.
 *
 * The reach is core's own containment around the bearer's token (`lib/aura-reach.mjs`), read at that
 * moment. One of each name asks a creature once in its turn. A creature moved outside its own
 * turn, and one its enemy walks up to, are the Judge's to press.
 */
import { automated, automationOn } from "../lib/automations.mjs";
import { STATUS_LATCHED, STATUS_SWALLOWED, TURN_BEGAN_HOOK } from "../lib/constants.mjs";
import { MODULE_ID } from "./constants.mjs";
import { isPrimaryGM } from "../lib/util.mjs";
import { passesWithin, reachSnapshot } from "../lib/aura-reach.mjs";
import { areaFor } from "../lib/card-area-logic.mjs";
import { areEnemies, fightOf } from "../lib/actor-read.mjs";
import { recordImmunity } from "../lib/roll-mods.mjs";
import { referredName } from "../lib/item-model.mjs";
import { isSafeFrom, postUses, restKey } from "./poison.mjs";
import { effectsOn } from "./poison-logic.mjs";
import { strikeOf } from "./item-sheet/poison-fields.mjs";

/** @typedef {import("./poison-logic.mjs").Poison} Poison */
/** @typedef {{uuid: string, name: string, actor: Actor.Implementation}} Body */
/** @typedef {Pick<Combatant.Implementation, "id"|"isDefeated"|"token"|"actor">} Fighter */
/** @typedef {import("../lib/card-area-logic.mjs").Area} Area */
/** @typedef {{item: Item.Implementation, poison: Poison, area?: import("../lib/card-area-logic.mjs").CardArea | null}} Strike  `area` the reach that brought it on */

/** @typedef {Pick<TokenDocument.MovementOperation, "passed" | "method">} Movement */

/**
 * What each token was asked for in its turn under way, by `restKey`.
 * @type {WeakMap<object, {turn: string, keys: Set<string>}>}
 */
const asked = new WeakMap();

/**
 * What a token was asked for in the fight's present turn.
 * @param {object} token
 * @param {Combat.Implementation} combat
 */
function askedIn(token, { id, round, turn: place }) {
  const turn = [id, round, place].join(".");
  const held = asked.get(token);
  if (held?.turn === turn) return held.keys;
  const keys = /** @type {Set<string>} */ (new Set());
  asked.set(token, { turn, keys });
  return keys;
}

/** What a creature is held by. */
const HOLDS = Object.freeze(["grabbed", "restrained", STATUS_LATCHED]);
const SWALLOWED = Object.freeze([STATUS_SWALLOWED]);

/**
 * The strikes of an actor that a turn's start brings on.
 * @param {Actor.Implementation|null|undefined} actor
 * @param {string} when
 * @returns {Strike[]}
 */
const strikesOn = (actor, when) => [...(actor?.items ?? [])].flatMap((item) => {
  const poison = strikeOf(item);
  return poison?.when === when && poison.effects.length > 0 ? [{ item, poison }] : [];
});

/**
 * Whether a combatant is out of the fight. One reduced to nothing still gets back its hit points, so its own strikes do not ask.
 * @param {Fighter} combatant
 */
const isDown = (combatant) => combatant.isDefeated || combatant.actor?.statuses.has("dead") === true;

/**
 * @param {Fighter|undefined} combatant
 * @returns {Body|null}
 */
function bodyOf(combatant) {
  const { token = null, actor = null } = combatant ?? {};
  return token?.uuid && actor ? { uuid: token.uuid, name: token.name, actor } : null;
}

/**
 * Whether a creature need not be asked: a passed save still holds, it is too strong, or it already has every condition the strike leaves it.
 * @param {Actor.Implementation} actor
 * @param {Strike} strike
 */
function isSettled(actor, { item, poison }) {
  if (recordImmunity(actor, { spell: { id: restKey(poison.source || referredName(item)) } }).spell) return true;
  return isSafeFrom(poison, item, actor) || effectsOn(poison, poison.effects, actor.statuses).every(({ kind }) => actor.statuses.has(kind));
}

/**
 * What the enemies about a creature bring on in its turn, one of each name it was not yet asked for.
 * @param {Fighter[]} others
 * @param {Fighter} acting
 * @param {{keys: Set<string>, reachedIn: (bearer: TokenDocument.Implementation, feet: number) => Area | null}} by  `reachedIn` the bearer's reach where the creature is in it
 * @returns {Strike[]}
 */
function strikesNear(others, acting, { keys, reachedIn }) {
  const { token, actor } = acting;
  if (!token || !actor) return [];
  /** @type {Strike[]} */
  const found = [];
  for (const other of others) {
    if (!other.token?.parent || areEnemies(other.token, token) === false) continue;
    for (const strike of strikesOn(other.actor, "near")) {
      const key = restKey(strike.poison.source || referredName(strike.item));
      if (strike.poison.within === null || keys.has(key) || isSettled(actor, strike)) continue;
      const area = reachedIn(other.token, strike.poison.within);
      if (!area) continue;
      keys.add(key);
      // Without a tick to say so, players see the reach of their own alone.
      found.push({ ...strike, area: areaFor(area, { bearer: other.token, actors: [other.actor] }) });
    }
  }
  return found;
}

/**
 * Whether a creature is held by another: the record that holds it names its holder.
 * @param {Actor.Implementation} actor
 * @param {Actor.Implementation} holder
 * @param {readonly string[]} holds
 */
const isHeldBy = (actor, holder, holds) => [...actor.effects].some((effect) => holds.some((id) => effect.statuses.has(id)) && Boolean(effect.origin) && Object.is(fromUuidSync(effect.origin ?? ""), holder));

/**
 * The other combatants still in a fight.
 * @param {Combat.Implementation} combat
 * @param {string} combatantId
 */
const othersIn = (combat, combatantId) => [...combat.combatants].filter((other) => other.id !== combatantId && !isDown(other));

/**
 * The reach of a bearer a token stands in now, or null.
 * @param {TokenDocument.Implementation} token
 */
const standsWithin = (token) => (/** @type {TokenDocument.Implementation} */ bearer, /** @type {number} */ feet) => {
  const { tokens = [], area = null } = /** @type {{tokens?: TokenDocument[], area?: Area}} */ (bearer.parent ? reachSnapshot(bearer.parent, { token: bearer }, feet) : {});
  return tokens.some((inside) => inside.id === token.id) ? area : null;
};

/**
 * Post the strikes on one creature, one after another.
 * @param {Strike[]} strikes
 * @param {Body} body
 */
async function postAll(strikes, body) {
  for (const strike of strikes) await postUses({ ...strike, strike: true, targets: [body] });
}

/**
 * Post what a combatant's turn brings on.
 * @param {Combat.Implementation} combat
 * @param {string} combatantId
 */
async function onTurnBegan(combat, combatantId) {
  const acting = combat.combatants.get(combatantId);
  const body = bodyOf(acting);
  if (!acting || !body) return;
  const others = othersIn(combat, combatantId);
  const { token } = acting;
  for (const strike of strikesOn(body.actor, "own")) await postUses({ ...strike, strike: true, targets: [body] });
  if (isDown(acting)) return;
  const held = others.flatMap((other) => bodyOf(other) ?? []).filter(({ actor }) => isHeldBy(actor, body.actor, HOLDS));
  if (held.length > 0) for (const strike of strikesOn(body.actor, "held")) await postUses({ ...strike, strike: true, targets: held });
  const eaters = others.filter(({ actor }) => actor && isHeldBy(body.actor, actor, SWALLOWED));
  for (const strike of eaters.flatMap(({ actor }) => strikesOn(actor, "swallowed"))) await postUses({ ...strike, strike: true, targets: [body] });
  const near = token ? strikesNear(others, acting, { keys: askedIn(token, combat), reachedIn: standsWithin(token) }) : [];
  await postAll(near, body);
}

/**
 * Post what a combatant walks into in its own turn; its way is read at once, before the scene changes under it.
 * @param {TokenDocument.Implementation} token
 * @param {Movement} movement
 */
function onMoveToken(token, { passed, method }) {
  if (!isPrimaryGM() || method === "undo") return;
  const { combat, combatant: acting } = fightOf(token) ?? {};
  const body = bodyOf(acting);
  if (!combat?.started || !acting?.id || !body || combat.current.combatantId !== acting.id || isDown(acting)) return;
  const near = strikesNear(othersIn(combat, acting.id), acting, { keys: askedIn(token, combat), reachedIn: (bearer, feet) => passesWithin(bearer, token, passed.waypoints, feet) });
  postAll(near, body).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | what ${token.name} walked into could not be posted`, error);
  });
}

/** Hear the tracker's turns and the moves made in them, on the primary GM's window alone. */
export function installStrikeTurns() {
  Hooks.on(TURN_BEGAN_HOOK, (/** @type {Combat.Implementation} */ combat, /** @type {string} */ combatantId) => {
    if (!isPrimaryGM() || !automationOn("automateTurnStartAttacks")) return;
    onTurnBegan(combat, combatantId).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | what a turn's start brings on could not be posted`, error);
    });
  });
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ ("moveToken")), /** @type {(...args: never[]) => void} */ (automated("automateTurnStartAttacks", onMoveToken)));
}
