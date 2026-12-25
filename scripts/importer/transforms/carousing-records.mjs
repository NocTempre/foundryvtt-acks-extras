// @ts-check
/**
 * Stage 2 transform: a carousing menu and a list of deeds, read off the cells
 * their row states. Each column is a list of cells keyed by section, so a row
 * is the cells that share one. It reads records only: a figure is the number
 * its cell opens with, and no word is matched.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/** @typedef {{section?: string, text: string}} Cell */
/** @typedef {{menu?: Record<string, Cell[]>, deeds?: Record<string, Cell[]>, rows?: Cell[]}} Columns */

/** The books whose menus and deeds this transform stands for. */
const BOOKS = /** @type {Record<string, boolean>} */ ({ oys: true });

/** One place's or body's node, as the press read it; null where it read nothing. */
export const nodeOf = nodeOfPress;

/**
 * Whether the entry belongs to a book listed in `BOOKS`.
 * @param {string} id the entry's cookbook id
 * @returns {boolean}
 */
export const serves = (id) => BOOKS[String(bookOf(cookbookEntry(id)))] === true;

/**
 * The rows of a set of columns, in printed order, a row that lacks a cell left out.
 * @param {Record<string, Cell[]>} [columns]
 * @returns {Record<string, string>[]}
 */
function rowsOf(columns = {}) {
  const names = Object.keys(columns);
  const [first] = names;
  if (!first) return [];
  const at = (/** @type {string} */ name, /** @type {string|undefined} */ section) => columns[name]?.find((cell) => cell.section === section)?.text.trim() ?? "";
  return (columns[first] ?? [])
    .map(({ section }) => Object.fromEntries(names.map((name) => [name, at(name, section)])))
    .filter((row) => Object.values(row).every(Boolean));
}

/** @param {string} [text] */
const figure = (text = "") => Number.parseInt(text, 10);

/**
 * The events a menu lists; one whose cost or bonus is no figure is left out.
 * @param {Columns} fields
 * @returns {{name: string, cost: number, bonus: number}[]}
 */
export const menuOf = ({ menu }) => rowsOf(menu)
  .map((row) => ({ name: (row["name"] ?? "").replace(/^[-–•]\s*/u, ""), cost: figure(row["cost"]), bonus: figure(row["bonus"]) }))
  .filter(({ cost, bonus }) => Number.isFinite(cost) && Number.isFinite(bonus));

/**
 * The deeds a list prints, each with what it is worth.
 * @param {Columns} fields
 * @returns {{value: number, text: string}[]}
 */
export const deedsOf = ({ deeds }) => rowsOf(deeds)
  .map((row) => ({ value: figure(row["value"]), text: row["text"] ?? "" }))
  .filter(({ value }) => Number.isFinite(value));

/**
 * The experience a benefit table gives at each total: the figure its row's text holds from character `at` on.
 * @param {Columns} fields
 * @param {number} at
 * @returns {{total: number, xp: number}[]}
 */
export const awardsOf = ({ rows = [] }, at) => rows
  .map(({ section = "", text }) => ({ total: figure(section.slice(1)), xp: figure(text.slice(at)) }))
  .filter(({ total, xp }, i, all) => Number.isFinite(total) && Number.isFinite(xp) && all.findIndex((row) => row.total === total) === i);
