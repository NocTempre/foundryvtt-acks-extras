// @ts-check
/**
 * A citation written, read and joined: the book's short name and the page as
 * printed. Pure.
 */
import { REGISTRY } from "./books.mjs";
import { printedText } from "./words.mjs";

/** What a citation takes from a book's registry row. */
const BOOKS = /** @type {Readonly<Record<string, {short?: string, printedOffset?: number}|undefined>>} */ (REGISTRY);

/**
 * The citation a reader is shown for one PDF page of one book.
 *
 * The one place a PDF page number becomes a printed folio: register entries,
 * compiled instructions and art pointers address the PDF page, and a citation
 * names the folio on the paper. Compose a citation here, never by interpolating
 * the raw page.
 * See docs/importer/DECISIONS-through-v11.14.5.md, "A citation names the printed folio; everything else names the PDF page (2026-08-27)".
 * @param {unknown} bookId
 * @param {unknown} page
 */
export function citeFor(bookId, page) {
  const { short = printedText(bookId), printedOffset = 0 } = BOOKS[printedText(bookId)] ?? {};
  const at = Number(page);
  // A page before the first printed folio is cited as the PDF counts it.
  return at > printedOffset ? `${short} p.${at - printedOffset}` : `${short} PDF p.${at}`;
}

/**
 * The inverse of `citeFor`: the book id and PDF page a citation names, or null
 * when it names no book this build knows. Reads the short label and the folio
 * and puts the offset back; a citation marked `PDF` already names the PDF page
 * and takes no offset.
 * @param {unknown} text
 * @returns {{book: string, page: number}|null}
 */
export function parseCite(text) {
  const { label, pdf, page } = /^\s*(?<label>[A-Z][A-Z0-9]*)\s+(?<pdf>PDF\s+)?pp?\.?\s*(?<page>\d+)/iu.exec(printedText(text))?.groups ?? {};
  const short = label?.toUpperCase();
  const [book, row] = Object.entries(BOOKS).find(([, known]) => known?.short?.toUpperCase() === short) ?? [];
  if (!short || !book) return null;
  return { book, page: Number(page) + (pdf ? 0 : row?.printedOffset ?? 0) };
}

/**
 * Every book a citation names, as registry ids in first-seen order: each
 * `;`-separated part is read by `parseCite`, and a part that names no book adds
 * none.
 * @param {unknown} text
 * @returns {string[]}
 */
export function booksOfCite(text) {
  return [...new Set(printedText(text).split(";").map((part) => parseCite(part)?.book).filter((book) => book !== undefined))];
}

/**
 * The one book a citation names, as a registry id: a citation that names no
 * book, or more than one, answers null.
 * @param {unknown} text
 * @returns {string|null}
 */
export function bookOfCite(text) {
  const [book, ...more] = booksOfCite(text);
  return book && more.length === 0 ? book : null;
}

/** One citation's book-and-pages part, `"RR p.272, 274-275"`. */
const CITE_PART = /^(?<book>[A-Z0-9]+)\s*p\.(?<pages>.+)$/u;

/** A page run longer than this is not a page list; it is left out rather than expanded. */
const MAX_RUN = 200;

/**
 * Ascending pages as runs: `[229, 230, 231, 247]` → `"229-231, 247"`.
 * @param {number[]} pages
 */
function foldPages(pages) {
  /** @type {{from: number, to: number}[]} */
  const runs = [];
  for (const p of pages) {
    const last = runs.at(-1);
    if (last && p === last.to + 1) last.to = p;
    else runs.push({ from: p, to: p });
  }
  return runs.map(({ from, to }) => (from === to ? `${from}` : `${from}-${to}`)).join(", ");
}

/**
 * The pages a citation's page list names, a run expanded.
 * @param {string} list
 * @returns {number[]}
 */
function pagesOf(list) {
  return list.split(/,\s*/u).flatMap((item) => {
    const { from, to = from } = /^(?<from>\d+)(?:\s*[-–]\s*(?<to>\d+))?$/u.exec(item.trim())?.groups ?? {};
    const length = Number(to) - Number(from) + 1;
    return length > 0 && length <= MAX_RUN + 1 ? Array.from({ length }, (_, i) => Number(from) + i) : [];
  });
}

/**
 * Several citations as one: each book once, its pages merged and folded into
 * runs, books in first-seen order. A part that is not in the `"XX p.N"` form
 * is kept as written, once. Null when nothing is left.
 *
 * @param {unknown[]} cites
 * @returns {string|null}
 */
export function joinCites(cites) {
  /** @type {Map<string, Set<number>>} */
  const byBook = new Map();
  /** @type {Set<string>} */
  const loose = new Set();
  for (const part of cites.flatMap((cite) => printedText(cite).split(/;\s*/u)).map((raw) => raw.trim()).filter(Boolean)) {
    const { book, pages } = CITE_PART.exec(part)?.groups ?? {};
    if (!book || !pages) loose.add(part);
    else if (pagesOf(pages).length > 0) byBook.set(book, new Set([...(byBook.get(book) ?? []), ...pagesOf(pages)]));
  }
  const parts = [...byBook].map(([book, pages]) => `${book} p.${foldPages([...pages].sort((a, b) => a - b))}`);
  return [...parts, ...loose].join("; ") || null;
}
