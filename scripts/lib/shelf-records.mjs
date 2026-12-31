// @ts-check
/* global game */
/**
 * The world's record of each book: the journal the importer stages a book in,
 * read here by whatever opens a page of it. The importer writes these records.
 */
import { MODULE_ID } from "./constants.mjs";

/** The journal flag that marks a book's record: `{book, name, size}`. */
export const SHELF_FLAG = "shelf";

/** @typedef {{testUserPermission: (user: unknown, level: string) => boolean}} Permitted  What Foundry's ownership guards. */
/** @typedef {Permitted & {id: string, type: string, src: string | null}} ShelfPage  A page of a book's record. */
/**
 * A book's record as this file and the page links read it.
 * @typedef {Permitted & {
 *   id: string,
 *   isOwner: boolean,
 *   pages: {find: (test: (page: ShelfPage) => boolean) => ShelfPage | undefined},
 *   sheet: unknown,
 *   getFlag: (scope: string, key: string) => unknown,
 * }} ShelfJournal
 */

/** The world's journals, as records. */
const journals = () => /** @type {Iterable<ShelfJournal> & {get: (id: string) => ShelfJournal | undefined}} */ (/** @type {unknown} */ (game.journal));

/**
 * The mark a book's record carries, or undefined on any other journal.
 * @param {unknown} journal
 * @returns {{book?: string, name?: string, size?: number} | undefined}
 */
export const shelfStamp = (journal) => /** @type {ReturnType<typeof shelfStamp>} */ (/** @type {ShelfJournal} */ (journal).getFlag(MODULE_ID, SHELF_FLAG));

/**
 * The journal that holds one book, or null. A book can have more than one
 * record (a staging and a text-only record written at the same moment); the one
 * with a PDF page is the book's, and a text-only record answers only where no
 * staged one stands.
 * @param {unknown} bookId
 * @returns {ShelfJournal | null}
 */
export function shelfJournal(bookId) {
  /** @type {ShelfJournal | null} */
  let found = null;
  for (const journal of journals()) {
    if (shelfStamp(journal)?.book !== bookId) continue;
    if (shelfPage(journal)) return journal;
    found ??= journal;
  }
  return found;
}

/**
 * The PDF page of a shelf journal: the one that carries the staged path.
 * @param {unknown} journal
 * @returns {ShelfPage | null}
 */
export const shelfPage = (journal) => /** @type {ShelfJournal | null | undefined} */ (journal)?.pages.find((page) => page.type === "pdf") ?? null;

/**
 * Whether this seat may read a shelved book: its PDF page is open to the user
 * at Observer, the test a citation applies too. A player's client holds every
 * shelf journal, withheld or not, so the journal's presence is no answer.
 * @param {unknown} record a row of `shelf`
 * @returns {boolean}
 */
export function shelfReadable(record) {
  const { journalId } = /** @type {{journalId?: string | null}} */ (record);
  return shelfPage(journals().get(journalId ?? ""))?.testUserPermission(game.user, "OBSERVER") ?? false;
}

/**
 * Whether this seat may read a book's record, which is what makes its path and
 * its saved text this seat's to use: the PDF page's permission where the
 * journal has a page, else the journal's own, at Observer. A record that fails
 * answers no path and no pointer (`parsedBooks`), so a player reads nothing of
 * a journal the Judge has not shared.
 * @param {unknown} journal
 * @returns {boolean}
 */
export function recordReadable(journal) {
  const record = /** @type {ShelfJournal | null | undefined} */ (journal);
  return (shelfPage(record) ?? record)?.testUserPermission(game.user, "OBSERVER") ?? false;
}

/**
 * The world's staged books: bookId → { path, name, size, journalId }, read off
 * the shelf journals. A journal whose PDF page is gone stages no book: the page
 * is the record, so nothing else can vouch for a path. A journal holding saved
 * text alone is a world book (`worldBooks`) and has no entry here.
 * @returns {Record<string, {path: string, name: string, size: number, journalId: string}>}
 */
export function shelf() {
  /** @type {ReturnType<typeof shelf>} */
  const out = {};
  for (const journal of journals()) {
    const stamp = shelfStamp(journal);
    if (!stamp?.book || out[stamp.book]) continue;
    const path = shelfPage(journal)?.src;
    if (!path) continue;
    out[stamp.book] = { path, name: stamp.name ?? path.split("/").pop() ?? "", size: stamp.size ?? 0, journalId: journal.id };
  }
  return out;
}

/**
 * The books of the world this seat may read, staged or as saved text, by id.
 * @returns {string[]}
 */
export const readableRecords = () => [...journals()].filter((journal) => recordReadable(journal)).map((journal) => shelfStamp(journal)?.book ?? "").filter(Boolean);

/** Whether the world holds a record of any book. */
export const holdsBook = () => [...journals()].some((journal) => Boolean(shelfStamp(journal)?.book));

/**
 * Whether this seat may open the staged copy of a book.
 * @param {unknown} bookId
 * @returns {boolean}
 */
export const bookReadable = (bookId) => shelfReadable({ journalId: shelfJournal(bookId)?.id ?? null });
