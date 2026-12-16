// @ts-check
/* global CONFIG */
/**
 * Core patch: the system's reaction, ability-check, hit-dice, bonus-to-hit,
 * appearing and damage rolls ask for their roll mode in the legacy vocabulary
 * without reading Foundry's deprecated accessors.
 *
 * These methods end in the system's dice roll (a dialog, or a roll posted at
 * once) and have no other owner here, so each is wrapped once and its call into
 * core runs inside `withLegacyRollModes` (`lib/legacy-roll-modes.mjs`). The
 * saving throw, morale, loyalty and adventuring throws carry the same wrap in the
 * wrappers that already own those methods, and so does an item's
 * `rollFormula` (`abilities/roll-wrap.mjs`).
 *
 * Remove when the system reads `CONFIG.ChatMessage.modes` and
 * `core.messageMode`; see `lib/legacy-roll-modes.mjs`.
 */
import { MODULE_ID } from "../constants.mjs";
import { withLegacyRollModes } from "../legacy-roll-modes.mjs";

/** The actor methods wrapped here; one that the system lacks is skipped. */
export const ROLL_MODE_METHODS = Object.freeze(/** @type {const} */ (["rollReaction", "rollCheck", "rollHitDice", "rollBHR", "rollAppearing", "rollDamage"]));

/** @typedef {{register: (owner: string, path: string, wrapper: (...args: never[]) => unknown, kind: "MIXED" | "WRAPPER") => unknown}} LibWrapper */
/** @typedef {(...args: unknown[]) => unknown} RollMethod */
/** @typedef {Actor & {[K in (typeof ROLL_MODE_METHODS)[number]]?: RollMethod}} RollActor */

/**
 * The libWrapper API, or undefined where the module is not active.
 * @returns {LibWrapper | undefined}
 */
function libWrapperApi() {
  return /** @type {{libWrapper?: LibWrapper}} */ (globalThis).libWrapper;
}

/**
 * Core's config, read for the Actor document class, which is absent before the system sets it.
 * @returns {{Actor?: {documentClass?: {prototype?: Actor}}}}
 */
function actorConfig() {
  return CONFIG;
}

/**
 * WRAPPER form: core's roll, called synchronously inside the legacy vocabulary.
 * @param {RollMethod} wrapped
 * @param {...unknown} args
 * @returns {unknown}
 */
function onRoll(wrapped, ...args) {
  return withLegacyRollModes(() => wrapped(...args));
}

/** Install at `ready`, when the system's Actor class is final. */
export function installRollModesPatch() {
  const proto = /** @type {RollActor | undefined} */ (actorConfig().Actor?.documentClass?.prototype);
  for (const name of ROLL_MODE_METHODS) {
    if (typeof proto?.[name] !== "function") continue;
    try {
      const lib = libWrapperApi();
      if (lib?.register) {
        lib.register(MODULE_ID, `CONFIG.Actor.documentClass.prototype.${name}`, onRoll, "WRAPPER");
        continue;
      }
      const original = proto[name];
      /**
       * @this {RollActor}
       * @param {...unknown} args
       * @returns {unknown}
       */
      proto[name] = function wrappedRoll(...args) {
        return onRoll.call(this, (...inner) => original.apply(this, inner), ...args);
      };
    } catch (error) {
      console.error(`${MODULE_ID} | could not wrap ${name}; it keeps the system's own roll-mode reads`, error);
    }
  }
}
