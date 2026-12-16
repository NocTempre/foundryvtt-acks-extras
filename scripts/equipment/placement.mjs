/**
 * Putting a carried item at a place on the body — what a drop on one of the
 * character sheet's places means, and what an imported sheet's gear line
 * means. One answer, so the two never disagree about where a torch or a
 * shield ends up.
 */
import { ITEM_TYPE, SLOT, HAND_SLOTS } from "../lib/vocab.mjs";
import { isEquippable } from "../lib/item-model.mjs";
import { drawInto, prepareTorch, readiedWeaponData, sheatheAt, wearItem } from "./actions.mjs";
import { containedIn, takeOut } from "./containers.mjs";

/** The places a thing is HELD at, where a torch stack readies one into hand. */
export const HAND_PLACES = HAND_SLOTS;

/**
 * Put `item` at `slot`, taking it out of any container first. A weapon put in a
 * hand is drawn into it (by name; the spanning row is a plain draw), and put
 * anywhere else is hung there undrawn (`sheatheAt`); other gear core can equip
 * is equipped, a torch stack put in a hand readies one torch there, and
 * anything else is worn at the slot. Core-equippable gear leaves its container
 * in the equip write itself (`unstowOnUse`), so a stack of it keeps the rest
 * where they were while one is taken out.
 * @param {Actor.Stored} actor the item's owner
 * @param {Item.Stored} item an item `actor` carries
 * @param {string} slot a WEAR_SLOTS key
 * @returns {Promise<boolean>} false when the item cannot be worn there (nothing
 *   is written); the caller says so
 */
export async function placeItem(actor, item, slot) {
  if (containedIn(item) && !isEquippable(item)) await takeOut(item);
  if (item.type === ITEM_TYPE.weapon) {
    if (!HAND_PLACES.includes(slot)) return sheatheAt(item, slot);
    await drawInto(item, slot === SLOT.offHand ? "off" : slot === SLOT.mainHand ? "main" : null);
    return true;
  }
  if (isEquippable(item)) {
    await item.update({ "system.equipped": true });
    return true;
  }
  if (readiedWeaponData(item) && HAND_PLACES.includes(slot)) {
    await prepareTorch(actor, item, { draw: true });
    return true;
  }
  return Boolean(await wearItem(item, slot));
}
