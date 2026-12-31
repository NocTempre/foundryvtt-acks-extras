// @ts-check
/** Importing runtime: one map's walls, traced off its own page or joined out of its sections' (`../wall-join.mjs`). */
import { ontoPlan } from "../room-join.mjs";
import { isJoined, joinWalls } from "../wall-join.mjs";
import { pressSceneWalls } from "../region-press.mjs";
import { wallsOf } from "../transforms/region-scene.mjs";
import { wallsWithDoors } from "./door-types.mjs";
import { data } from "./state.mjs";

/** @typedef {import("../wall-join.mjs").Wall} Wall */
/** @typedef {{page: number, crop: object, grid: {centre: [number, number], box: {w: number, h: number}}, turn?: number, walls: unknown}} Plan */
/** @typedef {{bookId: string, id: string, extraction: Plan, onNeedsPdf?: () => void}} Press */

/** @type {(press: Press) => Promise<unknown>} */
const traced = (press) => pressSceneWalls(press);

/**
 * One map's walls as `pressSceneWalls` gives them. A joined plan takes its sections' walls, each door typed by its own
 * section; a section whose walls could not be had leaves the plan without any, since half a plan's walls mislead.
 * @param {Press} press
 * @returns {Promise<unknown>} the press's records
 */
export async function pressMapWalls(press) {
  const { bookId, id, extraction: plan } = press;
  const { walls: joined } = plan;
  if (!isJoined(joined)) return traced(press);
  const scenes = /** @type {Map<string, {scenes?: Record<string, {scene: Plan}>}>} */ (data.books).get(bookId)?.scenes ?? {};
  /** @type {Map<string, {walls: Wall[], section: Plan}>} */
  const laid = new Map();
  for (const { scene } of joined.parts) {
    const section = scenes[scene]?.scene;
    const own = section && wallsOf(/** @type {never} */ (await traced({ ...press, id: scene, extraction: section })), scene);
    if (!own) return [];
    laid.set(scene, { section, walls: /** @type {Wall[]} */ (await wallsWithDoors(own, section)) });
  }
  const value = joinWalls(joined, ({ scene, on }) => {
    const { walls, section } = /** @type {{walls: Wall[], section: Plan}} */ (laid.get(scene));
    return { walls, toPlan: ontoPlan(section, on, plan) };
  });
  return [{ source: bookId, entry: id, field: "walls", value, in: { page: plan.page, crop: plan.crop } }];
}
