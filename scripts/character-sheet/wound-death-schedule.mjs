/**
 * The death-save clock of a recorded wound whose cell states one every period
 * (RR pp. 518-528), as plain data and Foundry-free: how the printed period is
 * read, what is kept in `flags["acks-extras"].woundDeath` on the wound's
 * effect, and which saves have fallen due. `wound-death.mjs` is the Foundry half
 * that posts the cards and writes the flag.
 *
 * The state is `{posted, set, from}`:
 * - `posted` counts the periods whose save has been posted, or passed while the
 *   wound was suppressed or the character dead (neither owes one, and none is
 *   owed on the return), so the next save is number `posted + 1`;
 * - `from` is the world time the wound's death-save mechanic was applied to it
 *   (`applyRow`), null where it was written with the wound. The periods are
 *   counted from the later of that and the date the wound was recorded, so a
 *   mechanic applied late owes no periods from before it;
 * - `set` is the Judge's own date for one save, `{n, at, was}`: it replaces the
 *   derived date of save `n` until that save resolves (`clearSet`), `was` being
 *   the derived date it replaced. A `set` for any other `n` governs nothing.
 *
 * Save `n` falls due `n` periods after the wound was recorded, counted by the
 * calendar (`span`, which answers null where the clock keeps none, so no date
 * and no card). The period's unit is a word of the calendar; its count and
 * word are read from the stored cell and none is printed here.
 */
import { MODULE_ID } from "../lib/constants.mjs";

/** The flag under `flags["acks-extras"]` on a wound's effect that holds its death-save clock. */
export const WOUND_DEATH_FLAG = "woundDeath";

/** Most saves a single pass posts, so a clock dragged years forward is caught up over a few steps and not in one burst. */
export const PASS_LIMIT = 24;

/** The unit words of the calendar a period may be stated in. */
const UNITS = Object.freeze(["hour", "day", "week", "month", "year"]);

const finite = (n) => (n === null || n === undefined || n === "" ? null : Number.isFinite(Number(n)) ? Number(n) : null);

/**
 * A printed period read as `{count, unit}`: one word of `UNITS`, singular or
 * plural, after an optional whole count. Anything else (a word the calendar has
 * no unit for, a phrase) reads null, and the wound's death save stays a label.
 * @param {string} every the cell's stored text for the period
 * @returns {{count: number, unit: string}|null}
 */
export function periodOf(every) {
  const m = String(every ?? "").trim().toLowerCase().match(/^(?:(\d+)\s+)?([a-z]+?)s?$/);
  const count = m?.[1] === undefined ? 1 : Number(m[1]);
  return m && UNITS.includes(m[2]) && Number.isInteger(count) && count > 0 ? { count, unit: m[2] } : null;
}

/**
 * A stored clock read as a whole state: every field present, a malformed one
 * dropped.
 * @param {object|null|undefined} raw the flag's value
 * @returns {{posted: number, set: {n: number, at: number, was: number|null}|null, from: number|null}}
 */
export function readClock(raw) {
  const posted = finite(raw?.posted);
  const n = finite(raw?.set?.n);
  const at = finite(raw?.set?.at);
  return {
    posted: posted !== null && posted >= 0 ? Math.floor(posted) : 0,
    set: n !== null && n >= 1 && at !== null ? { n: Math.floor(n), at, was: finite(raw.set.was) } : null,
    from: finite(raw?.from),
  };
}

/** The world time save `n` falls due by the calendar alone, null where there is none. */
export function derivedDue({ base, period, n, span }) {
  const start = finite(base);
  const length = period && n >= 1 ? span(period.count * n, period.unit) : null;
  return start === null || length === null || !Number.isFinite(length) ? null : Math.floor(start + length);
}

/**
 * The save next due: its number, the date the calendar derives, the date in
 * force (the Judge's where one is set for it) and whether that is the Judge's.
 * Null where there is no date to give.
 * @param {{base: number|null, period: {count: number, unit: string}|null, state: ReturnType<typeof readClock>, span: (count: number, unit: string) => number|null}} p
 * @returns {{n: number, derived: number, at: number, set: boolean}|null}
 */
export function nextDue({ base, period, state, span }) {
  const n = state.posted + 1;
  const derived = derivedDue({ base, period, n, span });
  if (derived === null) return null;
  const set = state.set?.n === n ? state.set : null;
  return { n, derived, at: set ? set.at : derived, set: !!set };
}

/**
 * The saves whose date has come and whose card is not posted, in order, at most
 * `PASS_LIMIT`: the first at the Judge's date where one is set for it, each
 * after at the date the calendar derives.
 * @param {{base: number|null, period: object|null, state: ReturnType<typeof readClock>, now: number, span: Function}} p
 * @returns {{n: number, at: number}[]}
 */
export function dueNow({ base, period, state, now, span }) {
  const out = [];
  const first = nextDue({ base, period, state, span });
  if (!first || first.at > now) return out;
  out.push({ n: first.n, at: first.at });
  for (let n = first.n + 1; out.length < PASS_LIMIT; n++) {
    const at = derivedDue({ base, period, n, span });
    if (at === null || at > now) break;
    out.push({ n, at });
  }
  return out;
}

/**
 * The world time the periods are counted from: the later of the date the wound
 * was recorded and the date its death-save mechanic was applied; whichever is
 * held where only one is, null where neither is.
 * @param {number|null|undefined} recorded the effect's start time
 * @param {number|null|undefined} applied the clock's `from`
 * @returns {number|null}
 */
export function clockBase(recorded, applied) {
  const held = [finite(recorded), finite(applied)].filter((t) => t !== null);
  return held.length ? Math.max(...held) : null;
}

/**
 * How many periods have passed by `now` counting from the start, the count a
 * suppressed wound's or a dead character's clock is moved to so it owes none of them. Zero where there
 * is no date.
 */
export function periodsPassed({ base, period, now, span }) {
  let n = 0;
  while (n < 100000) {
    const at = derivedDue({ base, period, n: n + 1, span });
    if (at === null || at > now) break;
    n += 1;
  }
  return n;
}

/**
 * The update paths that move a clock from one state to another, `base` being
 * the path of the flag; `gone` is the value an update deletes a key with.
 * @param {string} base
 * @param {ReturnType<typeof readClock>} prev
 * @param {ReturnType<typeof readClock>} next
 * @param {*} gone
 */
export function clockUpdate(base, prev, next, gone = null) {
  const out = {};
  if (next.posted !== prev.posted) out[`${base}.posted`] = next.posted;
  if (JSON.stringify(next.set) !== JSON.stringify(prev.set)) out[`${base}.set`] = next.set ?? gone;
  return out;
}

/** The state with the Judge's date for save `n` cleared, because that save resolved; unchanged where it is not the one set. */
export const clearSet = (state, n) => (state.set?.n === Number(n) ? { ...state, set: null } : state);

/** The flag path a wound's clock is written at, relative to its effect. */
export const clockPath = `flags.${MODULE_ID}.${WOUND_DEATH_FLAG}`;
