// @ts-check
/**
 * The Foundry-free half of opening a bundle: what its rows become on an actor,
 * and the row a bundle stores for a document (`bundleRow`).
 * Works on plain item data and returns data; `bundles.mjs` resolves the rows
 * and makes the writes.
 */
import { toNum as num } from "./util.mjs";
import { stripForCopy } from "./doc-copy.mjs";
import { ITEM_TYPE, PHYSICAL_ITEM_TYPES } from "./vocab.mjs";
import { LIB_ID, STORAGE_KEY, UNPACKED_FROM, planStackMerge, quantityOf } from "./storage-logic.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {{type?: string, system?: Record<string, unknown>, flags?: Record<string, Record<string, unknown> | undefined>, effects?: unknown[]} & Record<string, unknown>} ItemData plain item data */

/** The Physical Item types, widened so a document's own type can be looked up in them. */
const PHYSICAL_TYPES = /** @type {readonly string[]} */ (PHYSICAL_ITEM_TYPES);

/** The equipment feature's container pointer, under the same flag scope. */
const CONTAINED_IN = "containedIn";

/** The journal an embedded bundle carries between its merge write and its creates. */
export const UNPACK_JOURNAL = "unpack";

/**
 * A row's count as the system's bundle drop reads it: absent, blank or not a
 * number is one, and a written zero stays zero (a row of none delivers none).
 * Whole numbers, never below zero.
 * @param {unknown} raw
 * @returns {number}
 */
function countOf(raw) {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return 1;
  return Math.max(0, Math.floor(num(raw, 1)));
}

/**
 * The rows a core bundle lists (`system.itemList`), each counted as the system
 * counts it (`countOf`).
 * @param {unknown} bundle
 * @returns {{uuid: string, name: string, type: string, count: number}[]}
 */
export function bundleRows(bundle) {
  const system = isRecord(bundle) ? bundle["system"] : undefined;
  const list = isRecord(system) ? system["itemList"] : undefined;
  if (!Array.isArray(list)) return [];
  return list.map((row) => ({
    uuid: textOf(row, "uuid"),
    name: textOf(row, "name"),
    type: textOf(row, "type"),
    count: countOf(fieldOf(row, "quantity")),
  }));
}

/**
 * A stored object's member as text: a string or a number as written, anything else blank.
 * @param {unknown} value
 * @param {string} key
 * @returns {string}
 */
function textOf(value, key) {
  const member = fieldOf(value, key);
  return typeof member === "string" || typeof member === "number" || typeof member === "boolean" ? String(member) : "";
}

/**
 * A stored object's member, or undefined where the value is not one.
 * @param {unknown} value
 * @param {string} key
 * @returns {unknown}
 */
function fieldOf(value, key) {
  return isRecord(value) ? value[key] : undefined;
}

/**
 * One row as the system's bundle stores it in `system.itemList`: the document's
 * id, uuid, name, image and type, a count, and whether it sits in a compendium.
 * The writer half of `bundleRows`.
 * @param {{id: string, uuid: string, name: string, img?: string | null, type: string, pack?: unknown}} doc
 * @param {number} [quantity]
 */
export function bundleRow(doc, quantity = 1) {
  return {
    id: doc.id,
    uuid: doc.uuid,
    quantity,
    name: doc.name,
    img: doc.img,
    type: doc.type,
    inCompendium: Boolean(doc.pack),
  };
}

/**
 * A copy of `sourceData` ready to create on an actor: no id, folder, sort or
 * ownership of its own, unequipped, loose, and attributed to nobody.
 * @param {ItemData} sourceData
 * @returns {ItemData}
 */
export function arrivalOf(sourceData) {
  const copy = stripForCopy(structuredClone(sourceData));
  const sys = copy.system;
  if (sys && "equipped" in sys) sys["equipped"] = false;
  if (sys && "quantitybank" in sys) sys["quantitybank"] = 0;
  if (sys && "totalvalue" in sys) sys["totalvalue"] = 0;
  const own = copy.flags?.[LIB_ID];
  if (copy.flags && own) {
    const kept = { ...own };
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- plain stored data under the module's own scope; the keys are this file's constants
    delete kept[CONTAINED_IN];
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- as above
    delete kept[STORAGE_KEY];
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- as above
    delete kept[UNPACKED_FROM];
    copy.flags[LIB_ID] = kept;
  }
  return copy;
}

/**
 * What one row delivers, as the system's own bundle drop
 * (`_createBundleEntryItem`) makes it: one document per row. Coin and every
 * Physical Item (gear, weapon, armour) arrive holding the row's `count` as a
 * plain whole-number `system.quantity`, whatever quantity the source carried
 * and whatever shape it kept it in. A Physical Item carrying Active Effects of
 * its own (`isStackable` refuses it) arrives instead as `count` separate rows
 * of one, since an effect applies once per document and a row of several
 * could neither divide nor be equipped one at a time. Anything else (a spell,
 * a proficiency) arrives once, as it is, with no quantity. A `count` of zero
 * delivers nothing; an absent or blank one is one.
 * @param {ItemData} sourceData
 * @param {unknown} count
 * @returns {ItemData[]} plain item data, one entry per document to deliver
 */
