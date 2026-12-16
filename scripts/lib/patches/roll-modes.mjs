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
export const ROLL_MODE_METHODS = Object.freeze(["rollReaction", "rollCheck", "rollHitDice", "rollBHR", "rollAppearing", "rollDamage"]);

/** WRAPPER form: core's roll, called synchronously inside the legacy vocabulary. */
function onRoll(wrapped, ...args) {
  return withLegacyRollModes(() => wrapped(...args));
}

/** Install at `ready`, when the system's Actor class is final. */
export function installRollModesPatch() {
  const proto = CONFIG.Actor?.documentClass?.prototype;
  for (const name of ROLL_MODE_METHODS) {
    if (typeof proto?.[name] !== "function") continue;
    try {
      if (globalThis.libWrapper?.register) {
        globalThis.libWrapper.register(MODULE_ID, `CONFIG.Actor.documentClass.prototype.${name}`, onRoll, "WRAPPER");
        continue;
      }
      const original = proto[name];
      proto[name] = function (...args) {
        return onRoll.call(this, (...inner) => original.apply(this, inner), ...args);
      };
    } catch (err) {
      console.error(`${MODULE_ID} | could not wrap ${name}; it keeps the system's own roll-mode reads`, err);
    }
  }
}
