// @ts-check
/**
 * What the ground says of being in a lair: whoever is met, listed or put down on
 * a map or a region of it is in their lair, is not, or throws their own lair chance.
 * The maps are read by the feature that owns encounter zones, which registers its
 * readers here, so the mark (`in-lair.mjs`) can ask without importing a feature.
 */
import { automationOn } from "./automations.mjs";

/** @typedef {"" | "in" | "out" | "roll"} LairSays "" where nothing is stated */
/** @typedef {{scene: Scene, point: {x: number, y: number}, elevation?: number, level?: string | undefined}} Spot */

/** What a map or a region may state, blank left out. */
export const LAIR_SAYS = Object.freeze(/** @type {const} */ (["in", "out", "roll"]));

/**
 * A stored value as a statement.
 * @param {unknown} held
 * @returns {LairSays}
 */
export const lairSays = (held) => LAIR_SAYS.find((key) => key === held) ?? "";

/** @type {{at: (spot: Spot) => LairSays, ofPlace: (place: unknown) => LairSays}} */
const readers = { at: () => "", ofPlace: () => "" };

/** Register the readers of the maps. Called once, at `ready`. */
export function readLairGround(/** @type {typeof readers} */ given) {
  Object.assign(readers, given);
}

const on = () => automationOn("automateLairGround");

/** What the ground at a spot states. */
export const lairAt = (/** @type {Spot} */ spot) => (on() ? readers.at(spot) : "");

/** What the ground a place is drawn on states. */
export const lairOfPlace = (/** @type {unknown} */ place) => (on() ? readers.ofPlace(place) : "");
