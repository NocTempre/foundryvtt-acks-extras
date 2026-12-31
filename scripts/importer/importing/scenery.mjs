// @ts-check
/* global game */
/**
 * The pictures of a book that show one place, body or map: the scene across a
 * place's or a faction's header, and picture pages in the book's journals. A
 * page that belongs to maps is the page Foundry opens as those scenes' notes.
 * It fills what is empty and leaves what a Judge set. A page is the Judge's
 * alone until it is shown.
 */
import { MODULE_ID } from "../constants.mjs";
import { journalCookbookId } from "../adventure-binding.mjs";
import { isOwnImport } from "../../lib/imported-items.mjs";
import { takeKeptId } from "../../lib/kept-ids.mjs";
import { bookPicture } from "./book-pictures.mjs";
import { rowsOfBook } from "./games.mjs";
import { lineOf, stampForEntry } from "./state.mjs";
import { heldDocs, importedActor, packFor } from "./target.mjs";
import { heldMapOf } from "../../location/shelf-map.mjs";

/** @typedef {import("./book-pictures.mjs").StatedPicture & {title?: string, group?: string, maps?: string[]}} Scenery a picture with a `title` is a page of the journal `group`, else the entry's own scene; `maps` are the maps it opens with */
/** @typedef {{cite?: string, meta?: {group?: string}, scenery?: Scenery[]}} SceneryRow */
/** @typedef {{id?: string, _id?: string, flags?: Record<string, {cookbook?: {id?: string}} | undefined>}} Flagged */
/** @typedef {Flagged & {pages: Iterable<Flagged>}} HeldJournal */
/** @typedef {HeldJournal & {createEmbeddedDocuments: (type: string, data: object[], options?: object) => Promise<unknown>}} OpenJournal */
/** @typedef {{journal?: unknown, update: (data: object) => Promise<unknown>}} HeldMap */

/** Where a picture page stands: after the pages of text, which are numbered in the order of the book. */
const LAST = 1_000_000;
const stamped = /** @type {(found: object, extra: object) => object} */ (/** @type {unknown} */ (stampForEntry));
/** @param {Flagged} doc */
const claimOf = ({ flags }) => flags?.[MODULE_ID]?.cookbook?.id;
/** @param {Flagged} doc */
const idOf = (doc) => doc.id ?? doc._id ?? null;

/**
 * Every picture of a book's entries, with the id its page answers to.
 * @param {string} bookId
 */
const sceneryOf = (bookId) => Object.entries(/** @type {Record<string, SceneryRow>} */ (rowsOfBook(bookId)))
  .flatMap(([id, { cite = "", meta, scenery = [] }]) => scenery.map((picture, i) => ({ id, cite, picture, page: `${id}.picture${i + 1}`, journal: journalCookbookId(bookId, picture.group ?? meta?.group ?? "") })));

/**
 * The scene across a place's or a faction's header, where it wears none.
 * @param {string} bookId
 * @param {string} id
 * @param {Scenery} picture
 */
async function wearScene(bookId, id, { page, box, size, crop }) {
  const actor = /** @type {{system: {banner?: string}, update: (data: object) => Promise<unknown>} | null} */ (/** @type {unknown} */ (await importedActor(id, { copies: false })));
  if (actor?.system.banner !== "") return;
  const path = await bookPicture(bookId, "scene", { page, ...(crop ? { crop } : { box, size }) });
  if (path) await actor.update({ "system.banner": path });
}

/**
 * Fill a book's scenes and picture pages, once its places and journals stand.
 * @param {unknown} book the book's id
 */
export async function fillScenery(book) {
  const bookId = /** @type {string} */ (book);
  const rows = sceneryOf(bookId);
  if (rows.length === 0) return;
  const pack = /** @type {string | null} */ (await /** @type {(type: string, line: unknown) => Promise<unknown>} */ (packFor)("JournalEntry", /** @type {(book: string) => unknown} */ (lineOf)(bookId)));
  /** @type {(pack: unknown) => Promise<unknown>} */
  const held = heldDocs;
  const journals = /** @type {OpenJournal[]} */ (/** @type {unknown} */ (pack ? await held(game.packs.get(pack)) : [...game.journal]));
  for (const { id, cite, picture, page, journal } of rows) {
    const { title, page: on, box, size, crop } = picture;
    if (!title) {
      await wearScene(bookId, id, picture);
      continue;
    }
    const holder = journals.find((one) => claimOf(one) === journal && isOwnImport(one));
    if (!holder || [...holder.pages].some((one) => claimOf(one) === page)) continue;
    const src = await bookPicture(bookId, "page", { page: on, ...(crop ? { crop } : { box, size }) });
    if (src) await holder.createEmbeddedDocuments("JournalEntryPage", [{ ...takeKeptId(page), name: title, type: "image", src, sort: LAST, flags: { [MODULE_ID]: { cookbook: stamped({}, { id: page, cite, book: bookId }) } } }], { keepId: true });
  }
}

/**
 * The page a map opens as its notes, among some journals.
 * @param {string} bookId
 * @param {string} mapId
 * @param {Iterable<HeldJournal>} journals
 * @returns {{journal: string | null, journalEntryPage: string | null} | null}
 */
function notesOfMap(bookId, mapId, journals) {
  const wanted = new Set(sceneryOf(bookId).filter(({ picture }) => picture.maps?.includes(mapId)).map(({ page }) => page));
  for (const journal of journals) {
    const page = [...journal.pages].find((one) => wanted.has(claimOf(one) ?? ""));
    if (page) return { journal: idOf(journal), journalEntryPage: idOf(page) };
  }
  return null;
}

/**
 * Give each map of a book's own set its picture page as its notes, unless it has notes.
 * @param {unknown} bookId
 * @param {unknown} scenes the maps' data
 * @param {unknown} journals the journals' data
 */
export function noteMaps(bookId, scenes, journals) {
  for (const scene of /** @type {(Flagged & {journal?: unknown})[]} */ (scenes)) {
    if (!scene.journal) Object.assign(scene, notesOfMap(/** @type {string} */ (bookId), claimOf(scene) ?? "", /** @type {HeldJournal[]} */ (journals)));
  }
}

/**
 * Open the world's maps of some books on their picture pages, where a map has no notes yet.
 * @param {unknown} jobs the maps an import made, each with its book
 */
export async function linkMapPages(jobs) {
  for (const bookId of new Set(/** @type {{bookId: string}[]} */ (jobs).map((job) => job.bookId))) {
    for (const mapId of new Set(sceneryOf(bookId).flatMap(({ picture }) => picture.maps ?? []))) {
      const map = /** @type {HeldMap | null} */ (/** @type {unknown} */ (heldMapOf(mapId)));
      const notes = map && !map.journal ? notesOfMap(bookId, mapId, /** @type {Iterable<HeldJournal>} */ (/** @type {unknown} */ (game.journal))) : null;
      if (map && notes) await map.update(notes);
    }
  }
}
