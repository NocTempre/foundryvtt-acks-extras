// @ts-check
/* global game, console */
/** What the importer left in this world, found by the entry it was made from. */
import { MODULE_ID } from "./constants.mjs";
import { isWorldCopy, libraryPackLabel, libraryRows, pickCarrier, shelfIndex } from "./library.mjs";
import { answersFor, claimIds, stableDocId, stampOf } from "./source-stamp.mjs";

/** What the label of every pack the importer made opens with. */
const LABEL_PREFIX = libraryPackLabel("");

/**
 * This module's flags on a document or an index row.
 * @param {unknown} doc
 * @returns {Record<string, unknown>}
 */
const flagsOf = (doc) => /** @type {{flags?: Record<string, Record<string, unknown> | undefined>}} */ (doc).flags?.[MODULE_ID] ?? {};

/**
 * Whether a document or an index row stands under the id the import derives from a claim it answers for. On the
 * library's own shelves that alone makes it the import's, whatever it was built from.
 * @param {unknown} doc
 * @returns {boolean}
 */
export function underOwnId(doc) {
  const row = /** @type {{_id?: string, id?: string}} */ (doc);
  const at = row._id ?? row.id;
  return claimIds(flagsOf(doc)["cookbook"]).some((id) => stableDocId(id) === at);
}

/**
 * Whether a document or an index row is the import's own: it stands under the id the import derives from a claim it
 * answers for. A copy takes another id and keeps the stamp, so it is not; nor is a copy laid in the world under the
 * library's id (`isWorldCopy`).
 * @param {unknown} doc
 * @returns {boolean}
 */
export function isOwnImport(doc) {
  return underOwnId(doc) && !isWorldCopy(/** @type {Parameters<typeof isWorldCopy>[0]} */ (doc));
}

/** The document types an entry can be imported as, asked in this order. */
const TYPES = ["Actor", "Item", "RollTable"];

/** The document type the shelf holds. */
export const ADVENTURE_TYPE = "Adventure";

/** The cookbook kind a book's Adventure carries. */
export const BOOK_ADVENTURE_KIND = "kind.bookAdventure";

/** Every kind the import hooks steer; any other Adventure imports as core imports it. */
export const ADVENTURE_KINDS = Object.freeze([BOOK_ADVENTURE_KIND]);

/**
 * Whether this Adventure is one the importer wrote, of a kind the import hooks steer.
 * @param {unknown} adventure
 * @returns {boolean}
 */
export const isCookbookAdventure = (adventure) => ADVENTURE_KINDS.includes(/** @type {string} */ (stampOf(/** @type {Parameters<typeof stampOf>[0]} */ (adventure))?.["kind"]));

/**
 * Every world pack of a type this module owns, whatever line it holds. The
 * read counterpart of `packFor`: a presence check asks every shelf.
 * @param {unknown} type
 */
export const ourPacksOfType = (type) =>
  game.packs.filter(
    (p) =>
      p.metadata.packageType === "world"
      && p.documentName === type
      && p.metadata.label.startsWith(LABEL_PREFIX),
  );

/**
 * The import's own documents in the sidebar (`isOwnImport`), where a write
 * lands that found no pack. Never the class templates' own copies, which
 * inherit the definition's cookbook id.
 * @param {unknown} type
 * @returns {(Actor | Item | JournalEntry | RollTable)[]}
 */
export const sidebarImports = (type) => {
  /** @type {Record<string, Iterable<Actor | Item | JournalEntry | RollTable>>} */
  const held = { Actor: game.actors, Item: game.items, JournalEntry: game.journal, RollTable: game.tables };
  const world = held[String(type)];
  return [...(world ?? [])].filter(
    (d) => isOwnImport(d) && !flagsOf(d)["templatePart"],
  );
};

/**
 * The stamp and uuid of every imported Item, from the shelves' indexes with no
 * document loaded: the shelves first, in `ourPacksOfType` order, then the
 * sidebar's imports. A class template's part never answers, and a shelf whose
 * index cannot be read is skipped.
 * @yields {{stamp: Record<string, unknown>, uuid: string}}
 */
async function* importedItemStamps() {
  for (const pack of ourPacksOfType("Item")) {
    const index = await shelfIndex(/** @type {import("./library.mjs").LibraryPack} */ (/** @type {unknown} */ (pack))).catch((/** @type {unknown} */ error) => {
      console.warn(`${MODULE_ID} | index of ${pack.collection} unreadable`, error);
      return null;
    });
    for (const row of index?.values() ?? []) {
      const stamp = stampOf(row);
      if (stamp && isOwnImport(row) && !flagsOf(row)["templatePart"]) yield { stamp, uuid: row.uuid ?? `Compendium.${pack.collection}.Item.${row._id}` };
    }
  }
  for (const doc of sidebarImports("Item")) yield { stamp: stampOf(/** @type {Parameters<typeof stampOf>[0]} */ (/** @type {unknown} */ (doc))) ?? {}, uuid: doc.uuid };
}

/**
 * The uuid of the imported item for a cookbook id, or null: what a binding that
 * only links to the item asks. An id another document absorbed on merge answers
 * with the document that took it.
 * @param {unknown} id
 * @returns {Promise<string | null>}
 */
export async function importedItemUuid(id) {
  if (!id) return null;
  for await (const { stamp, uuid } of importedItemStamps()) if (answersFor(stamp, id)) return uuid;
  return null;
}

/**
 * The uuid of every imported item, by each id it answers for.
 * @returns {Promise<Map<string, string>>}
 */
export async function importedItemUuids() {
  const out = new Map();
  for await (const { stamp, uuid } of importedItemStamps()) for (const id of claimIds(stamp)) if (!out.has(id)) out.set(id, uuid);
  return out;
}

/**
 * The documents entries were imported as, by entry id: its own, or the family's that holds it as a variant. A world's copy answers for none.
 * @param {string[]} ids
 * @param {(id: string) => {family: string} | null} [familyOf] the family an entry is folded into
 * @returns {Map<string, {uuid: string, name: string, type: string}>}
 */
export function importedAs(ids, familyOf = () => null) {
  const claims = new Map(ids.map((id) => [id, [id, familyOf(id)?.family ?? ""].filter(Boolean)]));
  const asked = new Set([...claims.values()].flat());
  /** @type {Map<string, {uuid: string, name: string, type: string}>} */
  const found = new Map();
  for (const type of TYPES) {
    const rows = libraryRows(type, (row) => claimIds(stampOf(row)).some((/** @type {string} */ id) => asked.has(id)));
    for (const [id, names] of claims) {
      const row = found.has(id) ? null : names.map((claim) => pickCarrier(rows, claim, { original: true })).find(Boolean);
      if (row?.uuid) found.set(id, { uuid: row.uuid, name: row.name ?? "", type });
    }
  }
  return found;
}

/** `cookbook-items` (docs/lib/API.md): the Item made of a cookbook entry, an id merged into another document included. */
export const cookbookItemsProvider = Object.freeze({
  documentOf: async (/** @type {string} */ id) => {
    const uuid = await importedItemUuid(id);
    return uuid ? { uuid } : null;
  },
});
