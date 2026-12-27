// @ts-check
/**
 * The open books: the source adapter that opens a book's file for this seat,
 * fingerprints it, holds it in the session (`ctx.sessionDocs`) and lets it go.
 * What leaves it is a verdict, a page count or a title, never what a page prints:
 * the presses read the pages. The saved text, this seat's own PDF and the notices
 * are handed in by `module.mjs`.
 */
import { REGISTRY, bookIsForm, bookIsSinglePage, identifyBook } from "./books.mjs";
import { saysSpreads, spreadsAmong } from "./book-match.mjs";
import { BookHandle, verifiedDoc, verifyDoc } from "./book-handle.mjs";
import { pressRead } from "./book-text.mjs";
import { MODULE_ID } from "./constants.mjs";
import { openBook, useTypography } from "./extract.mjs";
import { releaseDoc } from "./release-doc.mjs";
import { saidError, uiText } from "./ui-text.mjs";
import { claimBook, ctx } from "./importing/state.mjs";
import { readForm } from "../character-sheet/pdf/form.mjs";

/**
 * What a handle reads through on this seat, as `BookHandle` takes them.
 * @typedef {{parsed: import("./parsed-book.mjs").ParsedBooks, local: (bookId: string) => Promise<Blob|null>, onChange: (bookId: string) => void}} Wires
 */
/** @typedef {{doc: object, numPages: number, title: string}} Opened a document open for reading, its page count and its own title */
/** @typedef {Map<string, {doc: BookHandle, title: string}>} Sessions the books this seat has open, by id */

/** A share as a percentage. */
const PERCENT = 100;

const settle = /** @type {(doc: BookHandle|undefined, options: {prepare: boolean}) => Promise<boolean>} */ (verifyDoc);
const LABELS = /** @type {Record<string, {label: string, pages?: number}|undefined>} */ (/** @type {unknown} */ (REGISTRY));

/** @type {Sessions} */
const NONE = new Map();

/**
 * The books this seat has open; none before the module's context is set.
 * @returns {Sessions}
 */
const sessions = () => /** @type {{sessionDocs?: Sessions}|null} */ (/** @type {unknown} */ (ctx))?.sessionDocs ?? NONE;

/**
 * Whether an open file is the two-page-spread copy of a single-page book: its
 * title says so, or a page from its middle is wider than it is tall. A file of
 * the registered length is the single-page copy, whatever its title says.
 * @param {string} bookId
 * @param {Opened} opened
 * @returns {Promise<boolean>}
 */
async function isSpreads(bookId, { doc, numPages, title }) {
  if (numPages === LABELS[bookId]?.pages) return false;
  if (saysSpreads(title)) return true;
  const pdf = /** @type {{getPage: (n: number) => Promise<{getViewport: (o: {scale: number}) => {width: number, height: number}}>}} */ (doc);
  const { width, height } = (await pdf.getPage(Math.ceil(numPages / 2))).getViewport({ scale: 1 });
  return width > height;
}

/**
 * What a pick's report adds for files that are a book's two-page-spread copy:
 * which they are, and which copy to pick; "" with none.
 * @param {{name: string}[]} unmatched the picked files no book claimed
 * @param {string[]} pendingIds the books the pick could have filled
 * @param {Map<string, object>} matched the books it did fill
 * @returns {string}
 */
export const spreadsNote = (unmatched, pendingIds, matched) =>
  spreadsAmong(unmatched, pendingIds.filter((id) => !matched.has(id)))
    .map(({ bookId, name }) => ` ${uiText("pickedSpreads", { name, book: LABELS[bookId]?.label ?? bookId })}`)
    .join("");

/**
 * Log a file that did not open: a refusal in this module's own words is an
 * answer and is logged as one, and anything else is an error with its stack.
 * @param {string} what
 * @param {Error & {said?: boolean}} error
 */
export function logUnopened(what, error) {
  if (error.said) console.info(`${MODULE_ID} | ${what}: ${error.message}`);
  else console.error(`${MODULE_ID} | ${what}`, error);
}

/**
 * Open a PDF's bytes as `bookId` and fingerprint them: the one open every path
 * to a book shares (a connect, a staging, the handle's first read).
 *
 * A file that fingerprints as another book in the registry is never read into
 * this one; edition drift stays a warning (see identifyBook). A printed copy
 * of a form has the same pages and no fields, and is refused too, as is the
 * two-page-spread copy of a book read from its single-page one. A refused
 * file's document is released before the error is thrown.
 * See docs/importer/DECISIONS.md, "Position is not evidence, and a file that is another book is refused (2026-08-11)".
 *
 * @param {string} bookId
 * @param {ArrayBuffer} buffer
 * @returns {Promise<Opened>} a document tagged with the book's typography
 */
export async function openChecked(bookId, buffer) {
  const { doc, numPages, title } = await openBook(buffer);
  try {
    const actualId = /** @type {string|null|undefined} */ (identifyBook(numPages, title));
    if (actualId && actualId !== bookId) {
      const err = saidError("connectWrongBook", {
        book: LABELS[bookId]?.label ?? bookId,
        actual: LABELS[actualId]?.label ?? actualId,
      });
      err.wrongBook = actualId;
      throw err;
    }
    if (bookIsForm(bookId)) {
      const { isForm, share } = await readForm(doc);
      if (!isForm) throw saidError("connectNotForm", { book: LABELS[bookId]?.label ?? bookId, share: Math.round(share * PERCENT) });
    }
    if (bookIsSinglePage(bookId) && (await isSpreads(bookId, { doc, numPages, title }))) {
      throw saidError("connectSpreads", { book: LABELS[bookId]?.label ?? bookId });
    }
  } catch (error) {
    await releaseDoc(doc);
    throw error;
  }
  // Tagged before anything reads a page: an untagged read uses the wrong size
  // ladder and leaves the book's ligatures encoded.
  useTypography(doc, bookId);
  return { doc, numPages, title };
}

