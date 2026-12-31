// @ts-check
/**
 * How a trader's days in a market follow each other. Entering, assessing and
 * soliciting each take a dedicated activity's hours (RR pp. 372, 373, 375), and a
 * character has one such activity a day, so one trader's days run one after
 * another, and two traders' side by side.
 * Pure module; every time is in seconds.
 */

/** @typedef {{actorUuid: string, status: string, resolveTime: number}} Day */

/**
 * The clock a day is laid out on.
 * @typedef {object} Clock
 * @property {number} now
 * @property {number} day the calendar's day
 * @property {number} length how long the activity takes, a day at most
 * @property {(time: number) => number | null} dayOf the calendar day a time falls in
 */

/**
 * When a trader's next day of work ends. It starts now, or where the last one
 * they did not withdraw started today or is still going, a day after that start.
 * @param {Day[]} days
 * @param {Clock & {actorUuid: string}} o
 * @returns {number}
 */
export function nextDayEnd(days, { actorUuid, now, day, length, dayOf }) {
  const last = Math.max(...days.filter((d) => d.status !== "cancelled" && d.actorUuid === actorUuid).map((d) => d.resolveTime));
  const free = last === -Infinity || (last <= now && Number(dayOf(last - length)) < Number(dayOf(now)));
  return (free ? now : last - length + day) + length;
}

/**
 * Bring a trader's later days forward over one just withdrawn, each to the
 * soonest it can be worked and none to a later time. Changes the given rows.
 * @param {Day[]} days
 * @param {Day} withdrawn
 * @param {Clock} clock
 */
export function closeDayGap(days, withdrawn, clock) {
  const { actorUuid } = withdrawn;
  const later = days.filter((d) => d.status === "pending" && d.actorUuid === actorUuid && d.resolveTime > withdrawn.resolveTime).toSorted((a, b) => a.resolveTime - b.resolveTime);
  for (const d of later) d.resolveTime = Math.min(d.resolveTime, nextDayEnd(days.filter((other) => other !== d && other.resolveTime < d.resolveTime), { ...clock, actorUuid }));
}

/**
 * A venture's row this month, or undefined.
 * @template {{partyId: string, entrantUuid?: string, monthStartTime: number}} Row
 * @param {Row[]} ventures
 * @param {{partyId: string, entrantUuid?: string}} key
 * @param {number} monthStart
 * @returns {Row | undefined}
 */
export const visitOf = (ventures, key, monthStart) =>
  ventures.find((row) => row.partyId === key.partyId && (row.entrantUuid ?? "") === (key.entrantUuid ?? "") && row.monthStartTime === monthStart);
