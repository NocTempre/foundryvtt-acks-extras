/**
 * Importing runtime: a book's magic items (`kind.magicItem`), each a core item
 * built from its page.
 *
 * The category vocabulary and the core type it maps to are plain constants the
 * register lint imports; the rest is the import step (`cookbookImportMagicItems`)
 * and the creation data of one item (`magicItemData`). The facade ../importing.mjs
 * re-exports what the rest of the module imports by name. A page is read through
 * the entry press and `transforms/magic-item-records.mjs`; `magicItemData` binds
 * the node it yields.
 */
import { noteLost } from "../blank-reads.mjs";
import { MODULE_ID, LANG_PREFIX, DEFAULT_IMG } from "../constants.mjs";
import { entryText } from "../prose.mjs";
import { REPAIR, countRepair, unrepaired } from "../refresh.mjs";
import { printedNameOf } from "../printed-name.mjs";
import { bindPatch, magicItemPairs, pairStep, takeoverPatch, writesOver } from "../magic-item-pair.mjs";
import { pressEntry } from "../entry-press.mjs";
import { progressBar } from "../progress.mjs";
import { BOOKS } from "../books.mjs";
import { data, ctx, cookbookEntry, entriesOfKind } from "./state.mjs";
import { listed, repairFromPress } from "./entry-import.mjs";
import { passedOver } from "./read.mjs";
import * as magicItemRecords from "../transforms/magic-item-records.mjs";
import { createDoc, claimImport, importedItem, importedItemUuid, targetFolder } from "./target.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";
import { sourceStamp } from "../../lib/source-stamp.mjs";
import { REGISTER_ORIGIN } from "../../lib/magic-vocab.mjs";
import { FLAG_MAGIC_ITEM } from "../../magic/item-power.mjs";
import { importNotice, notice, said, tallied } from "../notice.mjs";

/**
 * The magic-item categories a register row's `meta.category` names: the keys of
 * the engine's classic item lists, which ship already.
 */
export const MAGIC_CATEGORIES = Object.freeze(["potions", "rings", "scrolls", "implements", "misc", "swords", "weapons", "armors"]);

/** The core item type each category is built as; every category not listed is a plain item. */
export const CATEGORY_CORE_TYPE = Object.freeze({ swords: "weapon", weapons: "weapon", armors: "armor" });

/**
 * The markets kind of each category the item's own core type does not say (`magicKindOf`).
 * @type {Readonly<Record<string, string>>}
 */
const CATEGORY_KIND = Object.freeze({ potions: "potion", scrolls: "scroll" });

/**
 * Where an item of a category is worn, for one whose name does not tell.
 * @type {Readonly<Record<string, string>>}
 */
const CATEGORY_SLOT = Object.freeze({ rings: "ring" });

/** The core item type of a category (`item` for any not mapped). */
export const coreTypeOf = (category) => CATEGORY_CORE_TYPE[category] ?? "item";

/** The core item type a row's own `meta.category` gives it. */
export const rowCoreType = (/** @type {unknown} */ entry) => String(coreTypeOf(metaOf(entry).category));

/**
 * The two figures a header line prints, as the kind's locators name them: the
 * base cost is the item's listed price (`system.cost`), the apparent value a
 * leaf of the markets flag.
 */
export const MARKET_FIGURES = Object.freeze(["baseCostGp", "apparentValueGp"]);

/** Every magic item the open or closed books introduce, as `[id, entry]` rows: a source of the entry picker. */
export const magicItemEntries = () => [...entriesOfKind(data.books, "kind.magicItem")];

/**
 * Each book's magic-item entries by key, `{<book id>: {<itemKey>: <entry id>|null}}`:
 * the key a compiled entry carries (`key`) and every spelling it is also named by
 * (`alsoKeys`). A key that two entries of one book answer for maps to null, so a
 * row never links to the wrong entry. Pure over `books`, a map of book id to
 * cookbook (`{entries}`); the loaded books by default.
 */