/**
 * A handle for a book: the saved text's page count and label (the registry
 * row's until one is made) until a live open reports the file's own, the book's
 * typography from the first page read, and `openChecked` as the open that
 * fingerprints. `src` is where the file can be fetched again, null for a file
 * only this seat holds and for a book whose record has no PDF page.
 * @param {string} bookId
 * @param {string|null} src
 * @param {Wires} wires
 * @returns {BookHandle}
 */
export function bookHandle(bookId, src, { parsed, local, onChange }) {
  const row = LABELS[bookId];
  const handle = new BookHandle({
    bookId,
    src,
    numPages: row?.pages ?? 0,
    title: row?.label ?? bookId,
    open: (/** @type {ArrayBuffer} */ buffer) => openChecked(bookId, buffer),
    parsed,
    local,
    onChange,
  });
  useTypography(handle, bookId);
  return handle;
}

/**
 * Open a book's bytes and hold them: the session's handle for the book, or a new
 * one, takes the open document and is verified from then on.
 *
 * @param {string} bookId
 * @param {ArrayBuffer} buffer
 * @param {string|null} src the path the bytes were fetched from, null for a file only this seat holds
 * @param {Wires} wires
 * @returns {Promise<{numPages: number, title: string}>}
 */
export async function connectBytes(bookId, buffer, src, wires) {
  const { doc, numPages, title } = await openChecked(bookId, buffer);
  const held = sessions().get(bookId)?.doc;
  const handle = held?.isBookHandle ? held : bookHandle(bookId, src, wires);
  handle.adopt({ doc, numPages, title, src });
  sessions().set(bookId, { doc: handle, title });
  return { numPages, title };
}

/**
 * Lets go of a document taken out of the session; one that refuses is a console warning.
 * @param {string} bookId
 * @param {object|null|undefined} doc
 */
export async function releaseBook(bookId, doc) {
  try {
    await releaseDoc(doc);
  } catch (error) {
    console.warn(`${MODULE_ID} | ${bookId} could not be released`, error);
  }
}

/**
 * Make a book's saved text again (`module.mjs` `readBookText`): through the book's
 * handle where it has one, so its refusal and saved text follow the result.
 *
 * @param {string} bookId
 * @param {object} o
 * @param {Wires["parsed"]} o.parsed
 * @param {() => unknown} o.pictures saves the book's picture reads again, in the
 *   background: the text is the press's result and never waits for them
 * @param {Parameters<typeof pressRead>[0]["notify"]} o.notify
 */
export function readAgain(bookId, { parsed, pictures, notify }) {
  const doc = sessions().get(bookId)?.doc;
  return pressRead({
    bookId,
    reread: async () => {
      const made = await (doc?.isBookHandle ? doc.reread() : parsed.prepare(bookId, { force: true }));
      pictures();
      return made;
    },
    canRead: parsed.canParse(bookId),
    reading: parsed.reading(bookId),
    notify,
  });
}

/**
 * Whether a book's file has been opened and fingerprinted and is still held, which
 * is what a delete may rest on: a book only registered at join is not (see
 * `BookHandle`). Settled by `verifyBooks` before the delete is asked.
 * @param {string|null|undefined} book
 * @returns {boolean}
 */
export const bookVerified = (book) => Boolean(verifiedDoc(sessions().get(book ?? "")?.doc));

/**
 * Open and fingerprint each of `books` on this seat, in parallel, so `bookVerified` has its answer.
 * A book that fails stays unverified. It never parses and never writes (no upload, no pointer),
 * so a check made ahead of a confirm leaves the world as it was when the answer is No; the
 * first read after a Yes makes the saved text.
 * @param {(string|null|undefined)[]} books
 * @returns {Promise<void>}
 */
export async function verifyBooks(books) {
  await Promise.all([...new Set(books)].map((book) => settle(sessions().get(book ?? "")?.doc, { prepare: false })));
}

/**
 * Whether `bookId` is on this seat and its file opens and fingerprints: `verifyBooks`, then `bookVerified`.
 * @param {string} bookId
 */
export async function verifiedBook(bookId) {
  await verifyBooks([bookId]);
  return bookVerified(bookId);
}

const bookIn = /** @type {(id: string) => string|null|undefined} */ (claimBook);

/**
 * The book a stored claim is read from, null where it names none.
 * @param {unknown} id as a document's flags hold it
 * @returns {string|null}
 */
function bookOfClaim(id) {
  return typeof id === "string" ? bookIn(id) ?? null : null;
}

/**
 * `verifyBooks` for the books the claims `ids` are read from.
 * @param {unknown[]} ids
 */
export const verifyClaims = (ids) => verifyBooks(ids.map((id) => bookOfClaim(id)));

/**
 * Whether an entry can be read back on this seat: false only when the entry
 * names its book and that book is not verified here (`bookVerified`). Callers
 * await `verifyClaims` first. See docs/importer/DECISIONS.md, "A closed book
 * is refused, not rebuilt."
 * @param {unknown} id
 * @returns {boolean}
 */
export const readableHere = (id) => {
  const book = bookOfClaim(id);
  return !book || bookVerified(book);
};
