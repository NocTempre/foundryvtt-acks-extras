/* global foundry */
/**
 * Splitting one item out of a stack to equip it, and putting it back.
 *
 * A stack cannot be worn — forty-two coins are not "in hand", three flasks of
 * oil are not all drawn at once. Two shapes of stack, two ways to take one:
 *
 * - A stack of what core cannot equip (a flask, a torch, a garment) SPLITS on
 *   the EQP cell: one item leaves the bundle as its own document, flagged with
 *   the stack it came from, and is worn in the slot the stack declares. What
 *   leaves is one unit, or one stated bundle's units where the row states a
 *   bundle (a quiver's arrows); a row of one bundle or fewer is worn whole
 *   instead. Clicking again restacks it: when it is still the bundle's own
 *   thing, the split document is deleted and the bundle's count rises by what it
 *   held; one edited while worn is taken off and stays beside the bundle.
 * - A stack of what core equips (a weapon, a suit of armour) is divided at the
 *   equip write itself (`divertsEquip`, `takeOneToEquip`): the row that was
 *   clicked keeps its id and ends up equipped holding one, the rest stay a
 *   resting row beside it, and unequipping folds them back (`foldIntoRest`).
 *
 * Nothing is lost either way: the other row is made before the stack is
 * reduced, and the stack's own quantity is the only count that moves.
 *
 * The equip hook returns before a divide lands, and a fold lands after the
 * unequip that asked for it. A write that would be judged against the row
 * during either is held until the holder's queue has finished it
 * (`holdsWrite`, `afterTurn`).
 */
import { MODULE_ID } from "../constants.mjs";
import { inGoodsTurn } from "../../lib/goods-turn.mjs";
import { setWorn, siblingsOf, stackCountOf, isEquippable, canDivide, holdsVariation, descriptorsFor, sameDescription, deleteDescribed, divideStack, oneAtATime, bundleSizeOf } from "../../lib/item-model.mjs";
import { divideFill, joinFill } from "../../lib/fill-share.mjs";
import { quantityOf, isStackable, stackSignature } from "../../lib/storage-logic.mjs";
import { copyIdFor, createCopyBeside } from "../../lib/stack-copy.mjs";
import { setPath } from "../../lib/dotted-path.mjs";
import { wearableSlots } from "../profiles.mjs";
import { unstowOnUse } from "../containers.mjs";

/** The flag naming the stack a split item came from. */
export const SPLIT_FROM = "splitFrom";

/** The stack id a split item came from, or null. */
export const splitFromOf = (item) => item?.getFlag?.(MODULE_ID, SPLIT_FROM) ?? null;

/** The slot a split item is worn in: the declared slot, else the guess. */
function wearSlotFor(item) {
  return wearableSlots(item)[0] ?? null;
}

/**
 * Can this stack split one out to be worn? A row `isStackable` accepts that
 * core cannot equip itself, with somewhere to wear it, holding more than one
 * bundle (`bundleSizeOf`: one unit unless the row states a bundle, so two or
 * more units), and no variation stored inside it (`holdsVariation`). A row of
 * one bundle or fewer is one thing, and the equip cell wears it whole. What
 * core equips is divided at the equip write instead (`divertsEquip`).
 */
export function canSplit(item) {
  const qty = stackCountOf(item);
  return isStackable(item) && !isEquippable(item) && Number.isFinite(qty) && qty > bundleSizeOf(item) && Boolean(wearSlotFor(item)) && Boolean(siblingsOf(item)) && !holdsVariation(item);
}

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
  if (item?.parent?.documentName !== "Actor" || !isEquippable(item) || item.system.equipped) return false;
  if (foundry.utils.getProperty(changes, "system.equipped") !== true) return false;
  const q = quantityOf(item);
  if (!q || foundry.utils.hasProperty(changes, q.path)) return false;
  return canDivide(item);
}

