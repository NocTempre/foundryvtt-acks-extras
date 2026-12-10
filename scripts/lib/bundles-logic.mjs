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

/** The equipment feature's container pointer, under the same flag scope. */
const CONTAINED_IN = "containedIn";

/** The journal an embedded bundle carries between its merge write and its creates. */
export const UNPACK_JOURNAL = "unpack";

/**
 * A row's count as the system's bundle drop reads it: absent, blank or not a
 * number is one, and a written zero stays zero (a row of none delivers none).
 * Whole numbers, never below zero.
 */
function countOf(raw) {
  if (raw == null || (typeof raw === "string" && raw.trim() === "")) return 1;
  return Math.max(0, Math.floor(num(raw, 1)));
}

/**
 * The rows a core bundle lists (`system.itemList`), each counted as the system
 * counts it (`countOf`).
 * @returns {{uuid: string, name: string, type: string, count: number}[]}
 */
export function bundleRows(bundle) {
  const list = bundle?.system?.itemList;
  if (!Array.isArray(list)) return [];
  return list.map((row) => ({
    uuid: String(row?.uuid ?? ""),
    name: String(row?.name ?? ""),
    type: String(row?.type ?? ""),
    count: countOf(row?.quantity),
  }));
}

/**
 * One row as the system's bundle stores it in `system.itemList`: the document's
 * id, uuid, name, image and type, a count, and whether it sits in a compendium.
 * The writer half of `bundleRows`.
 */
export function bundleRow(doc, quantity = 1) {
  return {
    id: doc.id,
    uuid: doc.uuid,
    quantity,
    name: doc.name,
    img: doc.img,
    type: doc.type,
    inCompendium: !!doc.pack,
  };
}

/**
 * A copy of `sourceData` ready to create on an actor: no id, folder, sort or
 * ownership of its own, unequipped, loose, and attributed to nobody.
 */
export function arrivalOf(sourceData) {
  const copy = stripForCopy(structuredClone(sourceData));
  const sys = copy.system;
  if (sys && "equipped" in sys) sys.equipped = false;
  if (sys && "quantitybank" in sys) sys.quantitybank = 0;
  if (sys && "totalvalue" in sys) sys.totalvalue = 0;
  if (copy.flags?.[LIB_ID]) {
    copy.flags[LIB_ID] = { ...copy.flags[LIB_ID] };
    delete copy.flags[LIB_ID][CONTAINED_IN];
    delete copy.flags[LIB_ID][STORAGE_KEY];
    delete copy.flags[LIB_ID][UNPACKED_FROM];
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
 * @returns {object[]} plain item data, one entry per document to deliver
 */
export function goodsForRow(sourceData, count) {
  const n = countOf(count);
  if (n === 0) return [];
  const one = arrivalOf(sourceData);
  if (one.type === ITEM_TYPE.money) {
    one.system = { ...one.system, quantity: n };
  } else if (PHYSICAL_ITEM_TYPES.includes(one.type)) {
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
 * @returns {object[]} plain item data, one entry per document to deliver
 */
export function goodsForDrop(sourceData) {
  const held = quantityOf(sourceData)?.value;
  return goodsForRow(sourceData, Math.max(1, Math.floor(num(held, 1))));
}

/** `data` with the bundle it came out of stamped on it. */
function stampFrom(data, bundleId) {
  const copy = structuredClone(data);
  copy.flags = { ...(copy.flags ?? {}), [LIB_ID]: { ...(copy.flags?.[LIB_ID] ?? {}), [UNPACKED_FROM]: bundleId } };
  return copy;
}

/**
 * How far an embedded bundle's unpack got, read from the bundle and the items
 * beside it: `delete` once a copy stamped with its id is on the actor (only the
 * bundle is left to remove), `create` once its journal says the merge landed
 * (the copies are still owed), `fresh` when nothing has been written.
 */
export function unpackStage(bundle, actorItems) {
  const id = bundle?._id ?? bundle?.id;
  if ((actorItems ?? []).some((i) => i?.flags?.[LIB_ID]?.[UNPACKED_FROM] === id)) return "delete";
  if (bundle?.flags?.[LIB_ID]?.[UNPACK_JOURNAL]?.merged) return "create";
  return "fresh";
}

/**
 * The writes that open a bundle embedded on an actor. `updates` folds the
 * stackables into the stacks the actor already carries and writes the
 * bundle's journal in the same call; `creates` are the copies, each stamped
 * with the bundle's id. The caller writes `updates`, then `creates`, then
 * deletes the bundle. `coinInto` is the container coin among the goods is put
 * inside, as `planStackMerge` takes it.
 * @returns {{updates: object[], creates: object[]}}
 */
export function planEmbeddedUnpack(bundleId, goods, actorItems, { coinInto = null } = {}) {
  const { creates, targetUpdates } = planStackMerge(goods, actorItems, { coinInto });
  const stamped = creates.map((c) => stampFrom(c, bundleId));
  const journal = { _id: bundleId, [`flags.${LIB_ID}.${UNPACK_JOURNAL}`]: { merged: true, creates: stamped } };
  return { updates: [...targetUpdates, journal], creates: stamped };
}