export function goodsForRow(sourceData, count) {
  const n = countOf(count);
  if (n === 0) return [];
  const one = arrivalOf(sourceData);
  if (one.type === ITEM_TYPE.money) {
    one.system = { ...one.system, quantity: n };
  } else if (typeof one.type === "string" && PHYSICAL_TYPES.includes(one.type)) {
    if (Array.isArray(one.effects) && one.effects.length) {
      return Array.from({ length: n }, () => {
        const row = structuredClone(one);
        row.system = { ...row.system, quantity: 1 };
        return row;
      });
    }
    one.system = { ...one.system, quantity: n };
  }
  return [one];
}

/**
 * What a stack dropped from outside any actor — a compendium, the sidebar —
 * delivers: the stack as it stands, an empty one counted as one. The system
 * ships its coins as stacks of none, so a coin dragged off the shelf is one
 * coin, and a pile the Judge counted out in the sidebar is the whole pile. A
 * weapon or armour dropped with a quantity arrives as one row holding it,
 * unless it carries Active Effects of its own: then a row per unit
 * (`goodsForRow`).
 * @param {ItemData} sourceData
 * @returns {ItemData[]} plain item data, one entry per document to deliver
 */
export function goodsForDrop(sourceData) {
  const held = quantityOf(sourceData)?.value;
  return goodsForRow(sourceData, Math.max(1, Math.floor(num(held, 1))));
}

/**
 * `data` with the bundle it came out of stamped on it.
 * @param {object} data
 * @param {string} bundleId
 * @returns {Item.CreateData}
 */
function stampFrom(data, bundleId) {
  const copy = /** @type {Item.CreateData} */ (structuredClone(data));
  const flags = isRecord(copy.flags) ? copy.flags : {};
  const own = isRecord(flags[LIB_ID]) ? flags[LIB_ID] : {};
  copy.flags = { ...flags, [LIB_ID]: { ...own, [UNPACKED_FROM]: bundleId } };
  return copy;
}

/**
 * The copies an embedded bundle's journal holds, as `planEmbeddedUnpack` wrote
 * them; none where the journal holds no list.
 * @param {unknown} journal the bundle's stored journal flag
 * @returns {Item.CreateData[]}
 */
export function journaledCreates(journal) {
  const held = isRecord(journal) ? journal["creates"] : null;
  return Array.isArray(held) ? /** @type {Item.CreateData[]} */ (held) : [];
}

/**
 * The module's flag scope of a document's data, `{}` where it holds none.
 * @param {unknown} doc
 * @returns {Record<string, unknown>}
 */
function ownFlagsOf(doc) {
  const flags = fieldOf(doc, "flags");
  const own = fieldOf(flags, LIB_ID);
  return isRecord(own) ? own : {};
}

/**
 * How far an embedded bundle's unpack got, read from the bundle and the items
 * beside it: `delete` once a copy stamped with its id is on the actor (only the
 * bundle is left to remove), `create` once its journal says the merge landed
 * (the copies are still owed), `fresh` when nothing has been written.
 * @param {unknown} bundle
 * @param {unknown[] | null | undefined} actorItems
 * @returns {"delete" | "create" | "fresh"}
 */
export function unpackStage(bundle, actorItems) {
  const id = fieldOf(bundle, "_id") ?? fieldOf(bundle, "id");
  if ((actorItems ?? []).some((i) => ownFlagsOf(i)[UNPACKED_FROM] === id)) return "delete";
  if (fieldOf(ownFlagsOf(bundle)[UNPACK_JOURNAL], "merged")) return "create";
  return "fresh";
}

/**
 * The writes that open a bundle embedded on an actor. `updates` folds the
 * stackables into the stacks the actor already carries and writes the
 * bundle's journal in the same call; `creates` are the copies, each stamped
 * with the bundle's id. The caller writes `updates`, then `creates`, then
 * deletes the bundle. `coinInto` is the container coin among the goods is put
 * inside, as `planStackMerge` takes it.
 * @param {string} bundleId
 * @param {object[]} goods
 * @param {object[]} actorItems
 * @param {{coinInto?: string | null}} [options]
 * @returns {{updates: object[], creates: Item.CreateData[]}}
 */
export function planEmbeddedUnpack(bundleId, goods, actorItems, { coinInto = null } = {}) {
  const { creates, targetUpdates } = planStackMerge(goods, actorItems, { coinInto });
  const stamped = creates.map((c) => stampFrom(c, bundleId));
  const journal = { _id: bundleId, [`flags.${LIB_ID}.${UNPACK_JOURNAL}`]: { merged: true, creates: stamped } };
  return { updates: [...targetUpdates, journal], creates: stamped };
}