/**
 * Take one off a stack to equip it: the rest are made first as a resting row
 * beside it (the same container), then one write on the row the user handled
 * sets its count to one and applies the whole pending change, the unstow of
 * `unstowOnUse` included. A write that is refused or fails deletes the rest
 * again (`divideStack`), so the worst outcome is a duplicate, never a loss.
 * Takes its turn among the holder's other divides and folds (`oneAtATime`), and
 * reads the row again when the turn comes: a second equip of the same stack
 * (a double click) finds the row already drawn and takes nothing. A second seat
 * equipping the same stack in the same moment reads the same state, so its copy
 * has the same id and its create is refused (`divideStack`): it resolves null
 * and writes nothing, the first seat's divide standing.
 * @param {Item} item the stack the user equipped
 * @param {object} changes the pending update that `divertsEquip` cancelled
 * @returns {Promise<Item|null>} the resting row, or null when nothing divided
 */
export function takeOneToEquip(item, changes) {
  if (!item?.parent) return Promise.resolve(null);
  return holdWhile(item, "draw", oneAtATime(item.parent, async () => {
    if (item.system.equipped || !canDivide(item)) return null;
    const pending = foundry.utils.deepClone(changes);
    delete pending._id;
    unstowOnUse(item, pending);
    return divideStack(item, (stackCountOf(item) ?? 0) - 1, { also: pending });
  }));
}

/**
 * The divides and folds in flight on each row, by kind. The hook that cancels an
 * equip returns before the divide lands, so for that long the row still reads
 * as it did before; a write issued then is judged against a state that is about
 * to change.
 * @type {WeakMap<Item, {draw: number, fold: number}>}
 */
const inFlight = new WeakMap();

/**
 * Count `promise` as a divide (`"draw"`) or a fold (`"fold"`) in flight on
 * `item` until it settles, then stop counting, whether it resolved or threw.
 * The count drops in the same tick the holder's queue frees, ahead of any task
 * queued behind it, so a write re-issued by `afterTurn` is never held by the
 * work it waited for.
 * @param {Item} item the row the work is done on
 * @param {"draw"|"fold"} kind
 * @param {Promise} promise the work, already queued
 * @returns {Promise} `promise`, unchanged
 */
export function holdWhile(item, kind, promise) {
  if (!item || typeof item !== "object") return promise;
  const held = inFlight.get(item) ?? { draw: 0, fold: 0 };
  held[kind] += 1;
  inFlight.set(item, held);
  promise.finally(() => { held[kind] -= 1; }).catch(() => {});
  return promise;
}

/**
 * Is this write one the row must wait out? While one is being taken off the
 * row's stack, a write that unequips it would find the row still resting and be
 * dropped as no change; while a fold is joining the rest back into it, a write
 * that equips it would meet a count of one and take nothing. The direction is
 * the whole test: the divide's own write sets the equip and the fold never
 * writes it, so neither meets its own hold.
 * @param {Item} item the row about to be updated
 * @param {object} changes the pending update, expanded
 */
export function holdsWrite(item, changes) {
  const held = inFlight.get(item);
  if (!held) return false;
  const equipped = foundry.utils.getProperty(changes, "system.equipped");
  return (equipped === false && held.draw > 0) || (equipped === true && held.fold > 0);
}

/**
 * Write `changes` to `item` once the holder's queued divides and folds have
 * finished, on the row as it then stands: the row is looked up again by id, and
 * a row that is gone takes nothing. The write goes out as a plain update, so the
 * options the original carried are not kept, as in `takeOneToEquip`.
 * @param {Item} item the row the write was held for
 * @param {object} changes the whole pending update, expanded
 * @returns {Promise<Item|null>} the updated row, or null when it no longer exists
 */
export function afterTurn(item, changes) {
  if (!item?.parent) return Promise.resolve(null);
  return oneAtATime(item.parent, async () => {
    const row = item.parent.items?.get?.(item.id);
    if (!row) return null;
    const pending = foundry.utils.deepClone(changes);
    delete pending._id;
    return row.update(pending);
  });
}

/**
 * Split one bundle out of the stack and wear it: one unit, or the units one
 * stated bundle covers (`bundleSizeOf`, a quiver's twenty arrows). The split
 * item's id is derived from the state read (`copyIdFor`), so two seats splitting
 * one stack in the same moment make one: the second create is refused and that
 * seat moves nothing. The stack is read and reduced in the goods turn
 * (`inGoodsTurn`), so a transfer or a join of the same stack is not
 * overwritten by the reduction; the equip that follows is outside it.
 * @returns {Promise<Item|null>} the split item, or null when nothing moved
 */
