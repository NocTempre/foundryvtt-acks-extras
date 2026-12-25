// @ts-check
/**
 * How much each country shortens the distance a body is seen from (RR p. 273),
 * from the staging record the `encounters` extraction keeps to the engine table
 * `terrainSight`: a percent for each encounter terrain. It reads no source.
 */
/** The document the table joins; the same id the encounters binding writes. */
export const TERRAIN_SIGHT_DOC_ID = "encounters";

/** The encounter terrains each printed figure is given for. */
const COUNTRY = Object.freeze({
  dense: ["barrensRocky", "barrensTundra", "desertRocky", "desertSandy", "forestDeciduous", "forestTaiga", "hillsForested", "swampScrubby"],
  densest: ["mountainsForested", "swampForested", "jungle"],
});

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [TERRAIN_SIGHT_DOC_ID]: { terrainSight: "terrainSightProse" } });

/**
 * The engine table from the raw one, or nothing.
 * @param {{terrainSightProse?: {dense?: number, densest?: number}}} [raw]
 * @returns {{terrainSight?: Record<string, number>}}
 */
export function assembleTerrainSight(raw = {}) {
  /** @type {Record<string, number>} */
  const percents = {};
  for (const [figure, terrains] of Object.entries(COUNTRY)) {
    const percent = raw.terrainSightProse?.[/** @type {"dense" | "densest"} */ (figure)];
    if (typeof percent === "number") for (const terrain of terrains) percents[terrain] = percent;
  }
  return Object.keys(percents).length > 0 ? { terrainSight: percents } : {};
}
