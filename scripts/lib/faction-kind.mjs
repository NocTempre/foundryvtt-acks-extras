// @ts-check
/**
 * The actor sub-type of a faction.
 */
import { MODULE_ID } from "./constants.mjs";

/** The faction actor sub-type this feature adds to the system. */
export const FACTION_TYPE = `${MODULE_ID}.faction`;

/** Is this seat a Judge's, who alone reads and writes a hidden row? */
export const isJudge = () => Boolean(game.user?.isGM);

/** Every faction in the world. Compendium factions are not consulted. */
export function allFactions() {
  return (game.actors ?? []).filter((a) => /** @type {*} */ (a.type) === FACTION_TYPE);
}
