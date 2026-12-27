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
import { ANIMAL_TYPE, FLAG_TEMPLATE_PART, LANG_PREFIX } from "./constants.mjs";
import { LIB_ID, isDescriptor } from "./storage-logic.mjs";
import { coinContainerOf, handOver, landGoods, retrieve } from "./storage.mjs";
import { isPlace } from "./place.mjs";
import { inGoodsTurn } from "./goods-turn.mjs";
import { isGoods, isNaturalAttack } from "./item-model.mjs";
import { byCookbookIdAsync, cookbookId, libraryDocsWhere, libraryRows } from "./library.mjs";
import { wordingParts } from "./name-match.mjs";
import { stripForCopy } from "./doc-copy.mjs";
import { variationDataOf, withVariations } from "../equipment/variation-items.mjs";
import { UNPACK_JOURNAL, bundleRows, goodsForDrop, goodsForRow, journaledCreates, planEmbeddedUnpack, unpackStage } from "./bundles-logic.mjs";
import { notifyGuidance } from "./notify.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { getPath } from "./dotted-path.mjs";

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
 * @param {Actor.Stored} actor
 * @param {object[]} goods
 * @param {{byOwner?: boolean, coinInto?: string | null, keepId?: boolean}} [opts]
 * @returns {Promise<{created: Item[], updated: Item[]}>}
 */
export const deliverItems = (actor, goods, opts = {}) => landGoods(actor, goods, { coinInto: coinContainerOf(actor), ...opts });

/**
 * An item's data as a copy made of it would carry it, compendium bookkeeping cleared.
 * @param {Item.Stored} item
 * @returns {ItemData}
 */
const copyDataOf = (item) => (item.inCompendium ? game.items.fromCompendium(item, { clearFolder: true }) : item.toObject());

/**
 * What an item dropped from outside any actor — a compendium, the sidebar —
 * delivers: the stack it is (`goodsForDrop`), arrival-shaped.
 * @param {Item.Stored} item
 * @returns {object[]} plain item data, one entry per document to deliver
 */
export const droppedGoods = (item) => goodsForDrop(copyDataOf(item));

/**
 * The part stamp of a kit description standing for a base item, or null for
 * anything else. One inside an item no longer stands for it and carries none.
 * @param {{type?: string, system?: object, flags?: object} | null | undefined} doc
 * @returns {{base: string, cost: number} | null}
 */
export function describedPart(doc) {
  const part = isDescriptor(doc) ? getPath(doc, `flags.${LIB_ID}.${FLAG_TEMPLATE_PART}`) : null;
  if (!isRecord(part) || typeof part["base"] !== "string" || part["base"] === "") return null;
  return { base: part["base"], cost: Number(part["cost"]) || 0 };
}

/** What a description carries only while it stands in the library. */
const LIBRARY_STAMPS = new Set([FLAG_TEMPLATE_PART, "asImported", "cookbook"]);
/** Opens a part's base where the base has no cookbook id to be named by. */
const BY_UUID = "uuid:";

/**
 * A copy of `base` as a kit description has it: at the printed price, and the
 * descriptions to put inside, one for each side of the base's name its wording
 * adds to (`wordingParts`), none where it adds nothing.
 * @param {Item.Stored} base
 * @param {ItemData} description the variation's plain data
 * @returns {{data: ItemData, variations: ItemData[]}}
 */
export function describedCopy(base, description) {
  const data = stripForCopy(copyDataOf(base));
  const cost = describedPart(description)?.cost ?? 0;
  if (cost > 0) data.system = { ...data.system, cost };
  const inside = stripForCopy(structuredClone(description));
  const kept = Object.entries(inside.flags?.[LIB_ID] ?? {}).filter(([key]) => !LIBRARY_STAMPS.has(key));
  const flags = { [LIB_ID]: Object.fromEntries(kept) };
  return { data, variations: wordingParts(String(inside["name"]), base.name).map(({ name, affix }) => ({ ...inside, name, system: { ...inside.system, affix }, flags })) };
}

/**
 * What a library document stands for when it is handed over: a kit description
 * its base with the description inside, anything else itself. Null where the
 * base a description names is gone.
 * @param {Item.Stored} doc
 * @returns {Promise<{data: ItemData, variations: ItemData[]} | null>}
 */
