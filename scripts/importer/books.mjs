/**
 * What the importer asks of a book: the fingerprint a picked PDF is known by, the
 * picture files beside the books, and the shelf and layout each book takes.
 * The registry itself is `lib/books.mjs`.
 */
import { BOOKS, REGISTRY } from "../lib/books.mjs";

export { BOOKS, REGISTRY } from "../lib/books.mjs";
export { booksOfCite, citeFor, parseCite } from "../lib/cites.mjs";

/**
 * The tag that tells apart two books' things of one name: "(XX)", set after the name
 * and a space, as `reconcileByName` writes it.
 * @param {string} bookId
 * @returns {string}
 */
export const bookTag = (bookId) => `(${/** @type {Record<string, {short?: string}>} */ (REGISTRY)[bookId]?.short ?? bookId})`;

/**
 * The picture-file sources, beside `REGISTRY` and never inside it: a book is a
 * PDF with pages, and every reader of `BOOKS` assumes one. A source's `files`
 * are the copies a Judge may hold, keyed by the audience each is for (`judge`,
 * `players`), each with the pixel size the register's placement is measured on
 * (the seed, prior and check of an alignment; a held file's own size is its
 * record's, `raster-shelf.mjs`). Nothing here recognises a file: a Judge holds
 * any picture as either copy. `labelKey` is the source's lang key; `from` says
 * where a Judge gets the files, and stays empty until that is known (the
 * importer draws a line only while it is not). Nothing here is a book id: no
 * cookbook file, citation or shelf record names one.
 */
export const RASTERS = Object.freeze({
  regionmap1: Object.freeze({
    labelKey: "ACKS-IMPORTER.rasters.regionMapFiles",
    from: "",
    files: Object.freeze({
      judge: Object.freeze({ width: 3300, height: 2550 }),
      players: Object.freeze({ width: 3300, height: 2550 }),
    }),
  }),
});

/**
 * The per-book cookbook files to fetch: the ids a compiled index lists, in the
 * index's order, minus each book the module has withdrawn (known to `registry`,
 * absent from `books`), so a withdrawn book's file is never requested. An id
 * `registry` does not know is kept, as a claim naming no known book is offered
 * (`registryBookOf`). With no index (`listed` null) every offered book is
 * probed. Pure.
 *
 * @param {string[]|null|undefined} listed the index's `books`, when it has one
 * @param {Record<string, object>} books the offered books (`BOOKS`)
 * @param {Record<string, object>} [registry] every known book; defaults to `REGISTRY`
 * @returns {string[]} book ids
 */
export const offeredBookFiles = (listed, books, registry = REGISTRY) =>
  (listed ?? Object.keys(books)).filter((id) => Object.hasOwn(books, id) || !Object.hasOwn(registry, id));

/**
 * The book a cookbook id names by its first segment, when `registry` knows
 * that book, else null. It reads `REGISTRY`, not `BOOKS`, so a withdrawn book
 * still answers and a claim naming one is told apart from a claim naming no
 * book. Pure.
 *
 * @param {string} id a cookbook id such as `<book>.<entry>`
 * @param {Record<string, object>} [registry] defaults to `REGISTRY`
 * @returns {string|null}
 */
export const registryBookOf = (id, registry = REGISTRY) => {
  const first = String(id ?? "").split(".", 1)[0];
  return first && Object.hasOwn(registry, first) ? first : null;
};

/**
 * What a PDF's page count and title say against a book's fingerprint, as data
 * (no wording, so the runtime composes it in the user's language): null when
 * the file fits, else `{book, pages, expected}` for a page count that differs
 * and `{book, title}` for a title that does not match, both on one object when
 * both differ. `book` is the registry label. A book id the registry does not
 * know answers `{book: bookId, unknown: true}`.
 * @returns {{book: string, unknown?: true, pages?: number, expected?: number, title?: string}|null}
 */
export function fingerprintProblems(bookId, numPages, title) {
  const book = REGISTRY[bookId];
  if (!book) return { book: bookId, unknown: true };
  const found = {};
  if (numPages !== book.pages) Object.assign(found, { pages: numPages, expected: book.pages });
  if (title && !book.titleRe.test(title)) found.title = title;
  return Object.keys(found).length ? { book: book.label, ...found } : null;
}

/**
 * The fingerprint check in English, for the Node tools that print it; null when
 * the file fits. The runtime builds its notice from `fingerprintProblems` and
 * lang keys instead.
 */
