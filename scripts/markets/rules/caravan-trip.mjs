// @ts-check
/**
 * A caravan's trip along a route, as arithmetic: the ground it crosses, what
 * each kind of ground lets it make in a day, where each day ends, and how far a
 * day goes (RR p. 272). It holds no printed figure: every pace is handed in.
 */

/**
 * @typedef {{ground: string, road: string, name?: string, depth?: number | null, current?: string, flow?: string}} Ground over water its name, its depth in feet, its current and whether that runs `on` with the way or `back` along it
 * @typedef {Ground & {key: string, miles: number}} Stretch one unbroken piece of the way, in the order it is crossed
 * @typedef {{key: string, ground?: string | null, road?: string | null, miles?: number | null, perDay?: number | null}} KindEdit what a hand typed over one kind of ground
 * @typedef {Stretch & {perDay: number | null, barred?: boolean}} Paced `barred` where a vehicle of the caravan cannot go without a road
 */

/** The key of a way over water, which has no ground. */
export const WATER = "water";

/** @type {(on: Ground) => string} one water is told from another by its name */
export const kindKey = ({ ground, road, name = "" }) => (ground === WATER ? `${WATER} ${name}`.trim() : `${ground} ${road}`);

/** @type {(...words: (string | undefined)[]) => string} */
const firstSaid = (...words) => words.find(Boolean) ?? "";

/** What two pieces of one water are together: as deep as the shallower, running as the first that says. */
const together = (/** @type {Ground} */ one, /** @type {Ground} */ two) => (one.ground !== WATER ? {} : {
  depth: one.depth == null || two.depth == null ? (one.depth ?? two.depth ?? null) : Math.min(one.depth, two.depth), current: firstSaid(one.current, two.current), flow: firstSaid(one.flow, two.flow),
});

/** A day's worth of walking left over that is no more than rounding. */
const EPSILON = 1e-6;

const TENTHS = 10;
/** @type {(n: number) => number} */
export const tenth = (n) => Math.round(n * TENTHS) / TENTHS;

/**
 * The pieces of a way from the ground read at even steps along it, their miles whole and adding up to the way's own.
 * @param {Ground[]} read
 * @param {number} miles
 * @returns {Stretch[]}
 */
export function stretchesOf(read, miles) {
  /** @type {(Ground & {key: string, from: number, to: number})[]} */
  const runs = [];
  for (const [at, on] of read.entries()) {
    const key = kindKey(on);
    const last = runs.at(-1);
    if (last?.key === key) Object.assign(last, together(last, on), { to: at + 1 });
    else runs.push({ ...on, key, from: at, to: at + 1 });
  }
  const mark = (/** @type {number} */ at) => (at === read.length ? miles : Math.round((at / read.length) * miles));
  return runs.map(({ from, to, ...on }) => ({ ...on, miles: mark(to) - mark(from) })).filter((stretch) => stretch.miles > 0);
}

/**
 * The pieces with what a hand typed over their kinds: the ground named anew, and the kind's miles shared out as they lay.
 * @param {Stretch[]} stretches
 * @param {KindEdit[]} edits
 * @returns {Stretch[]}
 */
export function editedStretches(stretches, edits) {
  const whole = new Map(kindsOf(stretches).map(({ key, miles }) => [key, miles]));
  return stretches.map((stretch) => {
    const edit = edits.find(({ key }) => key === stretch.key);
    const share = edit?.miles == null ? 1 : edit.miles / (whole.get(stretch.key) ?? 1);
    return { ...stretch, ground: edit?.ground ?? stretch.ground, road: edit?.road ?? stretch.road, miles: stretch.miles * share };
  }).filter(({ miles }) => miles > 0);
}

/**
 * Each kind of ground once, with all its miles, in the order first met.
 * @template {Stretch} T
 * @param {T[]} stretches
 * @returns {T[]}
 */
export function kindsOf(stretches) {
  /** @type {Map<string, T>} */
  const kinds = new Map();
  for (const stretch of stretches) {
    const held = kinds.get(stretch.key);
    kinds.set(stretch.key, { ...stretch, ...held, ...(held && together(held, stretch)), miles: (held?.miles ?? 0) + stretch.miles });
  }
  return [...kinds.values()];
}

/**
 * How many encounter throws each part of a way calls for: whole throws, which together are the whole way's.
 * @param {number[]} parts the miles of each part
 * @param {number | null} every the miles between two throws
 * @returns {number[]} empty where no figure says how often
 */
export function throwsShared(parts, every) {
  if (!every) return [];
  let miles = 0;
  let thrown = 0;
  return parts.map((part) => {
    miles += part;
    const share = Math.round(miles / every) - thrown;
    thrown += share;
    return share;
  });
}

/** @type {(stretches: {miles: number}[]) => number} */
export const wayMiles = (stretches) => stretches.reduce((sum, { miles }) => sum + miles, 0);

/**
 * How far along the way a day, or what is left of one, brings a caravan.
 * @param {Paced[]} stretches
 * @param {{done: number, share?: number}} from `done` the miles behind it, `share` the part of a day it still has
 * @returns {{miles: number, share: number, pieces: (Ground & {key: string, from: number, miles: number, perDay: number})[]}} `share` is what is left of the day at the way's end; the day stops at ground with no pace
 */
export function dayAhead(stretches, { done, share = 1 }) {
  const pieces = [];
  let [at, left] = [0, share];
  for (const { key, ground, road, miles, perDay } of stretches) {
    const from = Math.max(at, done);
    at += miles;
    if (at <= from + EPSILON) continue;
    if (!perDay || left <= EPSILON) break;
    const made = Math.min(at - from, left * perDay);
    pieces.push({ key, ground, road, from, miles: made, perDay });
    left -= made / perDay;
    if (made < at - from - EPSILON) break;
  }
  return { miles: pieces.reduce((sum, piece) => sum + piece.miles, 0), share: Math.max(0, left), pieces };
}

/** The most days laid out on a map: beyond them a way with next to no pace would never end. */
const MOST_DAYS = 200;

/**
 * Where each coming day ends, in miles along the way, the last one at its end.
 * @param {Paced[]} stretches
 * @param {{done: number, share?: number}} from
 * @returns {number[]}
 */
export function daysAhead(stretches, { done, share = 1 }) {
  const whole = wayMiles(stretches);
  const ends = [];
  let [at, left] = [done, share];
  while (at < whole - EPSILON && ends.length < MOST_DAYS) {
    const { miles } = dayAhead(stretches, { done: at, share: left });
    if (miles <= EPSILON) break;
    at += miles;
    left = 1;
    ends.push(Math.min(whole, at));
  }
  return ends;
}

/**
 * The days a way takes from end to end, or null where some of its ground has no pace.
 * @param {Paced[]} stretches
 * @returns {number | null}
 */
export function wayDays(stretches) {
  let days = 0;
  for (const { miles, perDay } of stretches) {
    if (!perDay) return null;
    days += miles / perDay;
  }
  return days;
}
