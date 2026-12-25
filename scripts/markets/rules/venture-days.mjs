// @ts-check
/**
 * How a trader's days in a market follow each other. Entering, assessing and
 * soliciting each take the whole of a character's day (RR pp. 372, 373, 375),
 * so one trader's days run one after another, and two traders' side by side.
 * Pure module; every time is in seconds.
 */

/** @typedef {{actorUuid: string, status: string, resolveTime: number}} Day */

/**
 * The trader's days still waiting, soonest first.
 * @param {Day[]} days
 * @param {string} actorUuid
 * @returns {Day[]}
 */
const waitingOf = (days, actorUuid) => days.filter((d) => d.status === "pending" && d.actorUuid === actorUuid).toSorted((a, b) => a.resolveTime - b.resolveTime);

/**
 * When a trader's next day ends: a day from now, or a day after the last of theirs still waiting.
 * @param {Day[]} days
 * @param {{actorUuid: string, now: number, day: number}} o
 * @returns {number}
 */
export function nextDayEnd(days, { actorUuid, now, day }) {
  return Math.max(now, waitingOf(days, actorUuid).at(-1)?.resolveTime ?? now) + day;
}

/**
 * Bring a trader's later days forward over one just withdrawn, none to end
 * sooner than a day from now. Changes the given rows.
 * @param {Day[]} days
 * @param {Day} withdrawn
 * @param {{now: number, day: number}} o
 */
export function closeDayGap(days, withdrawn, { now, day }) {
  let soonest = now;
  for (const d of waitingOf(days, withdrawn.actorUuid)) {
    if (d.resolveTime > withdrawn.resolveTime) d.resolveTime = Math.max(d.resolveTime - day, soonest + day);
    soonest = d.resolveTime;
  }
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
