// @ts-check
/**
 * A ready-made character's items, granted again under the ids they had: the sheet import cannot write over an item, so
 * a repair takes away what an earlier import granted, and a link to one of them has to survive that.
 */
import { MODULE_ID } from "./constants.mjs";
import { ITEM_FLAGS } from "../equipment/constants.mjs";
import { unattendedOperation } from "../lib/constants.mjs";
import { pairEmbedded } from "./refresh.mjs";

/** @typedef {{_id: string, name?: string}} Effect */
/** @typedef {{_id: string, name?: string, type?: string, effects?: Effect[], flags?: Record<string, Record<string, unknown>>}} Data */
/** @typedef {{update: {_id: string, data: {_id: string}}[]}} Pairs */
/**
 * @typedef {object} Owner
 * @property {Iterable<{toObject: () => Data}>} items
 * @property {(type: string, ids: string[]) => Promise<unknown>} deleteEmbeddedDocuments
 * @property {(type: string, data: object[], operation?: object) => Promise<unknown>} createEmbeddedDocuments
 * @property {(type: string, data: object[]) => Promise<unknown>} updateEmbeddedDocuments
 */

/** @type {(collection: string, have: object[] | undefined, want: object[] | undefined) => Pairs["update"]} */
const pairs = (collection, have, want) => /** @type {Pairs} */ (pairEmbedded(collection, have, want)).update;

/** @type {(text: string) => Data} */
const parsed = JSON.parse;

/** @type {(item: Data) => unknown} */
const containerOf = (item) => item.flags?.[MODULE_ID]?.[ITEM_FLAGS.CONTAINED_IN];

/**
 * Take items off a character, what lies in a container ahead of it: a container that goes first hands its contents back
 * to the character in a write of its own, which would land on whatever stands under their ids by then.
 * @type {(owner: Owner, items: Data[]) => Promise<void>}
 */
async function takeOff(owner, items) {
  for (const some of [items.filter(containerOf), items.filter((item) => !containerOf(item))]) if (some.length) await owner.deleteEmbeddedDocuments("Item", some.map((item) => item._id));
}

/**
 * Take the items an earlier import granted (`minted`) off a character. The answered act, run once the import has
 * granted its own, makes each of those again under the id of the one it stands for (`pairEmbedded`), its effects and
 * the ids other items name it by included, and puts an item a Judge gave the character back in its container.
 * @param {unknown} actor
 * @returns {Promise<() => Promise<void>>}
 */
export async function setAsideMinted(actor) {
  const owner = /** @type {Owner} */ (actor);
  const now = () => Array.from(owner.items, (item) => item.toObject());
  const before = now();
  const earlier = before.filter((item) => item.flags?.[MODULE_ID]?.["minted"]);
  const taken = new Set(earlier.map((item) => item._id));
  const given = before.filter((item) => !taken.has(item._id));
  await takeOff(owner, earlier);
  return async () => {
    const standing = new Set(given.map((item) => item._id));
    const fresh = now().filter((item) => !standing.has(item._id));
    /** @type {Map<string, string>} */
    const ids = new Map();
    for (const { _id, data } of pairs("items", earlier, fresh)) {
      ids.set(data._id, _id);
      const [had, made] = [earlier.find((item) => item._id === _id), fresh.find((item) => item._id === data._id)];
      for (const effect of pairs("effects", had?.effects, made?.effects)) ids.set(effect.data._id, effect._id);
    }
    if (!ids.size) return;
    const named = new RegExp([...ids.keys()].join("|"), "gu");
    const again = fresh.map((item) => parsed(JSON.stringify(item).replaceAll(named, (id) => ids.get(id) ?? id)));
    await takeOff(owner, fresh);
    await owner.createEmbeddedDocuments("Item", again, { ...unattendedOperation(true), keepId: true, keepEmbeddedIds: true });
    const back = given.filter((item) => again.some((made) => made._id === containerOf(item)));
    if (back.length) await owner.updateEmbeddedDocuments("Item", back.map((item) => ({ _id: item._id, [`flags.${MODULE_ID}.${ITEM_FLAGS.CONTAINED_IN}`]: containerOf(item) })));
  };
}
