// @ts-check
/**
 * Which actors are places of ours: a location, or goods left on the ground.
 */
import { MODULE_ID } from "./constants.mjs";

/** The location actor sub-type. Named here, not imported, to keep lib edge-free. */
export const LOCATION_TYPE = `${MODULE_ID}.location`;

/** Is this actor our location sub-type? */
export const isLocation = (/** @type {*} */ doc) => doc?.documentName === "Actor" && doc?.type === LOCATION_TYPE;

/** The flag key, under `flags.acks-extras`, that marks a location as a ground pile. */
export const GROUND_FLAG = "ground";

/**
 * Is this actor a GROUND PILE — the location a character's container and its
 * contents are set down into (`location/ground.mjs`, the one writer)? A pile is
 * a place that holds goods and has a token, but it is not a point of interest:
 * `location/here.mjs` leaves it out of the places a map offers. Read here, on
 * the `isDeployed` precedent, so lib readers can tell one without the feature.
 */
export const isGroundPile = (/** @type {*} */ doc) => isLocation(doc) && Boolean(doc?.getFlag?.(MODULE_ID, GROUND_FLAG));

/** `flags.acks-extras.marketClass` on a place: the market class its urban families derive, stored by `market-class.mjs` and read by `LocationData.marketClass`. */
export const FLAG_MARKET_CLASS = "marketClass";

/**
 * `scene.flags.acks-extras.location` — the uuid of the place a scene IS.
 * The scene holds the link; the location mirrors it in `system.sceneUuid` so
 * its sheet need not scan every scene.
 * See docs/location/DECISIONS.md, "A location is a PLACE, and a market is an option on one (2026-08-02)".
 */
export const SCENE_LINK_FLAG = "location";

/**
 * `scene.flags.acks-extras.scenePart` — the number of a scene that is one of
 * several of the same place (an inset beside the place's own map). Such a scene
 * keeps its `SCENE_LINK_FLAG`, so a party standing on it is at the place, and
 * is never the place's mirror: nothing here writes `system.sceneUuid` for it,
 * and nothing clears the one the place's own map set.
 */
export const SCENE_PART_FLAG = "scenePart";
