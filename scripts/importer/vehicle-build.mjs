// @ts-check
/**
 * How each row of the land vehicle table is built, from its entry's
 * `meta.rows`: what carries it and the kind of cover it gives, in grid order.
 */
import { cookbookEntry } from "./importing/state.mjs";

/** @typedef {{carriage?: string, cover?: {kind: string}}} VehicleBuild the vehicle's own fields */

/**
 * @param {string} id the entry's cookbook id
 * @returns {VehicleBuild[]}
 */
export function buildsOf(id) {
  const found = /** @type {{entry?: {meta?: {rows?: {carriage?: string, cover?: string}[]}}} | null} */ (cookbookEntry(id));
  return (found?.entry?.meta?.rows ?? []).map(({ carriage, cover }) => ({ ...(carriage ? { carriage } : {}), ...(cover ? { cover: { kind: cover } } : {}) }));
}
