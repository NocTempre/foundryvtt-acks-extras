// @ts-check
/**
 * What marks a party, its token and a trap on a map, and the printed figures of the formation document.
 */
import { MODULE_ID } from "./constants.mjs";
import { optTable } from "./tables.mjs";

/** Flag on the party TokenDocument / party Actor pointing back at a formation. */
export const FLAG_FORMATION_ID = "formationId";

/** The dedicated party actor sub-type (`party-actor.mjs`). */
export const PARTY_TYPE = `${MODULE_ID}.party`;

/** The registered document this feature's printed figures arrive in. */
export const FORMATION_DOC = "formation";

/**
 * One printed figure, or null when nothing is registered — the same shape
 * `flight.mjs` and `foraging.mjs` read.
 */
export const formationValue = (/** @type {string} */ key) => optTable(FORMATION_DOC, key);

/** The Trap Zone RegionBehavior sub-type. Named here for the same reason. */
export const TRAP_ZONE_TYPE = `${MODULE_ID}.trapZone`;
