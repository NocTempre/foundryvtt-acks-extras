// @ts-check
/**
 * How much deeper than a vessel's draft a river must be for it to pass safely
 * (RR p. 331), from the staging record the `voyages` extraction keeps to the
 * engine table `river`, beside the tables `voyages-binding.mjs` assembles.
 * It reads no source.
 */

/** The document the figure joins. */
export const RIVER_DOC_ID = "voyages";

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [RIVER_DOC_ID]: { river: "riverProse" } });

/**
 * The engine table from the raw one, or nothing.
 * @param {{riverProse?: {safeFeet?: unknown}}} [raw]
 * @returns {{river?: {safeFeet: number}}}
 */
export function assembleRiver(raw = {}) {
  const feet = raw.riverProse?.safeFeet;
  return typeof feet === "number" && feet > 0 ? { river: { safeFeet: feet } } : {};
}
