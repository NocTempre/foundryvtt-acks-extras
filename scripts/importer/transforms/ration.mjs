// @ts-check
/**
 * What a day's ration weighs and how much water it holds (RR p. 276), from the
 * staging record the `survival` extraction keeps to the engine table `ration`.
 * It reads no source, and a figure that was not read is left out.
 */
import { SIXTHS_PER_STONE } from "../../lib/figure-text.mjs";

/** The document the table joins. */
export const RATION_DOC_ID = "survival";

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({ [RATION_DOC_ID]: { ration: "rationProse" } });

/**
 * A share of a stone from its two printed figures, in the sixths an item's weight is kept in, or null.
 * @param {unknown} top
 * @param {unknown} under
 * @returns {number | null}
 */
const sixthsOf = (top, under) => (typeof top === "number" && typeof under === "number" && under > 0 ? Math.round((top * SIXTHS_PER_STONE * 1000) / under) / 1000 : null);

/**
 * The engine table from the raw one, left out where nothing was read.
 * @param {Record<string, unknown>} [raw]
 * @returns {{ration?: Record<string, number>}} `foodWeight6` and `waterWeight6` a day's weight in sixths of a stone, `waterGallons` a day's water
 */
export function assembleRation(raw = {}) {
  const { foodTop, foodUnder, waterTop, waterUnder, waterGallons } = /** @type {Record<string, unknown>} */ (raw["rationProse"] ?? {});
  /** @type {Record<string, number>} */
  const ration = {};
  const food = sixthsOf(foodTop, foodUnder);
  const water = sixthsOf(waterTop, waterUnder);
  if (food !== null) ration["foodWeight6"] = food;
  if (water !== null) ration["waterWeight6"] = water;
  if (typeof waterGallons === "number") ration["waterGallons"] = waterGallons;
  return Object.keys(ration).length > 0 ? { ration } : {};
}
