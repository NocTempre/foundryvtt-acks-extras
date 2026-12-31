// @ts-check
/**
 * A way between two levels of one map. A stair is crossed without a question: each end draws the strip of its own level
 * that leads to the other, and the two lie side by side, so a token set down by one stands clear of the way back. A shaft
 * is a teleport between two boxes.
 */
import { cropsOf } from "./wall-storeys.mjs";

/** @typedef {{x0: number, x1: number, y0: number, y1: number}} Box */
/** @typedef {{bottom: number, top: number}} Span */
/** @typedef {{scene?: unknown, level?: unknown, box?: Box, band?: unknown}} End */
/** @typedef {{mode?: unknown, both?: unknown, confirm?: unknown, ends: End[]}} Link */
/** @typedef {{id: string, elevation?: {bottom?: number|null, top?: number|null}}} HeldLevel */
/** @typedef {{levels?: Iterable<HeldLevel>}} HeldScene */
/** @typedef {{mode: string, band?: number[], scene: HeldScene, level: number}} Slot */
/** @typedef {{toScene: (x: number, y: number) => [number, number]}} Frame */

/** The fewest numbers an outline is drawn with: three corners. */
const SMALLEST_BAND = 6;

/**
 * @param {unknown} band
 * @returns {band is number[]}
 */
function isBand(band) {
  return Array.isArray(band) && band.length >= SMALLEST_BAND && band.length % 2 === 0 && band.every((n) => Number.isFinite(n));
}

/** @type {(scene: HeldScene) => HeldLevel[]} A map's levels, the lowest first. */
const levelsOf = (scene) => [...(scene.levels ?? [])].sort((a, b) => (a.elevation?.bottom ?? 0) - (b.elevation?.bottom ?? 0));

/** @type {(link: unknown) => boolean} */
const isStair = (link) => /** @type {Link|undefined} */ (link)?.mode === "stair";

/** @type {(link: unknown) => boolean} Whether a link joins two levels of one map: a stair, or a teleport between them. */
function joinsLevels(link) {
  const { mode, ends: [a, b, ...more] = [] } = /** @type {Partial<Link>} */ (link);
  return mode === "stair" || (mode === "teleport" && !more.length && a?.scene === b?.scene && (Number(a?.level) || 0) !== (Number(b?.level) || 0));
}

/**
 * A link end's box in page points: its own, or the bounds of a stair end's `band`.
 * @param {unknown} end
 * @returns {Box|undefined}
 */
export function linkEndBox(end) {
  const { band, box } = /** @type {End} */ (end);
  if (!isBand(band)) return box;
  const [xs, ys] = [0, 1].map((side) => band.filter((_, i) => i % 2 === side));
  return { x0: Math.min(...xs ?? []), x1: Math.max(...xs ?? []), y0: Math.min(...ys ?? []), y1: Math.max(...ys ?? []) };
}

/**
 * Whether a way between levels cannot be laid yet: a map in the world was taken out before it had the levels it joins.
 * @type {(link: unknown, ends: unknown) => boolean}
 */
export const stairWaits = (link, ends) => joinsLevels(link)
  && /** @type {{scene: HeldScene, level: number}[]} */ (ends).some(({ scene, level }) => level >= levelsOf(scene).length);

/**
 * The ends a link's Regions stand on. A stair has its two strips, and on the level each leads to the same outline again,
 * a `landing` with no way of its own, since core keeps a token's place only between two Regions of one outline. A shaft
 * has its two boxes, or the first alone where it is one way, and a landing on the box each leads to.
 * @template {{end: object, level: number}} T
 * @param {unknown} link
 * @param {T[]} ends
 * @returns {{end: T, mode: string, to: number[]}[]} `to` are places in the list
 */
export function linkFeet(link, ends) {
  const mode = String(/** @type {Link} */ (link).mode);
  const every = ends.map((_, i) => i);
  if (!joinsLevels(link)) return ends.map((end, i) => ({ end, mode, to: every.filter((k) => k !== i) }));
  if (!isStair(link)) {
    const ways = /** @type {Link} */ (link).both === false ? ends.slice(0, 1) : ends;
    return [
      ...ways.map((end, i) => ({ end, mode, to: [ways.length + i] })),
      ...ways.map((end, i) => ({ end: ends[1 - i] ?? end, mode: "landing", to: [] })),
    ];
  }
  return [
    ...ends.map((end, i) => ({ end, mode, to: [ends.length + i] })),
    ...ends.map((end, i) => ({ end: { ...end, level: ends[1 - i]?.level ?? end.level }, mode: "landing", to: [] })),
  ];
}

/**
 * What a stair's or a landing's Region takes beside any other link end's: a stair's outline in scene pixels, and its level's own span. A
 * landing spans its level's floor alone, since core fits an arriving token's head under the top of the Region it lands
 * in, and one from above would stand in the air. Nothing for another link.
 * @param {unknown} end the link pass's slot
 * @param {unknown} placed the frame the map's picture is placed by
 * @returns {{band?: number[], elevation?: Span}}
 */
export function stairRegion(end, placed) {
  const { mode, band, scene, level } = /** @type {Slot} */ (end);
  if (!["stair", "landing"].includes(mode)) return {};
  const { toScene } = /** @type {Frame} */ (placed);
  const outline = isBand(band) ? { band: band.flatMap((x, i) => (i % 2 ? [] : toScene(x, band[i + 1] ?? 0).map((n) => Math.round(n)))) } : {};
  const { bottom, top } = levelsOf(scene)[level]?.elevation ?? {};
  return { ...outline, ...(Number.isFinite(bottom) && Number.isFinite(top) ? { elevation: { bottom: Number(bottom), top: Number(mode === "landing" ? bottom : top) } } : {}) };
}

/** @type {(link: Link, sceneOf: (id: unknown) => unknown) => string[]} What is wrong with the two levels a stair joins. */
function joinProblems({ ends }, sceneOf) {
  const [a, b] = ends;
  if (ends.length !== 2 || a?.scene !== b?.scene || a?.level === undefined || b?.level === undefined || a.level === b.level) {
    return ["a stair joins two different levels of one scene"];
  }
  const plan = sceneOf(a.scene);
  const [from, to] = plan ? [cropsOf(plan)[Number(a.level)], cropsOf(plan)[Number(b.level)]] : [];
  return from && to && (from.x !== to.x || from.y !== to.y) ? ["a stair joins levels read off one drawing"] : [];
}

/**
 * What is wrong with a stair row, beside what is wrong with any link's ends.
 * @param {unknown} row the row's `link`
 * @param {(id: unknown) => unknown} sceneOf the extraction a scene id names
 * @returns {string[]}
 */
export function stairProblems(row, sceneOf) {
  const link = /** @type {Link} */ (row);
  if (!isStair(link)) return link.ends.some(({ band }) => band !== undefined) ? ["an end's band is a stair's alone"] : [];
  if (link.ends.some(({ band }) => !isBand(band))) return ["each end of a stair has its band, [x, y, x, y, ...] of three corners or more"];
  const out = link.confirm === undefined && link.both === undefined ? [] : ["a stair is crossed both ways and never asks"];
  if (link.ends.some((end) => end.box)) out.push("a stair's ends have no box beside its band");
  return [...out, ...joinProblems(link, sceneOf)];
}
