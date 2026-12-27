// @ts-check
/**
 * A market whose class changes inside a month, as plain data: which of its
 * people stay when the month is rolled again at the new class, and how many of
 * the new count they already are (RR 162: the count belongs to the town).
 */

/** @typedef {{segment: string, status: string, quantity?: number, monthLong?: boolean, privateToUuid?: string, highlightFor?: string, foundBy?: string, availableFromTime?: number, networkFor?: string, refusals?: unknown[]}} Head */
/** @typedef {{marketClass?: number | null, rolledTime?: number | null}} Roll */

/**
 * Whether the month on file was rolled at another class than the market has now. A roll that kept no class, or a market with none, says nothing.
 * @param {Roll[]} rolls
 * @param {number | null} marketClass
 * @returns {boolean}
 */
export const classMoved = (rolls, marketClass) => marketClass !== null && rolls.some((roll) => typeof roll.marketClass === "number" && roll.marketClass !== marketClass);

/**
 * Whether a person outlasts the roll at a new class: somebody hired them, was refused by them, or found or placed them here.
 * @param {Head} head
 * @returns {boolean}
 */
export const staysOn = ({ status, refusals, monthLong, privateToUuid, highlightFor }) =>
  !["pending", "available"].includes(status) || [refusals?.length, monthLong, privateToUuid, highlightFor].some(Boolean);

/**
 * The people who stayed and are of a segment's count. One the Judge placed came on top of the count.
 * @param {Head[]} stayed
 * @param {string} segment
 * @param {string} [employerUuid] whose own finds beyond the town's count are asked for
 * @returns {Head[]}
 */
export const alreadyOf = (stayed, segment, employerUuid = "") =>
  stayed.filter((head) => head.segment === segment && (head.networkFor ?? "") === employerUuid && !(head.monthLong && !head.foundBy && !head.highlightFor));

/**
 * How many people rows stand for.
 * @param {Head[]} heads
 * @returns {number}
 */
export const headsOf = (heads) => heads.reduce((sum, { quantity }) => sum + (quantity ?? 1), 0);

/**
 * Who is still to come in each week once the people who stayed are taken off the week each arrived in. More than a week holds come off the weeks after it, then off the earliest.
 * @param {number[]} weeks how many arrive in each
 * @param {number[]} starts when each begins
 * @param {Head[]} already
 * @returns {number[]}
 */
export function stillToCome(weeks, starts, already) {
  const left = [...weeks];
  for (const head of already) {
    const from = Math.max(0, starts.findLastIndex((start) => start <= (head.availableFromTime ?? 0)));
    let over = headsOf([head]);
    for (const at of [...left.keys()].sort((a, b) => Number(a < from) - Number(b < from) || a - b)) {
      const off = Math.min(left[at] ?? 0, over);
      left[at] = (left[at] ?? 0) - off;
      over -= off;
    }
  }
  return left;
}
