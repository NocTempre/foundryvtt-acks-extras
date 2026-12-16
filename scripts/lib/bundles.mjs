// @ts-check
/* global foundry, game */
/**
 * Goods handed to an actor, and bundles opened onto one. No actor sheet lists
 * an embedded bundle, so nothing here embeds one: a dropped bundle arrives as
 * the goods it names, and a purchase arrives as goods. A stackable folds into
 * an identical stack the actor already carries (`stackSignature`). A bundle
 * already embedded is opened where it lies by `unpackEmbeddedBundle`.
 */
import { ACTOR_TYPE, ITEM_TYPE } from "./vocab.mjs";
import { ANIMAL_TYPE, LANG_PREFIX } from "./constants.mjs";
import { LIB_ID } from "./storage-logic.mjs";
import { coinContainerOf, handOver, landGoods } from "./storage.mjs";
import { inGoodsTurn } from "./goods-turn.mjs";
import { libraryRows } from "./library.mjs";
import { UNPACK_JOURNAL, bundleRows, goodsForDrop, goodsForRow, planEmbeddedUnpack, unpackStage } from "./bundles-logic.mjs";
import { notifyGuidance } from "./notify.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {ReturnType<typeof bundleRows>[number]} BundleRow */
/** @typedef {import("./bundles-logic.mjs").ItemData} ItemData */

/**
 * The actor types whose sheets list what the actor carries: the system's two
 * creature types and the animal on the monster's chassis.
 * @type {Set<string>}
 */
const CARRIER_TYPES = new Set([ACTOR_TYPE.character, ACTOR_TYPE.monster, ANIMAL_TYPE]);

/**
 * Does this actor's sheet list the goods it carries? Goods handed to one that
 * does not would leave the giver for an actor nothing shows them on, so every
 * hand-over onto a sheet asks this first.
 * @param {{type?: string} | null | undefined} actor
 * @returns {boolean}
 */
export const listsGoods = (actor) => CARRIER_TYPES.has(actor?.type ?? "");

/**
 * Tell the user that `actor`'s sheet lists no goods, so what was dropped on
 * it stays where it was. The one wording every sheet that refuses a drop uses.
 * @param {{name?: string} | null | undefined} actor
 * @returns {unknown}
 */
export const refuseGoods = (actor) => notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.storage.keepsNoGoods`, { name: actor?.name ?? "" }));

/**
 * Create `goods` (arrival-shaped plain item data) on `actor`, folding each
 * stackable into an identical stack it already carries (`landGoods`). Coin
 * among them goes where the actor keeps arriving coin on their person. `opts`
 * are `landGoods`': `keepId` where goods carry ids that other goods point at.
 * @param {Actor} actor
 * @param {object[]} goods
 * @param {{byOwner?: boolean, coinInto?: string | null, keepId?: boolean}} [opts]
 * @returns {Promise<{created: Item[], updated: Item[]}>}
 */
export const deliverItems = (actor, goods, opts = {}) => landGoods(actor, goods, { coinInto: coinContainerOf(actor), ...opts });

/**
 * An item's data as a copy made of it would carry it, compendium bookkeeping cleared.
 * @param {Item} item
 * @returns {ItemData}
 */
const copyDataOf = (item) => (item.inCompendium ? game.items.fromCompendium(item, { clearFolder: true }) : item.toObject());

/**
 * What an item dropped from outside any actor — a compendium, the sidebar —
 * delivers: the stack it is (`goodsForDrop`), arrival-shaped.
 * @param {Item} item
 * @returns {object[]} plain item data, one entry per document to deliver
 */
export const droppedGoods = (item) => goodsForDrop(copyDataOf(item));

/**
 * An item dropped from outside any actor lands on `actor` as the stack it is,
 * folding into an identical stack the actor already carries rather than
 * making a second row. A place that keeps goods for owners takes the same
 * goods through `stockProvider`, which stamps whose they are.
 * @param {Actor} actor
 * @param {Item} item
 * @returns {Promise<{created: Item[], updated: Item[]}>}
 */
export const deliverDrop = (actor, item) => deliverItems(actor, droppedGoods(item));

/**
 * A bundle dropped on `actor`'s sheet arrives as the goods it lists
 * (`unpackBundle`), and the rows nothing resolved are said once; every other
 * row was delivered. The one answer to a dropped bundle, for every sheet that
 * carries goods.
 * @param {Actor} actor
 * @param {Item} bundle
 * @returns {Promise<Item[]>} the documents created or updated
 */
export async function dropBundle(actor, bundle) {
  const { created, updated, missing } = await unpackBundle(actor, bundle);
  if (missing.length) notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.storage.bundleMissing`, { names: missing.join(", ") }));
  return [...created, ...updated];
}

/**
 * Where coin dropped on `actor`'s sheet from somewhere else goes, for every
 * sheet that carries goods. Off another actor it is handed over: it leaves the
 * giver and joins the receiver's row of its kind. With no actor behind it — a
 * compendium purse, a pile in the sidebar — it is an arrival with nobody to
 * debit, and lands on the row of its own kind where the seat owns the sheet.
 * Coin is never copied.
 * @param {Actor} actor
 * @param {Item} item
 * @returns {Promise<void>}
 */
