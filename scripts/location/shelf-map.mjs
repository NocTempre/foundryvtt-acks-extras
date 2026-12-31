// @ts-check
/* global game */
/**
 * The map a place is, from the book's Adventure on the library's shelf: what
 * the place's sheet shows with no importer. Taking a map out is the importer's.
 */
import { LOCATION_TYPE, MODULE_ID } from "./constants.mjs";
import { REGISTRY } from "../lib/books.mjs";
import { citeFor } from "../lib/cites.mjs";
import { ADVENTURE_TYPE, BOOK_ADVENTURE_KIND } from "../lib/imported-items.mjs";
import { isWorldCopy, libraryPacks, shelfIndex } from "../lib/library.mjs";
import { mapParts } from "../lib/play-lookups.mjs";
import { claimIds, stampOf } from "../lib/source-stamp.mjs";

/** @typedef {{recipe: string, scene?: string, place?: string, part?: number, name?: string, page?: number}} MapRow  A map a stamp lists. */
/** @typedef {{kind?: string, book?: string, maps?: MapRow[]}} BookStamp  The stamp of a book's Adventure. */
/** @typedef {import("../lib/source-stamp.mjs").Stamp} Stamp */

/**
 * The maps a stamp lists for a place: the rows whose `place` is an id the
 * place answers for (`claimIds`) and which name no part of a place.
 * @param {BookStamp | null} stamp
 * @param {Stamp} flag the place's cookbook flag
 */
function placeMapRows(stamp, flag) {
  const ids = new Set(claimIds(flag));
  if (!ids.size || !Array.isArray(stamp?.maps)) return [];
  return stamp.maps.filter((m) => m.recipe && m.scene && ids.has(m.place ?? "") && !m.part);
}

/**
 * The listed map that is a place's own: the one of its rows (`placeMapRows`)
 * that `partOf` does not call a part. Several own maps, or none, answer null,
 * so no map is guessed.
 * @param {BookStamp | null} stamp
 * @param {Stamp} flag the place's cookbook flag
 * @param {(recipe: string) => boolean} [partOf]
 * @returns {MapRow | null} the stamp's row
 */
function placeMapRow(stamp, flag, partOf = () => false) {
  const own = placeMapRows(stamp, flag).filter((m) => !partOf(m.recipe));
  return own.length === 1 ? own[0] ?? null : null;
}

/**
 * Every world map carrying an extraction id, in the world's order: the imports,
 * where the world holds any (a twin, an import beside another, follows the
 * first), else the first copy (`isWorldCopy`). Empty where the world holds no
 * map for it.
 * @param {unknown} sceneId
 * @returns {Scene.Stored[]}
 */
export const heldMapsOf = (sceneId) => {
  const mine = game.scenes.filter((s) => /** @type {{getFlag: (scope: string, key: string) => {id?: string} | undefined}} */ (/** @type {unknown} */ (s)).getFlag(MODULE_ID, "cookbook")?.id === sceneId);
  const imports = mine.filter((s) => !isWorldCopy(s));
  return imports.length ? imports : mine.slice(0, 1);
};

/**
 * The world's map for an extraction id: an import before any copy of one
 * (`isWorldCopy`), or null. The first of `heldMapsOf`.
 * @param {unknown} sceneId
 */
export const heldMapOf = (sceneId) => heldMapsOf(sceneId)[0] ?? null;

/**
 * The stamp of every book's Adventure on a shelf this seat opens, by book id,
 * read off the shelves' indexes (`LIBRARY_INDEX_FIELDS` declares the stamp).
 * @returns {Promise<Map<string, BookStamp>>}
 */
export async function shelvedStamps() {
  /** @type {Map<string, BookStamp>} */
  const out = new Map();
  for (const pack of libraryPacks(ADVENTURE_TYPE)) {
    for (const row of (await shelfIndex(pack).catch(() => null))?.values() ?? []) {
      const stamp = /** @type {BookStamp | null} */ (stampOf(row));
      if (stamp?.kind === BOOK_ADVENTURE_KIND && stamp.book && !out.has(stamp.book)) out.set(stamp.book, stamp);
    }
  }
  return out;
}

/**
 * The citation of a page of a book's map, "" where the stamp holds no page.
 * @type {(bookId: string, page: number) => string}
 */
export const mapCite = (bookId, page) => (page ? citeFor(bookId, page) : "");

/**
 * The map a place of this world is, when a book's Adventure lists one for it
 * (`placeMapRow`): which book, the Adventure's scene id, its name and page
 * citation, and `worldId` where a Scene of this world already holds it. Null on
 * a seat that is no GM, for a place held in a compendium, and where the Adventure lists no
 * map of its own for the place.
 * @param {Actor} actor
 * @returns {Promise<{book: string, bookLabel: string, sceneId: string, name: string, cite: string, worldId: string|null}|null>}
 */
export async function placeMap(actor) {
  const flag = stampOf(/** @type {Parameters<typeof stampOf>[0]} */ (actor));
  if (!game.user.isGM || actor.pack || String(actor.type) !== LOCATION_TYPE || !flag) return null;
  for (const [book, stamp] of await shelvedStamps()) {
    if (!placeMapRows(stamp, flag).length) continue;
    const parts = await mapParts();
    const row = placeMapRow(stamp, flag, (extraction) => parts.has(extraction));
    if (!row?.scene) continue;
    const world = game.scenes.get(row.scene) ?? heldMapOf(row.recipe);
    const cite = mapCite(book, Number(row.page) || 0);
    return { book, bookLabel: /** @type {Record<string, {label: string}>} */ (REGISTRY)[book]?.label ?? book, sceneId: row.scene, name: [world?.name, row.name, cite].find(Boolean) ?? "", cite, worldId: world?.id ?? null };
  }
  return null;
}