export function keysByBook(books = data.books) {
  const out = {};
  for (const [bookId, cb] of books instanceof Map ? books : Object.entries(books ?? {})) {
    const index = (out[bookId] = {});
    for (const [id, e] of Object.entries(cb?.entries ?? {})) {
      if (e?.kind !== "kind.magicItem") continue;
      for (const key of [e.key, ...(e.alsoKeys ?? [])]) {
        if (!key) continue;
        index[key] = Object.hasOwn(index, key) && index[key] !== id ? null : id;
      }
    }
  }
  return out;
}

/**
 * The `cookbook-items` service (docs/lib/API.md): `documentOf(id)` answers the
 * Item the importer made of a cookbook entry, an id merged into another document
 * included, as `{uuid}`, or null when none stands. The magic-item roller asks it
 * to fill the rolled item's `uuid`.
 */
export const cookbookItemsProvider = Object.freeze({
  documentOf: async (id) => {
    const uuid = await importedItemUuid(id);
    return uuid ? { uuid } : null;
  },
});

/**
 * What a row says of its item apart from the page.
 * @param {unknown} entry
 * @returns {{category?: string, slot?: string}}
 */
const metaOf = (entry) => /** @type {{meta?: ReturnType<typeof metaOf>}} */ (entry).meta ?? {};

/**
 * The powers an executed page gives its item, each marked as the register's.
 * @param {unknown} node
 * @returns {object[]}
 */
export const powersRead = (node) => (/** @type {{fields?: {effects?: {field?: string, unread?: unknown}[]}}} */ (node).fields?.effects ?? []).filter((spec) => spec.field === "power").map(({ field: _field, unread: _unread, ...power }) => ({ ...power, origin: REGISTER_ORIGIN }));

/**
 * The creation data of one magic item, from its executed page. The whitelist is
 * the name (read from the page, else the row's label), the description, the
 * place it is worn (the row's `meta.slot`, else its category's), the item's powers (`magic/item-power.mjs`) and the two located figures; whatever else the executor's scans produced for the
 * entry (other `effects`, `defenses`, `rolls`, a derived key) is never read. The
 * base cost is the item's listed price (`system.cost`, the one store of a magic
 * item's worth); the markets flag holds `magic: true`, a potion's or scroll's kind
 * and the located apparent value. A figure the page did not give is absent, never 0: with no base cost
 * the item's cost is core's initial, and a repair leaves a price a Judge set. The
 * figures are also recorded in the cookbook stamp (`read.markets`, and `read.cost`
 * for the price), where a repair finds what the import last wrote. The core
 * type comes from the row's `meta.category`; the
 * rarity, the cursed mark and the play marks are not built here. `folder` is
 * the created item's; a repair writes none. Exported for the offline suite;
 * Foundry-free.
 */
export function magicItemData(bookId, id, entry, node, folder = null) {
  const located = {};
  for (const spec of node.fields?.values ?? []) {
    if (MARKET_FIGURES.includes(spec?.field) && Number.isFinite(spec.amount)) located[spec.field] = spec.amount;
  }
  // An item's powers are the register's own rows, so a repair rewrites them and holds one a Judge changed.
  const powers = powersRead(node);
  const { baseCostGp, ...figures } = located;
  const { category = "", slot = CATEGORY_SLOT[category] } = metaOf(entry);
  const kind = CATEGORY_KIND[category];
  const marketFigures = { ...(kind ? { kind } : {}), ...figures };
  const read = {
    ...(Object.keys(marketFigures).length ? { markets: { ...marketFigures } } : {}),
    ...(baseCostGp !== undefined ? { cost: baseCostGp } : {}),
  };
  const flags = {
    cookbook: sourceStamp({
      id, book: bookId, kind: entry.kind, cite: entry.cite,
      ...(Object.keys(read).length ? { read } : {}),
    }, { run: false }),
    markets: { magic: true, ...marketFigures },
    ...(slot ? { gear: { slots: [slot] } } : {}),
    ...(powers.length ? { [FLAG_MAGIC_ITEM]: { powers } } : {}),
  };
  return {
    name: printedNameOf(node, entry.name),
    type: coreTypeOf(category),
    img: DEFAULT_IMG.ITEM,
    folder,
    system: {
      description: entryText(node, id, entry.cite), subtype: "item", quantity: 1, weight: 0, weight6: 0,
      ...(baseCostGp !== undefined ? { cost: baseCostGp } : {}),
    },
    flags: { [MODULE_ID]: flags },
  };
}