export async function landCoin(actor, item) {
  const source = item.parent;
  if (source?.documentName === "Actor") await handOver(source, actor, [{ id: item.id }]);
  else if (actor.isOwner) await deliverDrop(actor, item);
}

/**
 * Whether a resolved document is an item.
 * @param {unknown} doc
 * @returns {doc is Item}
 */
const isItemDoc = (doc) => isRecord(doc) && doc["documentName"] === "Item";

/**
 * The item a bundle row names: its uuid, else the library item of the same
 * name and type (a shelf re-imported under new ids), else null. A bundle is
 * never the answer; core refuses to nest one.
 * @param {BundleRow} row
 * @returns {Promise<Item | null>}
 */
export async function resolveBundleRow(row) {
  const byUuid = row.uuid ? await foundry.utils.fromUuid(row.uuid).catch(() => null) : null;
  if (isItemDoc(byUuid) && byUuid.type !== ITEM_TYPE.bundle) return byUuid;
  if (!row.name || row.type === ITEM_TYPE.bundle) return null;
  /** @type {import("./library.mjs").RowTest} */
  const named = (d) => d.type === row.type && d.name === row.name;
  let rows = libraryRows("Item", named);
  if (rows.pending) {
    await rows.pending;
    rows = libraryRows("Item", named);
  }
  const uuid = rows[0]?.uuid;
  const found = uuid ? await foundry.utils.fromUuid(uuid).catch(() => null) : null;
  return isItemDoc(found) ? found : null;
}

/**
 * The goods every row of `bundle` names, and the rows nothing resolved.
 * @param {Item} bundle
 * @returns {Promise<{goods: object[], missing: string[]}>}
 */
export async function goodsOfBundle(bundle) {
  const goods = [];
  const missing = [];
  for (const row of bundleRows(bundle)) {
    const source = await resolveBundleRow(row);
    if (!source) {
      missing.push(row.name || row.uuid);
      continue;
    }
    goods.push(...goodsForRow(copyDataOf(source), row.count));
  }
  return { goods, missing };
}

/**
 * Open `bundle` onto `actor`: every row it lists arrives as the goods it names.
 * The bundle is read, never consumed; one in the sidebar or a compendium stays
 * where it is, as core's own drop leaves it.
 * @param {Actor} actor
 * @param {Item} bundle
 * @returns {Promise<{created: Item[], updated: Item[], missing: string[]}>}
 *   `missing` names the rows nothing resolved; every other row was delivered.
 */
export async function unpackBundle(actor, bundle) {
  const { goods, missing } = await goodsOfBundle(bundle);
  if (!goods.length) return { created: [], updated: [], missing };
  return { ...(await deliverItems(actor, goods)), missing };
}

/**
 * Open a bundle embedded on an actor into the goods it lists, then delete it.
 * The stack merges and a journal on the bundle land in one write, the copies
 * carry the bundle's id, and the bundle goes last, so a run that stops part-way
 * is finished by the next and nothing arrives twice (`unpackStage`). A bundle
 * with a row nothing resolves is left whole. The rows it folds into are read
 * and written in the goods turn.
 * @param {Item} bundle
 * @returns {Promise<{ok: boolean, stage: string|null, created: Item.Stored[], missing: string[]}>}
 */
export async function unpackEmbeddedBundle(bundle) {
  const actor = bundle.parent;
  const bundleId = bundle.id;
  if (!actor || !bundleId || bundle.type !== ITEM_TYPE.bundle) return { ok: false, stage: null, created: [], missing: [] };
  const { goods, missing } = await goodsOfBundle(bundle);
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- inGoodsTurn (goods-turn.mjs) is typed `Promise<*>`
  return inGoodsTurn(async () => {
    const held = actor.items.map((i) => i.toObject());
    const stage = unpackStage(bundle.toObject(), held);
    /** @type {Item.Stored[]} */
    let created = [];
    if (stage === "fresh") {
      if (missing.length) return { ok: false, stage, created, missing };
      const plan = planEmbeddedUnpack(bundleId, goods, held, { coinInto: coinContainerOf(actor) });
      await actor.updateEmbeddedDocuments("Item", plan.updates);
      // @ts-expect-error -- planEmbeddedUnpack (bundles-logic) answers plain object[], not Foundry create data
      if (plan.creates.length) created = await actor.createEmbeddedDocuments("Item", plan.creates);
    } else if (stage === "create") {
      const journal = bundle.getFlag(LIB_ID, UNPACK_JOURNAL);
      const held2 = isRecord(journal) ? journal["creates"] : null;
      /** @type {unknown[]} */
      const creates = Array.isArray(held2) ? held2 : [];
      // @ts-expect-error -- the journal's `creates` are plain item data stored by planEmbeddedUnpack
      if (creates.length) created = await actor.createEmbeddedDocuments("Item", creates);
    }
    await actor.deleteEmbeddedDocuments("Item", [bundleId]);
    return { ok: true, stage, created, missing: [] };
  });
}
