// @ts-check
/**
 * The ground a vehicle's speed is read by.
 */

/**
 * Ground: the STRUCTURAL half only — which terrains exist, which of them
 * refuse wheels without a road, which turn to mud under rain (`mudProne`),
 * and each one's label. What each terrain is WORTH is printed, and arrives
 * through the `travel` registered tables from the reader's own book; absent
 * tables read as ×1 and say so.
 */
export const TERRAIN = Object.freeze({
  grassland: { label: "ACKS-VEHICLES.terrain.grassland", mudProne: true },
  scrubland: { label: "ACKS-VEHICLES.terrain.scrubland", mudProne: true },
  barrens: { label: "ACKS-VEHICLES.terrain.barrens" },
  desert: { label: "ACKS-VEHICLES.terrain.desert", wheelsNeedRoad: true },
  hills: { label: "ACKS-VEHICLES.terrain.hills" },
  forest: { label: "ACKS-VEHICLES.terrain.forest", wheelsNeedRoad: true },
  jungle: { label: "ACKS-VEHICLES.terrain.jungle" },
  mountains: { label: "ACKS-VEHICLES.terrain.mountains", wheelsNeedRoad: true },
  swamp: { label: "ACKS-VEHICLES.terrain.swamp", wheelsNeedRoad: true },
  mud: { label: "ACKS-VEHICLES.terrain.mud" },
  snow: { label: "ACKS-VEHICLES.terrain.snow" },
});
