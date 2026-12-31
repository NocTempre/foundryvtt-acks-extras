// @ts-check
/**
 * Whether equipping one of a stack takes it off the stack first.
 */
import { isEquippable, canDivide } from "./item-model.mjs";
import { quantityOf } from "./storage-logic.mjs";

/**
 * Is this pending write an equip that must take one off its stack first? A row
 * held by an actor, core-equippable and resting, going to equipped, that
 * `canDivide` accepts (two or more, nothing stored inside it), where the write
 * does not touch the count itself: `takeOneToEquip`'s own write carries
 * quantity 1, so it is never diverted again.
 * @param {Item.Stored} item the row about to be updated
 * @param {object} changes the pending update, expanded
 */
export function divertsEquip(item, changes) {
  if (item?.parent?.documentName !== "Actor" || !isEquippable(item) || /** @type {*} */ (item.system).equipped) return false;
  if (foundry.utils.getProperty(changes, "system.equipped") !== true) return false;
  const q = quantityOf(item);
  if (!q || foundry.utils.hasProperty(changes, q.path)) return false;
  return canDivide(item);
}
