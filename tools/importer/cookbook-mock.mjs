// @ts-check
/** An invented cookbook as the importer's suites load one: its files served by name, and the sessions of its open books. */
import { initCookbook, loadCookbook } from "../../scripts/importer/importing.mjs";
import { holds } from "../suite.mjs";
import { applyUpdate } from "./update-mock.mjs";

/** @typedef {Record<string, unknown>} Data */

/**
 * The fetch of a cookbook: a copy of the file a url names, and a 404 for any other. Files added later are served too.
 * @param {Data} content  the content cookbooks, by name
 * @param {Data} [books]  the books with a cookbook of their own, by id
 * @param {Data} [registers]
 */
export const serving = (content, books = {}, registers = {}) => (/** @type {string} */ url) => {
  const name = url.split("/").pop()?.replace(/\.json$/u, "") ?? "";
  const index = { books: Object.keys(books), content: Object.keys(content) };
  const file = { registers, index, ...content, ...books }[name];
  return file ? Promise.resolve(structuredClone(file)) : Promise.reject(new Error(`404 ${url}`));
};

/**
 * `foundry.utils` as an import calls it, over a cookbook's fetch.
 * @param {(url: string) => Promise<unknown>} fetchJsonWithTimeout
 * @param {unknown} [documentClass]  the class of every document type
 */
export const importUtils = (fetchJsonWithTimeout, documentClass) => ({
  fetchJsonWithTimeout,
  getDocumentClass: () => documentClass,
  escapeHTML: (/** @type {string} */ text) => text,
  deepClone: (/** @type {unknown} */ value) => structuredClone(value),
  mergeObject: (/** @type {Data} */ a, /** @type {Data} */ b) => ({ ...structuredClone(a), ...structuredClone(b) }),
  setProperty: (/** @type {Data} */ target, /** @type {string} */ path, /** @type {unknown} */ value) => {
    applyUpdate(target, { [path]: value });
  },
});

/**
 * Loads the cookbook the fetch serves, which is a check of its own.
 * @param {string} label
 * @returns {Promise<Map<string, {doc: unknown}>>} The open books by id, none at first.
 */
export async function openCookbook(label) {
  const sessions = new Map();
  initCookbook({ sessionDocs: sessions });
  holds(label, await loadCookbook());
  return sessions;
}
