// @ts-check
/**
 * Who stores goods for whom, what a store holds, and where coin may enter it.
 */
import { MODULE_ID } from "./constants.mjs";
import { HOUSE_OWNER, STORAGE_KEY, planCoinFold, rowOwnerOf, storageFlagOf } from "./storage-logic.mjs";
import { isContainer, isShutAway } from "./item-model.mjs";
import { inGoodsTurn } from "./goods-turn.mjs";
import { ITEM_TYPE } from "./vocab.mjs";

/** Does this actor hold goods for other people? A flag read, never a type check. */
export const isProvider = (/** @type {*} */ actor) => Boolean(actor?.getFlag?.(MODULE_ID, STORAGE_KEY)?.provider);

/** The character a personal vault belongs to, or null for a shared place. */
export const vaultOwnerUuid = (/** @type {*} */ actor) => actor?.getFlag?.(MODULE_ID, STORAGE_KEY)?.vaultOf ?? null;

/** Every provider in the world. */
export const providers = () => game.actors?.filter(isProvider) ?? [];

/**
 * Resolve an owner uuid without awaiting, for render paths. A uuid that no
 * longer resolves (the character was deleted) returns null and callers fall back
 * to the stored `ownerName`.
 * @param {unknown} uuid
 */
export function resolveActorSync(uuid) {
  if (typeof uuid !== "string") return null;
  const parts = uuid.split(".");
  if (parts[0] === "Actor") return game.actors?.get(/** @type {*} */ (parts[1])) ?? null;
  if (parts[0] === "Scene") return game.scenes?.get(/** @type {*} */ (parts[1]))?.tokens?.get(/** @type {*} */ (parts[3]))?.actor ?? null;
  return null;
}

/**
 * The goods held at a provider — all of them, or one owner's.
 * @param {*} provider
 */
export function storedItems(provider, { ownerUuid = null } = {}) {
  const all = provider?.items?.filter((/** @type {*} */ i) => Boolean(storageFlagOf(i))) ?? [];
  return ownerUuid == null ? [...all] : all.filter((/** @type {*} */ i) => storageFlagOf(i)?.ownerUuid === ownerUuid);
}

/**
 * May coin be put inside `box`, a container `holder` carries? Not while a lock
 * shuts it or anything it sits inside, and not where it names the kinds it
 * takes and coin is not one. The kinds are the equipment feature's to answer;
 * it is asked through the namespace, and a world without it takes coin.
 * @param {*} holder
 * @param {*} box
 */
export function coinMayEnter(holder, box) {
  if (!box || !isContainer(box) || isShutAway(box, holder?.items)) return false;
  try {
    return /** @type {*} */ (globalThis.acksExtras)?.equipment?.canStore?.(holder, { type: ITEM_TYPE.money, name: "" }, box)?.ok !== false;
  } catch {
    return true;
  }
}

/**
 * Fold one owner's duplicate coin rows on a holder together (`planCoinFold`):
 * rows of one kind kept in one place become one row. `ownerUuid` names whose
 * rows are folded; the holder's own when none is given.
 * @returns {Promise<{merged: number}>} how many rows were folded away
 */
export const consolidateMoney = (/** @type {*} */ holder, ownerUuid = null) =>
  inGoodsTurn(async () => {
    const owner = ownerUuid ?? HOUSE_OWNER;
    const plan = planCoinFold(holder.items.map((/** @type {*} */ i) => i.toObject()), (row) => rowOwnerOf(row) === owner);
    if (plan.updates.length) await holder.updateEmbeddedDocuments("Item", plan.updates);
    if (plan.deletes.length) await holder.deleteEmbeddedDocuments("Item", plan.deletes);
    return { merged: plan.merged };
  });
