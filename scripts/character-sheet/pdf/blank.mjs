/**
 * Where an export's blank form comes from: the official fillable sheet, put
 * on the server or connected on a seat the way every book is (Your Books).
 */
import { BOOKS } from "../../lib/books.mjs";
import { bookReadable, shelfJournal, shelfPage } from "../../lib/shelf-records.mjs";
import { rememberedBooks } from "../../lib/seat-books.mjs";

/** @typedef {{bookOpen?: (id: string) => boolean, bookBytes?: (id: string) => Promise<Uint8Array | null | undefined>, load?: () => Promise<unknown>, bookStatus?: () => unknown}} Importer  What this window asks of `acksExtras.importer`. */

/** The importer's book id for the official fillable sheet. */
export const SHEET_BOOK = "sheet";

/**
 * Whether an export has a sheet to write into: the staged one, or one the
 * importer holds open on this seat.
 * @param {Importer | null | undefined} importer `acksExtras.importer`
 * @returns {boolean}
 */
export const sheetOpen = (importer) => bookReadable(SHEET_BOOK) || Boolean(importer?.bookOpen?.(SHEET_BOOK));

/**
 * Whether only this browser knows where the sheet is, so the importer has to
 * be loaded to open it.
 * @param {Importer | null | undefined} importer `acksExtras.importer`
 * @returns {Promise<boolean>}
 */
export const sheetOnSeat = async (importer) => !sheetOpen(importer) && (await rememberedBooks()).includes(SHEET_BOOK);

/**
 * The official sheet an export writes into: a fresh copy of the staged file,
 * else of the one the importer holds open on this seat.
 * @param {Importer | null | undefined} importer `acksExtras.importer`
 * @returns {Promise<{bytes: Uint8Array, label: string}|null>} null when it is not open
 */
export async function blankSheet(importer) {
  const path = bookReadable(SHEET_BOOK) ? shelfPage(shelfJournal(SHEET_BOOK))?.src : null;
  const staged = path ? await fetch(path).catch(() => null) : null;
  const open = importer?.bookOpen?.(SHEET_BOOK) ? await importer.bookBytes?.(SHEET_BOOK) : null;
  const bytes = staged?.ok ? new Uint8Array(await staged.arrayBuffer()) : open;
  return bytes?.length ? { bytes, label: BOOKS[SHEET_BOOK].label } : null;
}
