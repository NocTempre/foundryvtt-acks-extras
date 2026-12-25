// @ts-check
/**
 * Core patch: a creature's reaction roll, handed to whichever feature provides
 * the `reaction-roll` contract (docs/lib/API.md). The system's roll adds
 * nothing for who speaks and holds no unmodified 2 or 12 (RR p. 286), so it
 * stands in only where the page declines.
 */
import { withLegacyRollModes } from "../legacy-roll-modes.mjs";
import { SETTING_MORALE_PAGE } from "./morale-roll.mjs";
import { installPageRoll } from "./page-roll.mjs";

/** Contract name a feature registers its reaction page under. */
export const REACTION_ROLL_CONTRACT = "reaction-roll";

/** Install at `ready`, when the system's Actor class is final. */
export function installReactionRollPatch() {
  installPageRoll({ method: "rollReaction", contract: REACTION_ROLL_CONTRACT, setting: SETTING_MORALE_PAGE, core: (_actor, roll) => withLegacyRollModes(roll) });
}
