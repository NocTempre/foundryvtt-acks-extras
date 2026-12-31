// @ts-check
/**
 * Which hours of sleep count toward a caster's castings (RR p. 179): so many hours of restful sleep bring them back, and
 * no more than so many count in any day's length. Foundry-free; the hours arrive from the import, and times are world seconds.
 */

/** @typedef {{from: number, to: number}} Span */
/** @typedef {{need: number, day: number}} SleepRule the seconds of sleep that bring castings back, and a day's length in seconds */

/** The step sleep is weighed in, in seconds: ten minutes. */
const STEP = 600;

/**
 * How much of the spans falls in a stretch, in seconds.
 * @param {Span[]} spans
 * @param {number} from
 * @param {number} to
 */
const within = (spans, from, to) => spans.reduce((sum, span) => sum + Math.max(0, Math.min(span.to, to) - Math.max(span.from, from)), 0);

/** What of a night is counted, and when the castings came back in it. */
/** @typedef {{counted: Span[], restoredAt: number | null, toward: number}} Slept `toward` is what has been slept toward the next return, in seconds */

/**
 * Weigh new sleep against what a body slept before.
 * @param {{counted: Span[], restoredAt: number | null}} before the sleep already counted, and when castings last came back
 * @param {Span[]} slept the new sleep, oldest first
 * @param {SleepRule} rule
 * @returns {Slept} `restoredAt` null where the new sleep brought nothing back
 */
export function weighSleep({ counted, restoredAt }, slept, { need, day }) {
  const all = counted.map((span) => ({ ...span }));
  let since = restoredAt ?? -Infinity;
  /** @type {number | null} */
  let back = null;
  for (const { from, to } of slept) {
    for (let at = from; at < to; at += STEP) {
      const end = Math.min(at + STEP, to);
      if (within(all, end - day, at) + (end - at) > need) continue;
      const last = all.at(-1);
      if (last?.to === at) last.to = end;
      else all.push({ from: at, to: end });
      if (within(all, Math.max(since, end - day), end) >= need) {
        since = end;
        back = end;
      }
    }
  }
  const now = slept.at(-1)?.to ?? all.at(-1)?.to ?? 0;
  return { counted: all.filter((span) => span.to > now - day), restoredAt: back, toward: within(all, Math.max(since, now - day), now) };
}

/**
 * The first moment from which unbroken sleep brings the castings back with none of it wasted.
 * @param {{counted: Span[], restoredAt: number | null}} before
 * @param {number} now
 * @param {SleepRule} rule
 * @returns {{at: number, sleep: number}} when to lie down, and how long to sleep from then
 */
export function sleepCountsFrom(before, now, rule) {
  for (let at = now; at < now + rule.day; at += STEP) {
    const { toward } = weighSleep(before, [{ from: at, to: at }], rule);
    const sleep = Math.max(STEP, rule.need - toward);
    if (weighSleep(before, [{ from: at, to: at + sleep }], rule).restoredAt !== null) return { at, sleep };
  }
  return { at: now + rule.day, sleep: rule.need };
}
