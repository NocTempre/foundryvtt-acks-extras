// @ts-check
/* global Hooks */
/**
 * The lines one kind of wall draws on a scene, joined into a network a walk
 * can be measured along: the roads (`roads.mjs`) and the water (`water.mjs`).
 */
import { joinSegments } from "../lib/wall-geometry.mjs";

/** @typedef {{c: number[]} & Record<string, unknown>} Line a drawn line, with what its caller hangs on it */
/** @typedef {import("../lib/wall-geometry.mjs").Graph<Line | Record<string, never>>} Network */
/** @typedef {{id?: string | null, grid?: {size?: number}}} DrawnScene */

/**
 * Every kind's networks, by scene id.
 * @type {Set<Map<string, Network>>}
 */
const kinds = new Set();

/** The least the tolerance is, in pixels. */
const LEAST_JOIN = 8;

/**
 * How close two ends must be to count as joined, in pixels: a DRAWING
 * tolerance, not a rule. Grows with the grid size, since a free hand is
 * further out on a large-scale map than a small one.
 * @param {DrawnScene | null | undefined} scene
 * @returns {number}
 */
export const joinTolerance = (scene) => Math.max(LEAST_JOIN, Math.round((scene?.grid?.size ?? 100) / 10));

/**
 * The network of one kind of line, built once for each scene and forgotten when any wall on it changes.
 * @param {(scene: DrawnScene) => Line[]} linesOf
 * @returns {(scene: DrawnScene | null | undefined) => Network}
 */
export function wallGraph(linesOf) {
  /** @type {Map<string, Network>} */
  const held = new Map();
  kinds.add(held);
  return (scene) => {
    if (!scene?.id) return joinSegments(/** @type {Line[]} */ ([]), joinTolerance(null));
    const graph = held.get(scene.id) ?? joinSegments(linesOf(scene), joinTolerance(scene));
    held.set(scene.id, graph);
    return graph;
  };
}

/**
 * Forget every kind's network of a scene, or of every scene.
 * @param {string | null} [sceneId]
 */
export function forgetWallGraphs(sceneId = null) {
  for (const held of kinds) {
    if (sceneId) held.delete(sceneId);
    else held.clear();
  }
}

/** Keep the networks current: keyed on the wall's own scene, since a Judge may edit one they are not looking at. */
export function registerWallGraphHooks() {
  for (const hook of /** @type {const} */ (["createWall", "updateWall", "deleteWall"])) {
    Hooks.on(hook, (/** @type {{parent?: {id?: string | null} | null}} */ wall) => {
      forgetWallGraphs(wall.parent?.id ?? null);
    });
  }
  // An import or a reset replaces a scene's walls wholesale, and the canvas is redrawn with no hook for each wall.
  Hooks.on("canvasReady", () => {
    forgetWallGraphs();
  });
}