/** The magic-item entries' spec for `listed`: the transform's list of books. */
const MAGIC_ITEM_SPEC = Object.freeze({
  label: "magic items",
  noun: "magic item",
  serves: magicItemRecords.serves,
});

/**
 * Magic items a book prints (`kind.magicItem`): each becomes a core item named
 * and described from the page, filed in its book's folder of its category in
 * the book's line's Item pack. `books` narrows the run to the open books it
 * names; without it every open book's items are imported; `only` narrows it to
 * a set of ids. An item the world holds is passed as already present, and
 * written over in place where a `repair` tally is given (`REPAIR.magicItem`).
 * A book that prints magic items but is not open on this seat is named once in
 * the closing notice's passed-over clause, never counted by entry: the step runs
 * in every Import Everything, and a world without the book hears one line of it,
 * where a Judge who forgot to connect it learns why nothing came. A book open
 * here whose file cannot be read is counted into the same notice's passed-over
 * lines; `refused` is only the pages that no longer match the cookbook.
 *
 * An item two books print is one document (`meta.revisedBy`, `pairStep`): the
 * later book's rows go first, an earlier book's row whose later row is open is
 * not built but joins that document (made from the later row where none stands),
 * and a later row meeting the earlier book's document writes its build over it
 * in place (`REPAIR.magicItem`: the uuid, a Judge's edits and play's fields stay).
 * @returns {Promise<{made: number, already: number, refused: number, taken: number, created: {items: string[]}}>}
 */
