// @ts-check
/* global CONFIG */
/**
 * A creature's five save targets as its sheet stores them and as core's schema
 * opens them: what `saveTargetWrites` asks for beside the rows.
 */
import { SAVE_KEYS } from "../lib/frame-model.mjs";

/** @typedef {{saves?: Record<string, {value?: number}|undefined>}} SavesHeld */
/** @typedef {{type: string, system: unknown, _source?: {system?: unknown}}} SavingActor */

/**
 * The five stored save targets by key (what a submit writes back, never an effect's result).
 * @param {SavingActor} actor
 * @returns {Record<string, number>}
 */
export function storedSaves(actor) {
  const { saves } = /** @type {SavesHeld} */ (actor._source?.system ?? actor.system);
  return /** @type {Record<string, number>} */ (Object.fromEntries(SAVE_KEYS.map((key) => [key, saves?.[key]?.value])));
}

/**
 * The schema's initial figure for each save target: core's row for a creature nothing was written to.
 * @param {SavingActor} actor
 * @returns {Record<string, number>}
 */
export function saveInitials(actor) {
  const models = /** @type {Record<string, {schema?: {getField: (path: string) => {initial?: number | (() => number)}|undefined}}|undefined>} */ (/** @type {unknown} */ (CONFIG.Actor.dataModels));
  const schema = models[actor.type]?.schema;
  return /** @type {Record<string, number>} */ (Object.fromEntries(SAVE_KEYS.map((key) => {
    const initial = schema?.getField(`saves.${key}.value`)?.initial;
    return [key, typeof initial === "function" ? initial() : initial];
  })));
}
