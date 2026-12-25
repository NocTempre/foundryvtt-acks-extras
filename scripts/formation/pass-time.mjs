// @ts-check
/* global game */
/** Time passed for a party by another feature: the `party-roster` contract's `passTime` (docs/lib/API.md). */
import { passageSeconds } from "../lib/world-time.mjs";
import { getFormationForActor } from "./formation-model.mjs";

/** @typedef {(formation: Party, count: number, options: {reason: string}) => Promise<unknown>} Advance */
/** @typedef {{advanceRounds: Advance, advanceTurns: Advance}} Engine */
/** @typedef {{id: string, combat?: {active?: boolean} | null}} Party */

/** @type {(actorId: string) => Party | null} */
const partyOf = getFormationForActor;

/**
 * Pass time for the party an actor is in: rounds and turns on its dungeon
 * clock, hours and days as elapsed time with no throws. GM only.
 * @param {string} actorId
 * @param {{count: number, unit: import("../lib/world-time.mjs").SpanUnit}} span
 * @returns {Promise<{ok: boolean, reason?: string} | null>} null where no party holds the actor
 */
export async function passTime(actorId, span) {
  const party = partyOf(actorId);
  if (!party || !game.user.isGM) return null;
  if (party.combat?.active) return { ok: false, reason: "inCombat" };
  const { count, unit } = span;
  // Loaded late: a static edge would close a cycle through the turn engine.
  if (unit === "round" || unit === "turn") {
    const { advanceRounds, advanceTurns } = /** @type {Engine} */ (/** @type {unknown} */ (await import("./turn-engine.mjs")));
    await (unit === "round" ? advanceRounds(party, count, { reason: "action" }) : advanceTurns(party, count, { reason: "action" }));
    return { ok: true };
  }
  const { advanceJourneyClock } = await import("./journey.mjs");
  const passed = /** @type {{seconds: number}} */ (await advanceJourneyClock(party.id, passageSeconds(span)));
  return passed.seconds > 0 ? { ok: true } : null;
}
