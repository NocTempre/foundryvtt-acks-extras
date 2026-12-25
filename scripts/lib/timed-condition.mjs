// @ts-check
/* global game, Roll */
/**
 * A condition written on a creature for a rolled length of time: the length in
 * seconds of any unit the rules count in, and the record that ends with it.
 */
import { roundSeconds, turnSeconds } from "./time-unit.mjs";
import { spanSeconds } from "./world-time.mjs";
import { conditionRecordData, fightTurnLife } from "./item-run-logic.mjs";
import { statusEffectData } from "./held-condition.mjs";

/** @typedef {{status: string, lasts: string, unit: string}} TimedState A condition and the dice and unit of how long it lasts; blank dice stand until lifted. */
/** @typedef {{combatId: string, combatantId: string}} InFight */

/**
 * A count of rounds, turns, hours or days in seconds, or null for anything else.
 * @param {number} count
 * @param {string} unit
 * @returns {number|null}
 */
export function lengthSeconds(count, unit) {
  if (!Number.isFinite(count)) return null;
  if (unit === "round") return count * roundSeconds();
  if (unit === "turn") return count * turnSeconds();
  return spanSeconds(count, unit);
}

/**
 * A count or dice rolled, null for a blank or a formula Foundry refuses.
 * @param {string} formula
 * @returns {Promise<number|null>}
 */
export async function rolledCount(formula) {
  if (!formula || !Roll.validate(formula)) return null;
  const { total } = await new Roll(formula).evaluate();
  return typeof total === "number" && Number.isFinite(total) ? total : null;
}

/**
 * The effect data of a condition that starts now, its length rolled here, with
 * the condition's name and the count rolled for its card.
 * @param {{state: TimedState, itemUuid?: string, rowKey: string, fight?: InFight|null}} opts
 * @returns {Promise<{data: object, name: string, count: number|null}>}
 */
export async function timedConditionData({ state, itemUuid = "", rowKey, fight = null }) {
  const now = game.time.worldTime;
  const statusData = await statusEffectData(state.status);
  const count = await rolledCount(state.lasts);
  const seconds = count === null ? null : lengthSeconds(count, state.unit);
  const dueAt = seconds === null ? null : now + seconds;
  const turnLife = dueAt !== null && fight ? fightTurnLife({ dueAt, now, roundSeconds: roundSeconds(), ...fight }) : null;
  const life = dueAt === null ? {} : { dueAt, ...(turnLife ? { turnLife } : {}) };
  /** @type {unknown} */
  const data = conditionRecordData({ statusData, source: itemUuid || null, activationId: "", rowKey, life });
  return { data: /** @type {object} */ (data), name: statusData.name, count };
}
