// @ts-check
/**
 * What a place's fires decide, on plain data: whether it is open, whether a
 * throw burns it, which encounter table its town reads, and when it is rebuilt.
 */
import { FIRE } from "./fields.mjs";

/** @typedef {import("./fields.mjs").Fire} Fire */

/**
 * Whether the place burns or is being rebuilt.
 * @param {Pick<Fire, "state">} fire
 */
export const isDown = ({ state }) => state !== FIRE.standing;

/**
 * Whether a party coming back calls for a throw here.
 * @param {Pick<Fire, "state" | "due" | "roll" | "on">} fire
 */
export const mayCatch = (fire) => !isDown(fire) && !fire.due && Boolean(fire.roll) && fire.on !== null;

/**
 * Whether a throw burns the place; none does where no figure is given.
 * @param {number} total
 * @param {number | null} on
 */
export const catches = (total, on) => on !== null && total >= on;

/**
 * The encounter table due in the place of the one named: the other of a pair
 * while its place's state calls for it, else the table itself.
 * @param {string} uuid
 * @param {Pick<Fire, "state" | "beforeUuid" | "afterUuid">[]} fires
 * @returns {string}
 */
export function dueTable(uuid, fires) {
  const pair = fires.find(({ beforeUuid, afterUuid }) => beforeUuid && afterUuid && [beforeUuid, afterUuid].includes(uuid));
  if (!uuid || !pair) return uuid;
  return isDown(pair) ? pair.afterUuid : pair.beforeUuid;
}

/**
 * When a rebuilding that starts now ends; null where no length is given.
 * @param {number} now
 * @param {number | null} weeks
 * @param {number} perWeek the seconds of a week
 */
export const opensAt = (now, weeks, perWeek) => (weeks === null ? null : now + weeks * perWeek);

/**
 * Whether a rebuilding is over.
 * @param {Pick<Fire, "state" | "until">} fire
 * @param {number} now
 */
export const isRebuilt = ({ state, until }, now) => state === FIRE.rebuilding && until !== null && until <= now;