export async function describedGoods(doc) {
  const part = describedPart(doc);
  if (!part) return { data: copyDataOf(doc), variations: [] };
  const base = part.base.startsWith(BY_UUID)
    ? await foundry.utils.fromUuid(part.base.slice(BY_UUID.length)).catch(() => null)
    : await byCookbookIdAsync("Item", part.base);
  return isItemDoc(base) ? describedCopy(base, doc.toObject()) : null;
}

/**
 * `describedGoods` of several documents, the bases their descriptions name read together first.
 * @param {Item.Stored[]} docs
 * @returns {Promise<({data: ItemData, variations: ItemData[]} | null)[]>}
 */
export async function allDescribedGoods(docs) {
  const bases = new Set(docs.map((doc) => describedPart(doc)?.base ?? "").filter((base) => base && !base.startsWith(BY_UUID)));
  if (bases.size) await libraryDocsWhere("Item", (row) => bases.has(cookbookId(row)));
  return Promise.all(docs.map((doc) => describedGoods(doc)));
}

/**
 * The delivery options of goods that may carry ids (`withVariations`).
 * @param {object[]} goods
 * @returns {{keepId?: boolean}}
 */
export const idsOf = (goods) => (goods.some((good) => "_id" in good) ? { keepId: true } : {});

/**
 * `droppedGoods` with each good's variations beside it, and a kit description as
 * one of the item it stands for. A description whose base is gone is said and delivers nothing.
 * @param {Item.Stored} item
 * @returns {Promise<object[]>} plain item data; goods holding variations carry ids the caller keeps
 */