export async function cookbookImportMagicItems({ books = null, only = null, repair = null } = {}) {
  if (!game.user.isGM) return notifyGuidance("warn", notice("gmOnly"));
  const wanted = books ? new Set(books) : null;
  const openBooks = [...data.books.keys()].filter((b) => ctx.sessionDocs.has(b) && (!wanted || wanted.has(b)));
  const prints = (bookId) => Object.entries(data.books.get(bookId).entries ?? {}).some(([id, entry]) => entry.kind === "kind.magicItem" && (!only || only.has(id)));
  const closedBooks = [...data.books.keys()].filter((b) => !ctx.sessionDocs.has(b) && (!wanted || wanted.has(b)) && prints(b));
  const closedClause = closedBooks.length ? said("closedBooks", { books: closedBooks.map((b) => BOOKS[b]?.label ?? b).join(", ") }) : "";
  const jobs = [];
  for (const bookId of openBooks) {
    for (const [id, entry] of Object.entries(data.books.get(bookId).entries ?? {})) {
      if (entry.kind === "kind.magicItem" && (!only || only.has(id)) && listed(MAGIC_ITEM_SPEC, id)) jobs.push({ bookId, id, entry });
    }
  }
  // The later printing goes first, so an earlier row finds its document made.
  const pairs = magicItemPairs(data.books);
  jobs.sort((a, b) => Number(pairs.get(b.id)?.later === b.id) - Number(pairs.get(a.id)?.later === a.id));
  const counts = { made: 0, already: 0, refused: 0, taken: 0, created: { items: [] } };
  // An entry whose book has no readable file on this seat is passed over and said as one clause; only a page that did not match is refused.
  const passed = passedOver();
  const owedNow = () => passed.closed + passed.needsPdf;
  if (!jobs.length) {
    if (closedClause) ui.notifications.info(importNotice("magicItems", 0, 0, [closedClause]));
    return counts;
  }
  const bar = progressBar(game.i18n.localize(`${LANG_PREFIX}.ui.progressMagicItems`), jobs.length);
  try {
    for (const { bookId, id, entry } of jobs) {
      bar.step(entry.name);
      const owedBefore = owedNow();
      const pair = pairs.get(id);
      const docs = new Map();
      for (const x of new Set([id, pair?.earlier, pair?.later].filter(Boolean))) {
        const doc = await importedItem(x);
        if (doc) docs.set(x, doc);
      }
      const { step, from, to } = pairStep(pairs, id, {
        held: (x) => (docs.has(x) ? docs.get(x).toObject() : null),
        open: (b) => ctx.sessionDocs.has(b),
      });
      if (step === "bind") {
        counts.already++;
        await bindOnto(docs.get(to), id);
        continue;
      }
      if (step === "defer") {
        const target = cookbookEntry(to);
        const doc = target
          ? await claimImport(to, () => importMagicItem(to.split(".", 1)[0], to, target.entry, passed)).catch((error) => {
              noteLost(to);
              console.error(`${MODULE_ID} | magic item ${to} failed`, error);
              return null;
            })
          : null;
        if (doc) {
          counts.made++;
          counts.created.items.push(doc.uuid);
          await bindOnto(doc, id);
        } else if (owedNow() === owedBefore) counts.refused++;
        continue;
      }
      if (step === "takeover") {
        const held = docs.get(from);
        const result = await repairFromPress(held, id, (node) => magicItemData(bookId, id, entry, node), REPAIR.magicItem, repair, magicItemRecords.nodeOf);
        if (result === "book-closed" || result === "needs-pdf") {
          passed.count(result);
          continue;
        }
        if (typeof result === "string" || result?.refused) {
          counts.refused++;
          continue;
        }
        const category = game.i18n.localize(`${LANG_PREFIX}.magicItems.category.${entry.meta?.category}`);
        const laterFolder = await targetFolder("Item", bookId, category);
        // A folder of another pack is dropped by core, which leaves the item at its pack's root: the item stays filed where it is.
        const folder = laterFolder && (laterFolder.pack ?? null) === (held.pack ?? null) ? laterFolder.id : null;
        const filedUnder = (await targetFolder("Item", from.split(".", 1)[0], category))?.id ?? null;
        const patch = takeoverPatch(held.toObject(), { id, book: bookId, folder }, { id: from, folder: filedUnder });
        if (Object.keys(patch).length) await held.update(patch);
        counts.taken++;
        continue;
      }
      const have = docs.get(id) ?? null;
      if (have) {
        counts.already++;
        // A document standing under another claim (the later printing's) is that book's to repair.
        if (!writesOver(have.toObject(), id)) continue;
        if (unrepaired(repair, have)) {
          countRepair(repair, await repairFromPress(have, id, (node) => magicItemData(bookId, id, entry, node), REPAIR.magicItem, repair, magicItemRecords.nodeOf));
        }
        continue;
      }
      const doc = await claimImport(id, () => importMagicItem(bookId, id, entry, passed)).catch((error) => {
        noteLost(id);
        console.error(`${MODULE_ID} | magic item ${id} failed`, error);
        return null;
      });
      if (doc) {
        counts.made++;
        counts.created.items.push(doc.uuid);
      } else if (owedNow() === owedBefore) counts.refused++;
    }
  } finally {
    bar.finish();
  }
  notifyFault(counts.refused ? "warn" : "info",
    importNotice("magicItems", counts.made, counts.already, [tallied("takenOver", counts.taken), repair ? said("repaired") : "", tallied("refused", counts.refused), ...passed.lines, closedClause]),
  );
  return counts;
}

/** Records on a held item document that it answers for the earlier printing's id too (`bindPatch`). */
async function bindOnto(doc, earlierId) {
  const patch = bindPatch(doc.toObject(), { id: earlierId });
  if (Object.keys(patch).length) await doc.update(patch);
}

/**
 * One magic item created from its page (`magicItemData`), or null when none was read. A book with no
 * readable file on this seat (`book-closed`, `needs-pdf`) is counted into `passed`; only a page that
 * no longer matches the cookbook is a fault.
 */
async function importMagicItem(bookId, id, entry, passed) {
  const press = await pressEntry(id);
  const node = magicItemRecords.nodeOf(press, id);
  if (!node) {
    if (press.reason === "book-closed" || press.reason === "needs-pdf") return passed.count(press.reason);
    notifyFault("warn", notice("pageMismatch", { name: entry.name }));
    return null;
  }
  const category = game.i18n.localize(`${LANG_PREFIX}.magicItems.category.${entry.meta?.category}`);
  const folder = (await targetFolder("Item", bookId, category))?.id ?? null;
  return createDoc(Item, magicItemData(bookId, id, entry, node, folder));
}
