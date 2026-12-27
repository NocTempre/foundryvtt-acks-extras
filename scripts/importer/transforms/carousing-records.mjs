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
 * The rows of a set of columns with the section each stands under, in printed order, a row that lacks a cell left out.
 * @param {Record<string, Cell[]>} [columns]
 * @returns {Record<string, string>[]}
 */
function rowsOf(columns = {}) {
  const names = Object.keys(columns);
  const [first] = names;
  if (!first) return [];
  const at = (/** @type {string} */ name, /** @type {string|undefined} */ section) => columns[name]?.find((cell) => cell.section === section)?.text.trim() ?? "";
  return (columns[first] ?? [])
    .map(({ section }) => ({ section: section ?? "", ...Object.fromEntries(names.map((name) => [name, at(name, section)])) }))
    .filter((row) => Object.values(row).every(Boolean));
}

/** @param {string} [text] */
const figure = (text = "") => Number.parseInt(text, 10);

/**
 * The events a menu lists, each with the person it is about where one is stated; one whose cost or bonus is no figure is left out.
 * @param {Columns} fields
 * @param {Record<string, string>} [people] a person's cookbook id by the section of their row
 * @returns {{name: string, cost: number, bonus: number, about: string}[]}
 */
export const menuOf = ({ menu }, people = {}) => rowsOf(menu)
  .map((row) => ({ about: people[row["section"] ?? ""] ?? "", name: (row["name"] ?? "").replace(/^[-–•]\s*/u, ""), cost: figure(row["cost"]), bonus: figure(row["bonus"]) }))
  .filter(({ cost, bonus }) => Number.isFinite(cost) && Number.isFinite(bonus));

/**
 * The deeds a list prints, each with what it is worth, the choice after a fire that records it and when it is offered.
 * @param {Columns} fields
 * @param {Record<string, string>} [acts] the choice by the section of the deed's row
 * @param {Record<string, string>} [offers] when it is offered, by the same
 * @returns {{value: number, text: string, act: string, offer: string}[]}
 */
export const deedsOf = ({ deeds }, acts = {}, offers = {}) => rowsOf(deeds)
  .map((row) => ({ value: figure(row["value"]), text: row["text"] ?? "", act: acts[row["section"] ?? ""] ?? "", offer: offers[row["section"] ?? ""] ?? "" }))
  .filter(({ value }) => Number.isFinite(value));

/**
 * What a benefit table gives at each total: the experience its row's text holds from character `at` on, and
 * the change of the hidden standing it holds from the character `standing` names. `burns` lists the totals of a fire.
 * @param {Columns} fields
 * @param {number} at
 * @param {{burns?: number[] | undefined, standing?: Record<string, number> | undefined}} [more]
 * @returns {{total: number, xp: number, burns: boolean, standing: number}[]}
 */
export const awardsOf = ({ rows = [] }, at, { burns = [], standing = {} } = {}) => rows
  .map(({ section = "", text }) => ({ total: figure(section.slice(1)), text }))
  .map(({ total, text }) => ({ total, xp: figure(text.slice(at)), burns: burns.includes(total), standing: figure(text.slice(standing[total] ?? text.length)) || 0 }))
  .filter(({ total, xp }, i, all) => Number.isFinite(total) && Number.isFinite(xp) && all.findIndex((row) => row.total === total) === i);
