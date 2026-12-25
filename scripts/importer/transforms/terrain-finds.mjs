// @ts-check
/**
 * What a terrain encounter's food, herbs, sight, way around, spoilage and rough
 * going are worth, and what country adds to a plague's roll (JJ pp. 63-66).
 *
 * A transform over the staging records the `encounters` extraction keeps
 * (`PRODUCES`). It reads no source: it registers their
 * figures as the one engine table `terrainFinds` of the `encounters` document,
 * beside the tables `encounters-binding.mjs` assembles. A figure the pages did
 * not give is left out, and the encounter card's board opens blank on it.
 */
/** The document the figures join; the same id the encounters binding writes. */
export const TERRAIN_FINDS_DOC_ID = "encounters";

/**
 * The engine table and the raw tables it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [TERRAIN_FINDS_DOC_ID]: { terrainFinds: ["foodFindProse", "restfulFindProse", "obstacleProse", "stoppageProse"] },
});

/** @typedef {{foodDice?: string, foodPounds?: number, foodPerDay?: number, spoilDice?: string, spoilPercent?: number, roughShare?: number, plagueWet?: number, plagueOpen?: number, vistaSight?: number, shroudSight?: number, herbDice?: string, herbTurnPounds?: number, challengeDice?: string, challengeHours?: number, hazardDice?: string, hazardHours?: number}} TerrainFinds */

/**
 * The engine table from the raw ones, or nothing.
 * @param {{foodFindProse?: TerrainFinds, restfulFindProse?: TerrainFinds, obstacleProse?: TerrainFinds, stoppageProse?: TerrainFinds}} [raw]
 * @returns {{terrainFinds?: TerrainFinds}}
 */
export function assembleTerrainFinds(raw = {}) {
  const finds = { ...raw.foodFindProse, ...raw.restfulFindProse, ...raw.obstacleProse, ...raw.stoppageProse };
  return Object.keys(finds).length > 0 ? { terrainFinds: finds } : {};
}
