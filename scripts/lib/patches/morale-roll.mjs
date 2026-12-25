// @ts-check
/**
 * Core patch: an actor's morale roll, handed to whichever feature provides
 * the `morale-roll` contract (docs/lib/API.md).
 *
 * Core's `rollMorale` posts 2d6 plus the sheet's morale and a field for one
 * unnamed modifier. Every Morale button on a sheet — the system's, this
 * module's — ends in that method, so wrapping it is the one place a page that
 * names its modifiers can stand in for all of them. The wrapper decides who
 * answers: with no provider, the setting off, or the system's skip-dialog key
 * held, core's roll runs.
 *
 * This is the method's one wrapper, so what else reaches a morale roll rides
 * it. Core's roll runs inside `withMoraleConditions`, which holds the
 * creature's conditions on the score while core reads it; a provider's page
 * lists those conditions as rows of its own and is handed the bare score.
 *
 * A provider's page returns no Roll. Core's own callers discard the return,
 * and a caller that needs the Roll holds the skip key's path: `wrapped`.
 *
 * See docs/lib/DECISIONS.md, "One owner for the morale roll, and the page is
 * a provider's".
 */
import { withMoraleConditions } from "../status-effects.mjs";
import { withLegacyRollModes } from "../legacy-roll-modes.mjs";
import { installPageRoll } from "./page-roll.mjs";

/** Contract name a feature registers its morale page under. */
export const MORALE_ROLL_CONTRACT = "morale-roll";

/** World setting: whether a sheet's Morale and Reaction buttons go to the provider's page. */
export const SETTING_MORALE_PAGE = "moralePage";

/**
 * The system's own roll, with the creature's conditions held on its score.
 * @param {import("./page-roll.mjs").PageActor} actor
 * @param {() => unknown} roll
 * @returns {unknown}
 */
const withConditions = (actor, roll) => withMoraleConditions(actor, () => withLegacyRollModes(roll));

/** Install at `ready`, when the system's Actor class is final. */
export function installMoraleRollPatch() {
  installPageRoll({ method: "rollMorale", contract: MORALE_ROLL_CONTRACT, setting: SETTING_MORALE_PAGE, core: withConditions });
}
