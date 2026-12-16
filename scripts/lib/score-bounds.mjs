// @ts-check
/**
 * The range the acks system holds a loyalty or morale score to, read off its
 * data model, and the clamp that holds a computed score inside it.
 *
 * The bounds come from the system's schema field for an actor TYPE, not from
 * an actor, so they answer before a hireling exists. A side the field does
 * not bound, or a system that does not carry the field, is null, and the
 * score stays open on that side; no range is written here.
 */
import { isRecord } from "./sheet-rows.mjs";
import { citeOf } from "./tables.mjs";

/**
 * The part of `CONFIG` read here: each actor type's data model and the schema field it answers for a path.
 * @typedef {{Actor?: {dataModels?: Record<string, {schema?: {getField?: (path: string) => object | undefined}} | undefined>}}} ModelConfig
 */

/**
 * `CONFIG` where Foundry has defined it, else undefined (offline tooling imports this file).
 * @returns {ModelConfig | undefined}
 */
function modelConfig() {
  return typeof CONFIG === "undefined" ? undefined : CONFIG;
}

/**
 * Whether a bound is a finite number.
 * @param {unknown} n
 * @returns {n is number}
 */
const isBound = (n) => typeof n === "number" && Number.isFinite(n);

/**
 * The `{min, max}` the system's data model for an actor `type` holds the field
 * at `path` (relative to `system`) to.
 * @param {string | null | undefined} type
 * @param {string} path
 * @returns {{min: number|null, max: number|null}}
 */
export function schemaBounds(type, path) {
  const model = type == null ? undefined : modelConfig()?.Actor?.dataModels?.[type];
  const field = model?.schema?.getField?.(path);
  const { min, max } = isRecord(field) ? field : { min: null, max: null };
  return { min: isBound(min) ? min : null, max: isBound(max) ? max : null };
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
  return { ...(isBound(min) ? { min } : {}), ...(isBound(max) ? { max } : {}) };
}

/**
 * The range the system holds a hireling's loyalty score to, for an actor `type`.
 * @param {string | null | undefined} type
 */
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

/**
 * The range the system holds a morale score to, for an actor `type`; a monster's differs from a character's.
 * @param {string | null | undefined} type
 */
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
  if (isBound(min)) score = Math.max(min, score);
  if (isBound(max)) score = Math.min(max, score);
  return score;
}