export async function splitOne(item) {
  if (!canSplit(item)) return null;
  const slot = wearSlotFor(item);
  const created = await inGoodsTurn(() => splitNow(item, slot));
  if (!created) return null;
  await setWorn(created, slot);
  return created;
}

/**
 * `splitOne`'s read and its two writes, in the goods turn: the stack is read again when the turn comes.
 * @param {Item.Stored} item
 * @param {string} slot
 * @returns {Promise<Item | null | undefined>}
 */
async function splitNow(item, slot) {
  if (!canSplit(item)) return null;
  const q = quantityOf(item);
  const taken = Math.min(bundleSizeOf(item), q.value);
  const data = item.toObject();
  delete data._id;
  setPath(data, q.path, taken);
  const kept = divideFill(data, taken, q.value);
  data.flags = { ...data.flags, [MODULE_ID]: { ...data.flags[MODULE_ID], [SPLIT_FROM]: item.id } };
  // The declared slot travels with the copy, so `setWorn` has a slot to accept.
  data.flags[MODULE_ID].gear = { ...data.flags[MODULE_ID].gear, slots: [slot] };
  const created = item.parent
    ? await createCopyBeside(item, data, copyIdFor(item, q.value), descriptorsFor(item))
    : await getDocumentClass("Item").create(data);
  if (!created) return null;
  await item.update({ [q.path]: q.value - taken, ...kept });
  return created;
}

/**
 * Is this split item still the stack it came from, once it is taken off? Both
 * are read as they rest and compared by `stackSignature` (the whole document
 * but its count, owner included). What the split made itself, and so is no edit
 * of the user's, is put back first: the equipped mark, the place it is worn at,
 * and the one slot `splitOne` declared on it where the stack declares none or
 * more. An edit made while it was worn, an effect included, leaves the
 * signatures apart.
 */
function matchesStack(split, stack) {
  const resting = split.toObject();
  if (resting.system && "equipped" in resting.system) resting.system.equipped = false;
  const gear = resting.flags?.[MODULE_ID]?.gear;
  if (gear) {
    delete gear.wornAt;
    if (JSON.stringify(gear.slots) === JSON.stringify([wearSlotFor(stack)])) {
      const declared = stack.toObject().flags?.[MODULE_ID]?.gear?.slots;
      if (declared === undefined) delete gear.slots;
      else gear.slots = declared;
    }
  }
  const signature = stackSignature(resting, { byOwner: true });
  return signature !== null && signature === stackSignature(stack.toObject(), { byOwner: true }) && sameDescription(split, stack);
}

/**
 * Return a split item to its stack, when it is still the same thing as the
 * stack (`matchesStack`). One edited while it was worn stays a row of its own:
 * it is taken off, loses its mark of where it came from, and nothing is deleted.
 * The stack may have been deleted since — then the split item simply stands on
 * its own and stays.
 * @param {Item} split
 * @returns {Promise<boolean>} whether it rejoined a stack
 */
export async function restack(split) {
  const stackId = splitFromOf(split);
  if (!stackId) return false;
  const stack = siblingsOf(split)?.get?.(stackId) ?? null;
  const into = stack && isStackable(stack) ? quantityOf(stack) : null;
  if (!into) {
    await split.unsetFlag(MODULE_ID, SPLIT_FROM);
    return false;
  }
  const poured = joinFill(stack, split);
  if (!poured || !matchesStack(split, stack)) {
    await setWorn(split, null);
    await split.unsetFlag(MODULE_ID, SPLIT_FROM);
    return false;
  }
  await stack.update({ [into.path]: (stackCountOf(stack) ?? 0) + (stackCountOf(split) ?? 1), ...poured });
  await deleteDescribed(split);
  return true;
}

/** Foundry's Item class, resolved late so this module imports offline. */
const getDocumentClass = (name) => globalThis.CONFIG?.[name]?.documentClass ?? globalThis.foundry?.documents?.[name];