export function fingerprintWarning(bookId, numPages, title) {
  const found = fingerprintProblems(bookId, numPages, title);
  if (!found) return null;
  if (found.unknown) return `unknown book id "${found.book}"`;
  const problems = [];
  if (found.expected != null) problems.push(`page count ${found.pages} (expected ${found.expected})`);
  if (found.title != null) problems.push(`title "${found.title}"`);
  return `${found.book}: ${problems.join(", ")} — different edition/printing? Extraction may miss.`;
}

/**
 * Which book an opened PDF is, or null when the fingerprint names no one book.
 * It reads the evidence `fingerprintProblems` reads, but asks whose file this is
 * rather than whether it fits a given slot.
 *
 * A book is named only when the whole fingerprint fits it and nothing else.
 * An untitled printing whose page count no other book shares is identified by
 * count alone; a count two books share names neither unless a title separates
 * them. A title, where the printing carries one, must match too. A file that
 * fits no book names nobody, so edition drift stays a warning.
 */
export function identifyBook(numPages, title) {
  const hits = Object.entries(REGISTRY).filter(
    ([, book]) => book.pages === numPages && (!title || book.titleRe.test(title)),
  );
  return hits.length === 1 ? hits[0][0] : null;
}

/**
 * The series a book's imports are shelved under, or null for the ACKS library.
 *
 * A pure lookup over the shipped registry; a Judge-registered source carries its
 * line on its own world record, and `importing.mjs` asks both.
 */
export const bookLine = (bookId) => REGISTRY[bookId]?.line ?? null;

/** Whether a shipped book is the Judge's alone (`judge` in the registry). */
export const bookIsJudges = (bookId) => REGISTRY[bookId]?.judge === true;

/** Whether a registry entry is a fillable form rather than a book (`form`). */
export const bookIsForm = (bookId) => REGISTRY[bookId]?.form === true;

/** Whether a book is also sold as two-page spreads, which are not read (`singlePage`). */
export const bookIsSinglePage = (bookId) => REGISTRY[bookId]?.singlePage === true;

/**
 * The shelved books a seat opens at join: each one the registry knows, not
 * open here already, whose shelf record `observes` passes for this seat. A
 * book and a form answer to the same test, because the journal is what the
 * Judge shares.
 *
 * @param {Record<string, object>} staged the shelf, book id → shelf record
 * @param {(record: object) => boolean} observes whether this seat may read the record's page
 * @param {(bookId: string) => boolean} isOpen whether the book is open on this seat
 * @returns {string[]} book ids, in shelf order
 */
export const shelfBooksToOpen = (staged, observes, isOpen) =>
  Object.entries(staged)
    .filter(([id, record]) => BOOKS[id] && !isOpen(id) && observes(record))
    .map(([id]) => id);

/**
 * The later of two books by the year their printings carry (`published`), or
 * null when either book has none. A tie in year is broken by `seriesOrder`
 * where both books carry one, then by `supersedes`, and is otherwise null. Declaration order never
 * breaks a tie, so a caller that needs an answer refuses or falls back on a
 * rule of its own.
 * See docs/importer/DECISIONS.md, "Same-year adventures are ordered by their place in the series (K9)".
 */
export function laterBook(a, b) {
  const ya = REGISTRY[a]?.published;
  const yb = REGISTRY[b]?.published;
  if (!Number.isInteger(ya) || !Number.isInteger(yb)) return null;
  if (ya !== yb) return ya > yb ? a : b;
  const oa = REGISTRY[a]?.seriesOrder;
  const ob = REGISTRY[b]?.seriesOrder;
  if (Number.isInteger(oa) && Number.isInteger(ob) && oa !== ob) return oa > ob ? a : b;
  // A pair the year and the series leave tied: the book that supersedes the other.
  const aOver = Boolean(REGISTRY[a]?.supersedes?.includes(b));
  const bOver = Boolean(REGISTRY[b]?.supersedes?.includes(a));
  if (aOver !== bOver) return aOver ? a : b;
  return null;
}

/**
 * Which of two books' printings of one item the library keeps when an import
 * finds the other already held (`b`): the later (`laterBook`), else the book
 * declared first in `REGISTRY`, else the held one when neither is declared.
 * Only items fall back so; a place's pair refuses.
 * See docs/importer/DECISIONS-through-v11.14.5.md, "An item two books print is the later printing's".
 */
export function keptBook(a, b) {
  const later = laterBook(a, b);
  if (later) return later;
  const rank = (id) => {
    const i = Object.keys(REGISTRY).indexOf(id);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return rank(a) < rank(b) ? a : b;
}
