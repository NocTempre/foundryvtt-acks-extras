// @ts-check
/* global CONFIG, game */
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
import { MODULE_ID } from "../constants.mjs";
import * as services from "../services.mjs";
import { skipDialogFor } from "../roll-dialog.mjs";
import { withMoraleConditions } from "../status-effects.mjs";
import { withLegacyRollModes } from "../legacy-roll-modes.mjs";

/** Contract name a feature registers its morale page under. */
export const MORALE_ROLL_CONTRACT = "morale-roll";

/** World setting: whether a sheet's Morale button opens the provider's page. */
export const SETTING_MORALE_PAGE = "moralePage";

/** @typedef {{event?: object | null} & Record<string, unknown>} MoraleOptions what a sheet's Morale button passes to the roll */
/** @typedef {(options?: MoraleOptions | null) => unknown} RollMorale */
/** @typedef {Actor.Implementation & {rollMorale?: RollMorale}} MoraleActor */
/** @typedef {{open: (actor: MoraleActor, options: MoraleOptions | null) => unknown}} MoraleProvider */

/**
 * The world's setting store as this file reads it: the module's own keys are not in Foundry's setting types.
 * @returns {{get: (scope: string, key: string) => unknown}} the game's settings
 */
function settingStore() {
  return /** @type {{get: (scope: string, key: string) => unknown}} */ (/** @type {unknown} */ (game.settings));
}

/** @returns {boolean} whether the page switch is on; off where the setting cannot be read */
function pageEnabled() {
  try {
    return settingStore().get(MODULE_ID, SETTING_MORALE_PAGE) !== false;
  } catch {
    return false;
  }
}

/**
 * The provider of the morale page, or null where none is registered.
 * @returns {MoraleProvider | null}
 */
function moraleProvider() {
  const provider = services.get(MORALE_ROLL_CONTRACT);
  return typeof provider?.["open"] === "function" ? /** @type {MoraleProvider} */ (provider) : null;
}

/**
 * MIXED form: the provider's page replaces the roll, and everything that
 * declines it falls through to core's.
 * @this {MoraleActor}
 * @param {RollMorale} wrapped
 * @param {MoraleOptions | null} [options]
 * @returns {unknown}
 */
function onRollMorale(wrapped, options = {}) {
  /** @returns {unknown} */
  const core = () => withMoraleConditions(this, () => withLegacyRollModes(() => wrapped(options)));
  const provider = moraleProvider();
  if (!provider || !pageEnabled() || skipDialogFor(options?.event)) return core();
  try {
    return provider.open(this, options);
  } catch (error) {
    // A page that cannot open must not cost the table its roll.
    console.error(`${MODULE_ID} | the morale page failed to open; rolling the system's own`, error);
    return core();
  }
}

/**
 * Core's config, read for the Actor document class, which is absent before the system sets it.
 * @returns {{Actor?: {documentClass?: {prototype?: MoraleActor}}}}
 */
function actorConfig() {
  return CONFIG;
}

/** Install at `ready`, when the system's Actor class is final. */
export function installMoraleRollPatch() {
  const proto = actorConfig().Actor?.documentClass?.prototype;
  if (typeof proto?.rollMorale !== "function") {
    console.warn(`${MODULE_ID} | no Actor#rollMorale to wrap; morale rolls stay the system's own.`);
    return;
  }
  if (globalThis.libWrapper?.register) {
    globalThis.libWrapper.register(MODULE_ID, "CONFIG.Actor.documentClass.prototype.rollMorale", onRollMorale, "MIXED");
    return;
  }
  const original = proto.rollMorale;
  /**
   * @this {MoraleActor}
   * @param {MoraleOptions | null} [options]
   * @returns {unknown}
   */
  proto.rollMorale = function rollMorale(options) {
    return onRollMorale.call(this, (o) => original.call(this, o), options);
  };
}
