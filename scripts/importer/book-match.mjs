/**
 * Which picked file answers which book.
 *
 * Pure: no Foundry globals, no file reads, no I/O; pairings are decided from
 * names, sizes and the book registry alone.
 */
import { REGISTRY, bookIsSinglePage } from "./books.mjs";

/**
 * A filename with its separators read as spaces, for testing a book's title
 * against it: underscores, hyphens and dots become spaces and runs collapse.
 * The candidate is normalized so the titles in the registry stay the spaced, printed
 * ones.
 */
const spacedName = (/** @type {string} */ name) => name.replaceAll(/[_.-]+/g, " ").replaceAll(/\s+/g, " ").trim();

/** Whether a book's own title stands in a name. */
const titled = (/** @type {string} */ bookId, /** @type {string} */ name) => REGISTRY[bookId]?.titleRe?.test(spacedName(name)) ?? false;

/** The word a two-page-spread copy's name or title carries. */
const SPREADS = /spreads?/giu;

/** Whether a file's name or a PDF's title says it holds two-page spreads. */
export const saysSpreads = (/** @type {string} */ name) => name.search(SPREADS) !== -1;

/**
 * The files no book claimed that are named as the two-page-spread copy of a
 * book still waiting for its single-page one (`singlePage` in the registry).
 * @param {{name: string}[]} unmatched
 * @param {string[]} pendingIds  the book ids still without a file
 * @returns {{bookId: string, name: string}[]}
 */
export const spreadsAmong = (unmatched, pendingIds) =>
  unmatched
    .filter(({ name }) => saysSpreads(name))
    .flatMap(({ name }) => {
      const bookId = pendingIds.find((id) => bookIsSinglePage(id) && titled(id, name.replaceAll(SPREADS, " ")));
      return bookId ? [{ bookId, name }] : [];
    });

/**
 * Work out which picked file answers which waiting book.
 *
 * A seat that re-picks its books by hand picks several files in one trip, and
 * the pass works out which file is which:
 *
 *   1. the exact name this seat used last time;
 *   2. the same byte size under a different name (a renamed or re-downloaded
 *      copy);
 *   3. the book's own title in the filename, normalized first (`spacedName`);
 *      the only rule that can match a book this seat has never opened.
 *
 * Passes run in that order over the whole set, so a confident match never
 * loses its file to a speculative one. Anything unmatched is reported, never
 * guessed at.
 *
 * @param {{name: string, size: number}[]} files  the picked files
 * @param {string[]} pendingIds  book ids these files may fill
 * @param {Map<string, {name?: string, size?: number}>} records  remembered locations, bookId → record
 * @returns {{matched: Map<string, object>, unmatched: object[]}} pairings, and the files none of them claimed
 */
export function matchFilesToBooks(files, pendingIds, records) {
  const matched = new Map();
  const used = new Set();
  const tests = [
    (bookId, file) => {
      const name = records.get(bookId)?.name;
      return Boolean(name) && name.toLowerCase() === file.name.toLowerCase();
    },
    (bookId, file) => {
      const size = records.get(bookId)?.size;
      return Number.isFinite(size) && size > 0 && size === file.size;
    },
    (/** @type {string} */ bookId, /** @type {{name: string}} */ file) => titled(bookId, file.name),
  ];
  for (const test of tests) {
    for (const bookId of pendingIds) {
      if (matched.has(bookId)) continue;
      const index = files.findIndex((file, i) => !used.has(i) && test(bookId, file));
      if (index === -1) continue;
      matched.set(bookId, files[index]);
      used.add(index);
    }
  }
  return { matched, unmatched: files.filter((_, i) => !used.has(i)) };
}
