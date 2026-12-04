/**
 * The range the acks system holds a loyalty or morale score to, read off its
 * data model, and the clamp that holds a computed score inside it.
 *
 * The bounds come from the system's schema field for an actor TYPE, not from
 * an actor, so they answer before a hireling exists. A side the field does
 * not bound, or a system that does not carry the field, is null, and the
 * score stays open on that side; no range is written here.
 */
import { citeOf } from "./tables.mjs";

/**
 * The `{min, max}` the system's data model for an actor `type` holds the field
 * at `path` (relative to `system`) to.
 * @param {string} type
 * @param {string} path
 * @returns {{min: number|null, max: number|null}}
 */
export function schemaBounds(type, path) {
  const field = globalThis.CONFIG?.Actor?.dataModels?.[type]?.schema?.getField?.(path);
  const bound = (n) => (Number.isFinite(n) ? n : null);
  return { min: bound(field?.min), max: bound(field?.max) };
}

/**
 * A number field's `min`/`max` options for `bounds`: only the sides that are
 * named, since a field reads `min: null` as a floor of zero. Spread it into a
 * `NumberField`'s options when the field's range is the system's.
 * @param {{min?: number|null, max?: number|null}} [bounds]
 * @returns {{min?: number, max?: number}}
 */
export function boundOptions(bounds) {
  const { min, max } = bounds ?? {};
  return { ...(Number.isFinite(min) ? { min } : {}), ...(Number.isFinite(max) ? { max } : {}) };
}

/** The range the system holds a hireling's loyalty score to, for an actor `type`. */
export const loyaltyBounds = (type) => schemaBounds(type, "retainer.loyalty");

/**
 * Where a hireling's loyalty figures are imported (`influence.loyaltyChanges`)
 * and the page that prints them.
 */
export const LOYALTY_FIGURES = Object.freeze({ docId: "influence", tableId: "loyaltyChanges", cite: "RR 166" });

/**
 * The page a blank loyalty points at: the one the Judge's import recorded for
 * the loyalty figures, else the page that prints them. A loyalty field with no
 * score shows nothing, and this is its tooltip.
 */
export const blankLoyaltyCite = () => citeOf(LOYALTY_FIGURES.docId, LOYALTY_FIGURES.tableId) ?? LOYALTY_FIGURES.cite;

/** The range the system holds a morale score to, for an actor `type`; a monster's differs from a character's. */
export const moraleBounds = (type) => schemaBounds(type, "details.morale");

/**
 * Round a loyalty or morale score and hold it to `bounds` (`loyaltyBounds`,
 * `moraleBounds`). A side the bounds do not name stays open.
 * @param {number} v
 * @param {{min?: number|null, max?: number|null}} [bounds]
 * @returns {number}
 */
export function clampScore(v, bounds) {
  const { min, max } = bounds ?? {};
  let score = Math.round(v);
  if (Number.isFinite(min)) score = Math.max(min, score);
  if (Number.isFinite(max)) score = Math.min(max, score);
  return score;
}
