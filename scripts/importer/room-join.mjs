// @ts-check
/** One plan's rooms and covers out of its sections' own: a joined plan is the same drawing, smaller, so what a section states lies on it by the two grids. */
import { inputPlacement } from "./scene-binding.mjs";
import { isJoined } from "./wall-join.mjs";
import { carryStrip, stripOf } from "../battlemap/map-cover-logic.mjs";

/** @typedef {{id: string, at: [number, number], storey?: number, outline?: number[][], holes?: number[][], lair?: boolean}} Room */
/** @typedef {{grid: {centre: [number, number], box: {w: number, h: number}}, turn?: number, places?: Room[], walls?: unknown, covers?: import("../battlemap/map-cover-logic.mjs").Cover[]}} Drawn */

/**
 * How a point of a section's page lies on the plan's, by the two grids.
 * @param {unknown} section
 * @param {[number, number]} on where the section's grid centre lies on the plan
 * @param {unknown} plan
 * @returns {(point: [number, number]) => [number, number]}
 */
export function ontoPlan(section, on, plan) {
  const { grid, turn } = /** @type {Drawn} */ (section);
  return inputPlacement({ grid, ...(turn && { turn }), anchor: { at: grid.centre, on } }, /** @type {Drawn} */ (plan)).toRef;
}

/**
 * A map as its rooms are laid: a joined plan's places with their sections' outlines, each on the storey the plan states
 * for it; any other map as it is.
 * @template T
 * @param {T} map an extraction
 * @param {(id: string) => unknown} sceneOf a section's extraction
 * @returns {T}
 */
export function withRooms(map, sceneOf) {
  const { walls, places = [] } = /** @type {Drawn} */ (map);
  if (!isJoined(walls)) return map;
  /** @type {Map<string, Partial<Room>>} */
  const drawn = new Map(walls.parts.flatMap(({ scene, on }) => {
    const section = /** @type {Drawn|null|undefined} */ (sceneOf(scene));
    if (!section) return [];
    const toPlan = ontoPlan(section, on, map);
    const lay = (/** @type {number[]} */ ring) => ring.flatMap((x, i) => (i % 2 ? [] : toPlan([x, ring[i + 1] ?? 0])));
    return (section.places ?? []).flatMap(({ id, outline, holes, lair }) => (outline ? [/** @type {const} */ ([id, { outline: outline.map(lay), ...(holes && { holes: holes.map(lay) }), ...(lair && { lair }) }])] : []));
  }));
  return { ...map, places: places.map((place) => ({ ...drawn.get(place.id), ...place })) };
}

/**
 * A map as its covers are drawn: a joined plan's sections' covers carried onto it, each secret under a number of its
 * own, and the plan's own laid last, over what those leave; any other map as it is.
 * @template T
 * @param {T} map an extraction
 * @param {(id: string) => unknown} sceneOf a section's extraction
 * @returns {T}
 */
export function withCovers(map, sceneOf) {
  const { walls, grid, covers: own = [] } = /** @type {Drawn} */ (map);
  if (!isJoined(walls)) return map;
  let last = Math.max(0, ...own.map(({ secret = 0 }) => secret));
  const carried = walls.parts.flatMap(({ scene, on }) => {
    const section = /** @type {Drawn|null|undefined} */ (sceneOf(scene));
    // A piece another map lends is drawn to the section's size, not the plan's.
    const covers = (section?.covers ?? []).filter(({ of }) => !of);
    if (!section || !covers.length) return [];
    const toPlan = ontoPlan(section, on, map);
    const past = last;
    last += Math.max(0, ...covers.map(({ secret = 0 }) => secret));
    return covers.map((cover) => ({ ...carryStrip(stripOf(cover), (x, y) => toPlan([x, y]), grid.box.w / section.grid.box.w), ...(cover.secret && { secret: past + cover.secret }) }));
  });
  return { ...map, ...((carried.length || own.length) && { covers: [...carried, ...own] }) };
}
