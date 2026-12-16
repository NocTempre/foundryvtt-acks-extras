// @ts-check
/* global CONFIG, game */
/**
 * Core patch: `AcksCombat#nextRound` runs on the GM's seat, and a combatant
 * with no actor must not wedge the round counter.
 *
 * A seat that is not a GM's sends its round advance to the active GM instead
 * of running core's method. Core resets initiative through `Combat#resetAll`,
 * which writes every combatant's initiative into the calling client's own copy
 * before it asks the server; the server refuses that write from a player and
 * nothing rolls the copy back, while the round and turn that follow are
 * accepted. The GM's handler advances only a combat still at the round and
 * turn the request was made on, for the player whose combatant is up — the
 * seat the tracker gives End Turn. With no GM connected nothing advances.
 *
 * `AcksCombat#nextRound` dereferences `t.actor.hasEffect(...)` with no guard
 * at four sites (its sibling `nextTurn` guards the same read), so a token
 * whose Actor was deleted throws the method before it reaches its own
 * `update()` and the round never changes again. On the GM's seat this shadows
 * `actor` on exactly those combatants with an empty stand-in while core
 * reads; core's method itself runs unmodified.
 *
 * The stand-in lives only for core's synchronous prefix: `nextRound` awaits
 * nothing ahead of those reads, so `wrapped()` is called unawaited here and
 * the shadows come off before its promise settles — which is what keeps the
 * stand-in away from core's document lifecycle. Should core ever `await`
 * ahead of those reads, the original throw returns rather than a new one.
 *
 * See docs/lib/DECISIONS.md, "extras guards the system's round counter, and
 * the guard is scoped to core's synchronous prefix" and "A player's round
 * advance runs on the GM's seat".
 */
import { MODULE_ID } from "../constants.mjs";
import { executeAsGM, registerHandler } from "../sockets.mjs";
import { notifyGuidance } from "../notify.mjs";
import { isRecord } from "../sheet-rows.mjs";

/** @typedef {{id: string | null, name?: string | null, actor?: unknown}} RoundCombatant */
/** @typedef {{id: string | null, round: number | null, turn: number | null, turns?: (RoundCombatant | null | undefined)[]}} RoundCombat the members `nextRound` reads */
/** @typedef {{round?: number | undefined, turn?: number | null | undefined}} RoundRequest */
/** @typedef {(...args: unknown[]) => unknown} NextRound */
/** @typedef {{nextRound?: NextRound}} CombatProto */

/** The relay a player's round advance travels by. */
export const NEXT_ROUND_HANDLER = "libNextRound";

/**
 * What an actor-less combatant honestly has: no effects, no statuses. Frozen
 * and shared — core only reads from it.
 */
const NO_ACTOR = Object.freeze({
  hasEffect: () => undefined,
  statuses: Object.freeze(new Set()),
});

/** Combats already reported this session, so a broken fight warns once. */
const warned = new Set();

/**
 * Shadow `actor` on each combatant that has none, returning the undo. The class
 * getter is configurable, so deleting the own property restores it.
 * @param {RoundCombatant[]} combatants
 * @returns {() => void}
 */
function standIn(combatants) {
  for (const combatant of combatants) {
    Object.defineProperty(combatant, "actor", { value: NO_ACTOR, configurable: true });
  }
  return () => {
    for (const combatant of combatants) delete combatant.actor;
  };
}

/**
 * Why the GM's seat does not advance `combat` for a request, or null when it
 * does: `stale` when the combat has left the round or turn the request was
 * made on, `notYourTurn` when the requesting player owns no combatant up. A
 * request with no `requestUserId` is the Judge's own and is not turn-checked.
 * @param {{round: number | null, turn: number | null, combatant?: {players?: {id: string}[]} | null | undefined} | null} combat
 * @param {RoundRequest} request  The state the requester saw.
 * @param {string|null} [requestUserId]  The relayed sender, as `runRelayed` stamps it.
 * @returns {"noCombat"|"stale"|"notYourTurn"|null}
 */
export function roundRefusal(combat, { round, turn } = {}, requestUserId = null) {
  if (!combat) return "noCombat";
  if (combat.round !== round || combat.turn !== turn) return "stale";
  if (requestUserId && (combat.combatant?.players ?? []).every((u) => !(u.id === requestUserId))) return "notYourTurn";
  return null;
}