export async function arrivingGoods(item) {
  if (!describedPart(item)) return withVariations(droppedGoods(item), variationDataOf(item));
  const { goods, missing } = await goodsOfRows([{ name: item.name, uuid: item.uuid, type: item.type, count: 1 }]);
  if (missing.length) notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.storage.bundleMissing`, { names: missing.join(", ") }));
  return goods;
}

/**
 * An item dropped from outside any actor lands on `actor` as the stack it is,
 * folding into an identical stack the actor already carries rather than
 * making a second row. A kit description lands as one of the item it stands
 * for. A place that keeps goods for owners takes the same goods through `stockProvider`, which stamps whose they are.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @returns {Promise<{created: Item[], updated: Item[]}>}
 */
export async function deliverDrop(actor, item) {
  const goods = await arrivingGoods(item);
  return deliverItems(actor, goods, idsOf(goods));
}

/**
 * A bundle dropped on `actor`'s sheet arrives as the goods it lists
 * (`unpackBundle`), and the rows nothing resolved are said once; every other
 * row was delivered. The one answer to a dropped bundle, for every sheet that
 * carries goods.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} bundle
 * @returns {Promise<Item[]>} the documents created or updated
 */
export async function dropBundle(actor, bundle) {
  const { created, updated, missing } = await unpackBundle(actor, bundle);
  if (missing.length) notifyGuidance("warn", game.i18n.format(`${LANG_PREFIX}.storage.bundleMissing`, { names: missing.join(", ") }));
  return [...created, ...updated];
}

/**
 * Move one row off the actor that has it, whole: a sheet that lists goods hands
 * it over, and a place gives it back, through the Judge's seat where this one
 * may not write the place (`retrieve`).
 * @param {Actor} source
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 */
const moveRow = (source, actor, item) => (isPlace(source) && !listsGoods(source) ? retrieve : handOver)(source, actor, [{ id: item.id }]);

/**
 * Where coin dropped on `actor`'s sheet from somewhere else goes, for every
 * sheet that carries goods. Off another actor it is handed over: it leaves the
 * giver and joins the receiver's row of its kind. With no actor behind it — a
 * compendium purse, a pile in the sidebar — it is an arrival with nobody to
 * debit, and lands on the row of its own kind where the seat owns the sheet.
 * Coin is never copied.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @returns {Promise<void>}
 */
export async function landCoin(actor, item) {
  const source = item.parent;
  if (source?.documentName === "Actor") await moveRow(source, actor, item);
  else if (actor.isOwner) await deliverDrop(actor, item);
}

/**
 * Gear dropped on `actor`'s sheet off another actor's, a place's included,
 * is moved, never copied: a creature's natural attack is no gear, an actor in a
 * compendium keeps its own, and the receiver's sheet must list goods (`listsGoods`).
 * @param {Actor.Stored} actor
 * @param {Item.Stored} item
 * @returns {Promise<{landed: Item.Stored | null} | null>} the row it became, null where the move was refused; null alone where the drop is not such gear and the sheet's own arrival answers it
 */
export async function takeGear(actor, item) {
  const source = item.parent;
  if (source?.documentName !== "Actor" || source.uuid === actor.uuid || source.pack) return null;
  if (!isGoods(item) || isNaturalAttack(item) || !(listsGoods(source) || isPlace(source)) || !listsGoods(actor)) return null;
  const { landed = [] } = await moveRow(source, actor, item);
  return { landed: landed.find((row) => row.name === item.name && row.type === item.type) ?? null };
}

/**
 * Whether a resolved document is a stored item.
 * @param {unknown} doc
 * @returns {doc is Item.Stored}
 */
const isItemDoc = (doc) => isRecord(doc) && doc["documentName"] === "Item" && typeof doc["id"] === "string";

/**
 * The item a bundle row names: its uuid, else the library item of the same
 * name and type (a shelf re-imported under new ids), else null. A bundle is
 * never the answer; core refuses to nest one.
 * @param {BundleRow} row
 * @returns {Promise<Item.Stored | null>}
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
 * @param {Item.Stored} bundle
 * @returns {Promise<{goods: object[], missing: string[]}>}
 */
export const goodsOfBundle = (bundle) => goodsOfRows(bundleRows(bundle));

/**
 * `goodsOfBundle` for rows already read off a bundle.
 * @param {BundleRow[]} rows
 * @returns {Promise<{goods: object[], missing: string[]}>}
 */
async function goodsOfRows(rows) {
  /** @type {object[]} */
  const goods = [];
  const missing = [];
  for (const row of rows) {
    const doc = await resolveBundleRow(row);
    const source = doc ? await describedGoods(doc) : null;
    if (!source) {
      missing.push(row.name || row.uuid);
      continue;
    }
    goods.push(...withVariations(goodsForRow(source.data, row.count), source.variations));
  }
  return { goods, missing };
}

/**
 * Open `bundle` onto `actor`: every row it lists arrives as the goods it names.
 * The bundle is read, never consumed; one in the sidebar or a compendium stays
 * where it is, as core's own drop leaves it.
 * @param {Actor.Stored} actor
 * @param {Item.Stored} bundle
 * @returns {Promise<{created: Item[], updated: Item[], missing: string[]}>}
 *   `missing` names the rows nothing resolved; every other row was delivered.
 */
export async function unpackBundle(actor, bundle) {
  const { goods, missing } = await goodsOfBundle(bundle);
  if (!goods.length) return { created: [], updated: [], missing };
  return { ...(await deliverItems(actor, goods, idsOf(goods))), missing };
}

/**
 * Open a bundle embedded on an actor into the goods it lists, then delete it.
 * The stack merges and a journal on the bundle land in one write, the copies
 * carry the bundle's id, and the bundle goes last, so a run that stops part-way
 * is finished by the next and nothing arrives twice (`unpackStage`). A bundle
 * with a row nothing resolves is left whole. The rows it folds into are read
 * and written in the goods turn.
 * @param {Item.Stored} bundle
 * @returns {Promise<{ok: boolean, stage: string|null, created: Item.Stored[], missing: string[]}>}
 */
export async function unpackEmbeddedBundle(bundle) {
  const actor = bundle.parent;
  const bundleId = bundle.id;
  if (!actor || !bundleId || bundle.type !== ITEM_TYPE.bundle) return { ok: false, stage: null, created: [], missing: [] };
  const { goods, missing } = await goodsOfBundle(bundle);
  return inGoodsTurn(async () => {
    const held = actor.items.map((i) => i.toObject());
    const stage = unpackStage(bundle.toObject(), held);
    /** @type {Item.Stored[]} */
    let created = [];
    if (stage === "fresh") {
      if (missing.length) return { ok: false, stage, created, missing };
      const plan = planEmbeddedUnpack(bundleId, goods, held, { coinInto: coinContainerOf(actor) });
      await actor.updateEmbeddedDocuments("Item", plan.updates);
      if (plan.creates.length) created = await actor.createEmbeddedDocuments("Item", plan.creates, { keepId: true });
    } else if (stage === "create") {
      const creates = journaledCreates(bundle.getFlag(LIB_ID, UNPACK_JOURNAL));
      if (creates.length) created = await actor.createEmbeddedDocuments("Item", creates, { keepId: true });
    }
    await actor.deleteEmbeddedDocuments("Item", [bundleId]);
    return { ok: true, stage, created, missing: [] };
  });
}
