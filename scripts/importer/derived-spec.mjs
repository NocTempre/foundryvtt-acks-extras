// @ts-check
/**
 * Typed reads of an extraction spec, which the extraction tables hold as plain
 * data: each accessor returns the type a field holds or throws where it holds
 * another, so the derivation reads a spec without a cast or a stringified object.
 */
import { isRecord } from "../lib/sheet-rows.mjs";

/** @typedef {Record<string, unknown>} Row */

/**
 * The text a field holds, undefined where it holds nothing.
 * Throws where it holds anything else.
 * @param {Row} row
 * @param {string} key
 * @param {string} where what a thrown message names
 * @returns {string | undefined}
 */
export function textOf(row, key, where = "an extraction") {
  const value = row[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new TypeError(`derived catalog: ${where} holds "${key}" as ${typeof value}, which is not text`);
  return value;
}

/**
 * The text a field holds, which must be there.
 * @param {Row} row
 * @param {string} key
 * @param {string} where
 * @returns {string}
 */
export function needText(row, key, where) {
  const value = textOf(row, key, where);
  if (value === undefined) throw new TypeError(`derived catalog: ${where} states no "${key}"`);
  return value;
}

/**
 * A row's key as text: a spec's key is a word or a number.
 * @param {Row} row
 * @param {string} where
 * @returns {string}
 */
export function keyOf(row, where) {
  const key = row["key"];
  if (typeof key !== "string" && typeof key !== "number") throw new TypeError(`derived catalog: ${where} has a row with no key`);
  return String(key);
}

/**
 * The record a field holds, undefined where it holds none.
 * @param {Row} row
 * @param {string} key
 * @returns {Row | undefined}
 */
export function rowOf(row, key) {
  const value = row[key];
  return isRecord(value) ? value : undefined;
}

/**
 * The records a field lists; an entry that is no record reads as an empty one, so positions hold.
 * @param {Row} row
 * @param {string} key
 * @returns {Row[]}
 */
export function rowsOf(row, key) {
  /** @type {unknown[]} */
  const list = Array.isArray(row[key]) ? row[key] : [];
  return list.map((entry) => (isRecord(entry) ? entry : {}));
}

/**
 * The words a field lists, the entries that are text.
 * @param {Row} row
 * @param {string} key
 * @returns {string[]}
 */
export function wordsOf(row, key) {
  /** @type {unknown[]} */
  const list = Array.isArray(row[key]) ? row[key] : [];
  return list.filter((entry) => typeof entry === "string");
}
