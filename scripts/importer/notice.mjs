// @ts-check
/** The importer's notices, worded by `ACKS-IMPORTER.notice.*` in `lang/en.json`. */
import { REGISTRY } from "./books.mjs";
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";

/** @typedef {Record<string, unknown>} Words what a string's placeholders are filled with */

/**
 * One notice string.
 *
 * @param {string} part the key under `ACKS-IMPORTER.notice.`
 * @param {Words} [data]
 * @returns {string}
 */
export const said = (part, data = {}) => game.i18n.format(`${LANG_PREFIX}.notice.${part}`, /** @type {Record<string, string>} */ (data));

/**
 * A count's clause, or nothing where the count is zero.
 *
 * @param {string} part
 * @param {unknown} n
 * @param {Words} [data]
 * @returns {string}
 */
export const tallied = (part, n, data = {}) => (n ? said(part, { ...data, n }) : "");

/**
 * A whole notice, under the module's name.
 *
 * @param {string} part
 * @param {Words} [data]
 * @returns {string}
 */
export const notice = (part, data = {}) => `${MODULE_ID} | ${said(part, data)}`;

/**
 * A run's notice: what it did, then each clause that has something to say.
 *
 * @param {string} head
 * @param {string[]} clauses
 * @returns {string}
 */
export const runNotice = (head, clauses) => `${MODULE_ID} | ${[head, ...clauses].filter(Boolean).join("; ")}.`;

/**
 * An import's notice: how many of a kind came in, how many stood already, then its clauses.
 *
 * @param {unknown} kind a key under `ACKS-IMPORTER.notice.kind.`
 * @param {unknown} n
 * @param {unknown} present
 * @param {string[]} [clauses]
 * @returns {string}
 */
export const importNotice = (kind, n, present, clauses = []) => runNotice(said("imported", { kind: said(`kind.${String(kind)}`), n, present }), clauses);

/**
 * The clause of an import that found no row of the world's tables to make an entry from: which book's tables come first. Empty where one was found.
 *
 * @param {number} found entries made and entries held
 * @param {string} book
 * @returns {string}
 */
export const tablesFirst = (found, book) => (found ? "" : said("tablesFirst", { book: /** @type {Record<string, {label: string} | undefined>} */ (REGISTRY)[book]?.label ?? book }));

/**
 * What says a book could not be read, with the reader's own reason where it gave one.
 *
 * @param {unknown} book
 * @param {unknown} [why]
 * @returns {string}
 */
export const unreadBook = (book, why = "") => (why ? said("bookUnreadWhy", { book, why }) : said("bookUnread", { book }));
