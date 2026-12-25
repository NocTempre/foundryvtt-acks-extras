// @ts-check
/* global Hooks, foundry, game */
/**
 * A magic item's power that works while the item is worn: put on, the item casts
 * the power's spell on its wearer with no end; taken off, lost or destroyed, it
 * takes what that cast left away. The seat that wrote the change does both, so
 * one client acts and it owns the wearer.
 */
import { MODULE_ID } from "./constants.mjs";
import { POWER_ACTIVATION, powersOf } from "./item-power.mjs";
import { castPower, leftBy } from "./item-power-use.mjs";
import { powerReady } from "./item-spell.mjs";
import { FLAG_GEAR } from "../lib/constants.mjs";
import { isWorn } from "../lib/item-model.mjs";

/** What wearing an item spends. */
const nothing = () => Promise.resolve(true);

/**
 * Bring what a worn power leaves on the bearer into line with whether the item is worn.
 * @param {Item.Stored} item
 * @param {boolean} worn
 */
async function matchWorn(item, worn) {
  const actor = item.parent;
  // An actor in a compendium wears nothing: a cast there would look its spell up on a document that is not held.
  if (!actor?.isOwner || actor.pack) return;
  for (const power of powersOf(item).filter((p) => p.activation === POWER_ACTIVATION.worn)) {
    const left = leftBy(item, power);
    if (worn && !left.length) {
      await powerReady(power);
      await castPower(item, power, nothing, { skipDialog: true });
    } else if (!worn && left.length) await actor.deleteEmbeddedDocuments("ActiveEffect", left);
  }
}

/** Register worn powers, at `init`. */
export function registerWornPowers() {
  /** @type {(item: Item.Implementation, worn: boolean, userId: string) => void} */
  const match = (item, worn, userId) => {
    if (userId !== game.user.id) return;
    matchWorn(/** @type {Item.Stored} */ (item), worn).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a worn item's power was not matched`, error);
    });
  };
  Hooks.on("createItem", (item, _options, userId) => {
    match(item, isWorn(item), userId);
  });
  Hooks.on("deleteItem", (item, _options, userId) => {
    match(item, false, userId);
  });
  Hooks.on("updateItem", (item, changes, _options, userId) => {
    const at = (/** @type {string} */ path) => foundry.utils.hasProperty(changes, path);
    if (at("system.equipped") || at(`flags.${MODULE_ID}.${FLAG_GEAR}.wornAt`)) match(item, isWorn(item), userId);
  });
}
