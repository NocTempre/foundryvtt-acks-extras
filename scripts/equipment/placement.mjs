/**
 * Putting a carried item at a place on the body — what a drop on one of the
 * character sheet's places means, and what an imported sheet's gear line
 * means. One answer, so the two never disagree about where a torch or a
 * shield ends up.
 */
import { MODULE_ID, ITEM_FLAGS } from "./constants.mjs";
import { ITEM_TYPE, SLOT, HAND_SLOTS } from "../lib/vocab.mjs";
import { isEquippable } from "../lib/item-model.mjs";
import { unset } from "../lib/util.mjs";
import { drawChange, prepareTorch, readiedWeaponData, sheatheChange, wearChange } from "./actions.mjs";
import { containedIn, takeOut } from "./containers.mjs";
import { blockingViolations } from "./enforce.mjs";
import { getLoadout } from "./loadout.mjs";
import { rowsSettled } from "./weapon-rows.mjs";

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
  if (readiesTorch(item, slot)) {
    if (containedIn(item)) await takeOut(item);
    await prepareTorch(actor, item, { draw: true });
    return true;
  }
  const change = placeChange(item, slot);
  if (!change) return false;
  if (change["system.equipped"]) await rowsSettled();
  await item.update(change);
  return true;
}

/** @type {(item: Item.Stored, slot: string) => boolean} Is putting this at the slot readying one torch off a stack? */
const readiesTorch = (item, slot) => !isEquippable(item) && HAND_PLACES.includes(slot) && Boolean(readiedWeaponData(item));

/** @type {(item: Item.Stored, slot: string) => Record<string, unknown> | null} The one change that puts an item at a slot, or null where it cannot be worn there. */
function placeChange(item, slot) {
  if (item.type === ITEM_TYPE.weapon) {
    if (!HAND_PLACES.includes(slot)) return sheatheChange(item, slot);
    return drawChange(slot === SLOT.offHand ? "off" : slot === SLOT.mainHand ? "main" : null);
  }
  if (isEquippable(item)) return { "system.equipped": true };
  const worn = wearChange(item, slot);
  return worn && containedIn(item) ? { ...worn, [`flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINED_IN}`]: unset() } : worn;
}

/**
 * Put several carried items at their places in one write, as `placeItem` puts
 * each. The equip limit weighs one item of a write at a time, against what was
 * worn before it, so the whole is weighed first: where it breaks a limit, and
 * for a torch, each goes by itself in order. An item that cannot be worn at
 * its place stays as it is.
 * @param {Actor.Stored} actor
 * @param {{item: Item.Stored, slot: string}[]} places
 */
export async function placeItems(actor, places) {
  await rowsSettled();
  const torches = places.filter(({ item, slot }) => readiesTorch(item, slot));
  /** @type {Map<string, Record<string, unknown>>} */
  const changes = new Map();
  for (const { item, slot } of places) {
    const change = readiesTorch(item, slot) ? null : placeChange(item, slot);
    if (change) changes.set(item.id, { ...changes.get(item.id), ...change });
  }
  const drawn = [...changes].flatMap(([id, change]) => ("system.equipped" in change ? [/** @type {const} */ ([id, change["system.equipped"] === true])] : []));
  const together = !(/** @type {(loadout: unknown, actor: unknown) => unknown[]} */ (blockingViolations)(getLoadout(actor, { overrides: new Map(drawn) }), actor)).length;
  if (together && changes.size) await actor.updateEmbeddedDocuments("Item", [...changes].map(([_id, change]) => ({ _id, ...change })));
  for (const { item, slot } of together ? torches : places) await placeItem(actor, item, slot);
}