/** Combats whose relayed advance has not resolved: the round they will leave still reads current until it does. */
const advancing = new Set();

/**
 * The GM's half of the relay: advances the round when `roundRefusal` finds
 * nothing and no advance of that combat is in flight (else `stale`),
 * answering `{ok, round, turn}` or `{error}`.
 * @param {RoundRequest & {combatId?: string, requestUserId?: string | null}} [request]
 * @returns {Promise<{error: string} | {ok: true, round: number, turn: number | null}>}
 */
async function advanceForSeat({ combatId = "", round, turn, requestUserId = null } = {}) {
  const combat = game.combats.get(combatId) ?? null;
  const error = advancing.has(combatId) ? "stale" : roundRefusal(combat, { round, turn }, requestUserId);
  if (error || !combat) return { error: error ?? "noCombat" };
  advancing.add(combatId);
  try {
    await combat.nextRound();
  } finally {
    advancing.delete(combatId);
  }
  return { ok: true, round: combat.round, turn: combat.turn };
}

registerHandler(NEXT_ROUND_HANDLER, advanceForSeat);

/**
 * A player's half: the request, and a warning where the GM refused it as out of turn. Resolves to the combat, as core's does.
 * @param {RoundCombat} combat
 * @returns {Promise<RoundCombat>}
 */
async function relayNextRound(combat) {
  /** @type {unknown} */
  const answer = await executeAsGM(NEXT_ROUND_HANDLER, { combatId: combat.id, round: combat.round, turn: combat.turn });
  if (isRecord(answer) && answer["error"] === "notYourTurn") notifyGuidance("warn", game.i18n.localize("ACKS-LIB.combatRound.notYourTurn"));
  return combat;
}

/**
 * Whether a turn is a combatant with no actor behind it.
 * @param {RoundCombatant | null | undefined} turn
 * @returns {turn is RoundCombatant}
 */
function isOrphan(turn) {
  return turn !== null && turn !== undefined && !turn.actor;
}

/**
 * The seat's user, or null before one exists.
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * MIXED form: a player's call never reaches core, and libWrapper unregisters
 * a WRAPPER that skips the chain. On the GM's seat core decides the round,
 * and this only decides what it finds; `wrapped()` is deliberately called
 * without `await` — see the file header.
 * @this {RoundCombat}
 * @param {NextRound} wrapped
 * @param {...unknown} args
 * @returns {unknown}
 */
function onNextRound(wrapped, ...args) {
  if (!seatUser()?.isGM) return relayNextRound(this);
  const orphans = (this.turns ?? []).filter(isOrphan);
  if (!orphans.length) return wrapped(...args);

  if (!warned.has(this.id)) {
    warned.add(this.id);
    const names = orphans.map((c) => c.name ?? c.id).join(", ");
    console.warn(`${MODULE_ID} | combat ${this.id}: ${orphans.length} combatant(s) have no actor — ${names}. Rounds advance anyway; delete the rows to clear it.`);
  }

  const restore = standIn(orphans);
  try {
    return wrapped(...args);
  } finally {
    restore();
  }
}

/**
 * Core's config, read for the Combat document class, which is absent before the system sets it.
 * @returns {{Combat?: {documentClass?: {prototype?: CombatProto}}}}
 */
function combatConfig() {
  return CONFIG;
}

/**
 * Install at `ready`, when the combat class is final.
 *
 * Unconditional and settingless: this repairs a desync and a throw, and a
 * toggle for either would only be a toggle for the broken state.
 */
export function installCombatRoundPatch() {
  const proto = combatConfig().Combat?.documentClass?.prototype;
  if (typeof proto?.nextRound !== "function") {
    console.warn(`${MODULE_ID} | no Combat#nextRound to wrap; a player's round advance and an actor-less combatant go unguarded.`);
    return;
  }
  if (globalThis.libWrapper?.register) {
    globalThis.libWrapper.register(MODULE_ID, "CONFIG.Combat.documentClass.prototype.nextRound", onNextRound, "MIXED");
    return;
  }
  const original = proto.nextRound;
  /**
   * @this {RoundCombat}
   * @param {unknown[]} args
   * @returns {unknown}
   */
  proto.nextRound = function nextRound(...args) {
    return onNextRound.call(this, (...a) => original.apply(this, a), ...args);
  };
}
