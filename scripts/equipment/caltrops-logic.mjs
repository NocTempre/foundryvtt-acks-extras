// @ts-check
/**
 * The way through caltrops, worked out from plain data (RR p. 157): which
 * strewn squares a move enters, at what speed it enters them, and the throws
 * it owes. Every printed figure is passed in. Foundry-free.
 */
import { segmentTouchesRect } from "../lib/wall-geometry.mjs";

/** @typedef {"safe" | "combat" | "running"} CaltropsSpeed */

/** @typedef {{key: string, bags: number, elevation: number}} StrewnCell  A grid square with caltrops on it; `key` is its offset's. */

/** @typedef {Parameters<typeof segmentTouchesRect>[1]} Area */

/** @typedef {{area: Area, bags: number, elevation: number}} StrewnArea  Caltrops on a scene with no grid. */

/** @typedef {{x: number, y: number, elevation: number, cells: string[], onGround: boolean}} Step  Where a token stood on its way: its centre and the squares it covered. */

/** @typedef {{square: number, bags: number, again: boolean, modifier: number, target: number | null}} CaltropsThrow */

/** Whether goods are caltrops, by name: the module writes no mark on them. */
const CALTROPS_PATTERN = /\bcaltrops?\b/iu;

/** @type {(name: string) => boolean} */
export const isCaltrops = (name) => CALTROPS_PATTERN.test(name);

/**
 * The bags on each strewn square a way enters, in order. The square it starts
 * on is not entered, and one it leaves and comes back to is entered again.
 * @param {Step[]} way
 * @param {StrewnCell[]} strewn
 * @returns {number[]}
 */
export function cellsEntered(way, strewn) {
  return way.flatMap((step, i) => {
    const from = way[i - 1];
    if (!from || !step.onGround) return [];
    const fresh = new Set(step.cells.filter((key) => !from.cells.includes(key) || !from.onGround));
    return strewn.filter(({ key, elevation }) => fresh.has(key) && elevation === step.elevation).map(({ bags }) => bags);
  });
}

/**
 * `cellsEntered` where no grid is laid: an area is entered as the body's
 * footprint reaches it.
 * @param {Step[]} way
 * @param {StrewnArea[]} strewn
 * @param {{w: number, h: number}} body  the footprint in pixels
 * @returns {number[]}
 */
export function areasEntered(way, strewn, body) {
  const reached = strewn.map(({ area }) => ({ minX: area.minX - body.w / 2, minY: area.minY - body.h / 2, maxX: area.maxX + body.w / 2, maxY: area.maxY + body.h / 2 }));
  return way.flatMap((step, i) => {
    const from = way[i - 1];
    if (!from || !step.onGround) return [];
    return strewn.flatMap(({ bags, elevation }, n) => {
      const rect = /** @type {Area} */ (reached[n]);
      const wasIn = from.onGround && segmentTouchesRect([from.x, from.y, from.x, from.y], rect);
      return !wasIn && elevation === step.elevation && segmentTouchesRect([from.x, from.y, step.x, step.y], rect) ? [bags] : [];
    });
  });
}

/**
 * The speed a turn's movement counts as. Null where the combat speed is not known.
 * @param {{total: number, combat: number | null, safeShare: number | null, isRunning: boolean}} turn  in feet
 * @returns {CaltropsSpeed | null}
 */
export function speedOver({ total, combat, safeShare, isRunning }) {
  if (isRunning) return "running";
  if (combat === null) return null;
  if (total > combat) return "running";
  return safeShare !== null && total <= combat * safeShare ? "safe" : "combat";
}

/**
 * The throws a way through caltrops asks, in order: each square's own, as many
 * times as the creature throws for one, worse for each bag past the first.
 * @param {number[]} entered  the bags on each square entered
 * @param {{target: number | null, extraBag: number | null, times: number}} figures
 * @returns {CaltropsThrow[]}
 */
export function throwsOwed(entered, { target, extraBag, times }) {
  return entered.flatMap((bags, i) => Array.from({ length: times }, (_, n) => ({ square: i + 1, bags, again: n > 0, modifier: (bags - 1) * (extraBag ?? 0), target })));
}
