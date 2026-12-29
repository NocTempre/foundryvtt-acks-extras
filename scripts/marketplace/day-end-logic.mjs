// @ts-check
/**
 * When a day's work ends, Foundry-free.
 *
 * The module gives a day's work (entering a market, assessing it, soliciting,
 * asking for cargo, a day of rumors, of searching, of selling spells) a whole
 * 24 hours, so an answer asked for in the morning comes the next morning.
 * Here a day's work ends with the working day: at sunset where the calendar
 * knows the sun, else after eight hours. A character still does one day's work
 * a day. With the clock's hold turned off, everything posted is over at once.
 *
 * `clock` is `{day, hour, dawn, sunsetAfter}`: the seconds in a day and an hour,
 * the second some calendar day begins at (0 unless given), and `sunsetAfter(t)`,
 * the first sunset later than `t` (absent, or null, where the calendar has no sun).
 */

/** The hours a day's work takes where nothing says when the sun sets. */
const WORK_HOURS = 8;

/** @typedef {{id: string, actorUuid: string, status?: string, kind?: string, postedTime?: number, resolveTime: number}} Day */
/** @typedef {{day: number, hour: number, dawn?: number, sunsetAfter?: ((t: number) => number|null)|null}} Clock */

const dayOf = (/** @type {any} */ t, /** @type {any} */ clock) => Math.floor((t - (clock.dawn ?? 0)) / clock.day);

/**
 * When the next day's work of one character ends.
 * @param {number[]} ends  when their other days' work ends or ended
 * @param {number} now
 * @param {Clock} clock
 */
export function workEnd(ends, now, clock) {
  const last = ends.length ? Math.max(...ends) : null;
  const sun = clock.sunsetAfter?.(now) ?? null;
  if (sun != null) {
    // The first sunset ahead whose day holds no other work of theirs.
    let end = sun;
    while (last != null && dayOf(end, clock) <= dayOf(last, clock)) {
      const next = clock.sunsetAfter?.(end);
      if (next == null || next <= end) return last + clock.day;
      end = next;
    }
    return end;
  }
  const work = WORK_HOURS * clock.hour;
  if (last == null) return now + work;
  const began = last - work;
  return (dayOf(began, clock) >= dayOf(now, clock) ? began + clock.day : now) + work;
}

const counts = (/** @type {any} */ row, /** @type {any} */ uuid) => row.actorUuid === uuid && row.status !== "cancelled";

/**
 * The market's posted days as they are to be written, each new one given the
 * end of its working day, and a character's later days brought forward over one
 * just withdrawn. Rows are changed in place.
 * @param {Day[]} before  the rows as they stand
 * @param {Day[]} after   the rows about to be written
 * @param {{now: number, clock: Clock, wait: boolean, others?: Day[]}} o  `wait` false where the clock holds nobody; `others` days kept in another list
 * @returns {boolean} whether any row changed
 */
export function stampDays(before, after, { now, clock, wait, others = [] }) {
  const was = new Map((before ?? []).map((r) => [r.id, r]));
  const pending = (/** @type {any} */ r) => (r.status ?? "pending") === "pending";
  const fresh = after.filter((r) => pending(r) && !was.has(r.id));
  let changed = false;
  const set = (/** @type {any} */ row, /** @type {any} */ end) => {
    if (row.resolveTime === end) return;
    row.resolveTime = end;
    changed = true;
  };
  if (!wait) {
    for (const r of fresh) set(r, now);
    return changed;
  }
  const withdrawn = after.filter((r) => r.status === "cancelled" && was.has(r.id) && was.get(r.id)?.status === "pending");
  // Work done in a time the clock has since gone back over holds nobody up.
  const held = (/** @type {any} */ uuid, /** @type {any} */ except) => [...after, ...others].filter((r) => counts(r, uuid) && !except.has(r.id) && !(Number(r.postedTime) > now)).map((r) => Number(r.resolveTime));
  for (const uuid of new Set(withdrawn.map((r) => r.actorUuid))) {
    const from = Math.min(...withdrawn.filter((r) => r.actorUuid === uuid).map((r) => Number(was.get(r.id)?.resolveTime)));
    const later = after.filter((r) => pending(r) && was.has(r.id) && r.actorUuid === uuid && Number(was.get(r.id)?.resolveTime) > from).sort((a, b) => Number(was.get(a.id)?.resolveTime) - Number(was.get(b.id)?.resolveTime));
    const open = new Set(later.map((r) => r.id));
    for (const r of later) {
      set(r, workEnd(held(uuid, open), now, clock));
      open.delete(r.id);
    }
  }
  const open = new Set(fresh.map((r) => r.id));
  for (const r of fresh) {
    set(r, workEnd(held(r.actorUuid, open), now, clock));
    open.delete(r.id);
  }
  return changed;
}

/**
 * The solicitations due now that the module would call lost: it reads the
 * month a day's work belongs to a whole day back from its end, so work posted
 * and finished on the first day of a month falls in the month before.
 * @param {Day[]} actions
 * @param {{now: number, day: number, monthOf: (t: number) => number}} o
 */
export function misfiledSolicits(actions, { now, day, monthOf }) {
  const month = monthOf(now);
  return (actions ?? []).filter((a) => a.kind === "solicit" && a.status === "pending" && Number(a.resolveTime) <= now && monthOf(Number(a.postedTime)) === month && monthOf(Number(a.resolveTime) - day) !== month);
}

/**
 * A month's price record moved by a number of steps: the die reads as if it had
 * rolled that much more, and what has moved the price since stays in it.
 */
export function shiftedPrice(/** @type {any} */ row, /** @type {any} */ steps, /** @type {any} */ stepCp) {
  const signed = (/** @type {any} */ n) => `${n >= 0 ? "+" : ""}${n}`;
  const detail = String(row.detail ?? "").replaceAll("−", "-").replace(/:\s*([+-]?\d+)\s*→\s*([+-]?\d+)\s*steps/u, (_m, roll, total) => `: ${Number(roll) + steps} → ${signed(Number(total) + steps)} steps`);
  return { ...row, priceCp: Math.max(stepCp, Number(row.priceCp) + steps * stepCp), detail };
}

/** The first sunset after `t`: `componentsOf(t)` reads the calendar, `sunsetOf(components)` the hour the sun sets that day. */
export function sunsetFinder(/** @type {any} */ { componentsOf, sunsetOf, hour, minute, day }) {
  return (/** @type {any} */ t) => {
    let at = t;
    for (let i = 0; i < 3; i++) {
      const c = componentsOf(at);
      const hours = Number(sunsetOf(c));
      if (!Number.isFinite(hours)) return null;
      const start = at - (c.hour * hour + c.minute * minute + (c.second ?? 0));
      const end = Math.round(start + hours * hour);
      if (end > t) return end;
      at = start + day + hour;
    }
    return null;
  };
}
