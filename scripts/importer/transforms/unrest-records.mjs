// @ts-check
/**
 * Stage 2 transform: what stirs in a place, read off the passages its row
 * points at. A figure or a name is the word that stands at a stated place in a
 * paragraph; no word is matched.
 */
import { bookOf, cookbookEntry } from "../importing/state.mjs";
import { bareName, countOf, figureOf, numberOf, wordsAt } from "./games-records.mjs";

/** @typedef {[para: number, word: number]} At where a figure is printed */
/** @typedef {[para: number, ...words: number[]]} Words where a name is printed */
/** @typedef {{para: number, from: number, to?: number}} Span a run of words, to the paragraph's end where `to` is left out */
/** @typedef {{time?: At, unit?: string, door: string}} StatedWay a way out by the door type it stands for */
/** @typedef {{actor?: string, name?: Words, note?: Span, roll?: At, unit?: string, after?: boolean}} StatedRiser */

/** The books whose unrest this transform stands for. */
const BOOKS = /** @type {Record<string, boolean>} */ ({ ax6: true });

/**
 * Whether the entry belongs to a book listed in `BOOKS`.
 * @param {string} id the entry's cookbook id
 * @returns {boolean}
 */
export const serves = (id) => BOOKS[String(bookOf(cookbookEntry(id)))] === true;

/** Words with their first letter a capital. */
export const capital = (/** @type {string} */ words) => words.slice(0, 1).toUpperCase() + words.slice(1);

/**
 * The words of a paragraph at their places, without the marks around them, the first with a capital.
 * @param {string[]} paras
 * @param {Words | undefined} at
 */
export function nameAt(paras, at) {
  const name = at ? capital(bareName(wordsAt(paras[at[0]] ?? "", at.slice(1)))) : "";
  return name.lastIndexOf("(") > name.lastIndexOf(")") ? `${name})` : name;
}

/**
 * A run of a paragraph's words, without the marks around it.
 * @param {string[]} paras
 * @param {Span | undefined} span
 */
export function spanAt(paras, span) {
  if (!span) return "";
  const words = (paras[span.para] ?? "").trim().split(/\s+/u);
  return bareName(words.slice(span.from, (span.to ?? words.length) + 1).join(" "));
}

/**
 * A figure with the sign printed before it; null where the word holds none.
 * @param {string[]} paras
 * @param {At | undefined} at
 * @returns {number | null}
 */
export function signedAt(paras, at) {
  const word = at ? wordsAt(paras[at[0]] ?? "", [at[1]]) : "";
  const figure = figureOf(word);
  return figure !== null && /^\D*[-–−]/u.test(word) ? -figure : figure;
}

/**
 * A length of time: the dice a word prints, or the figure or number word it is; "" where it is neither.
 * @param {string[]} paras
 * @param {At | undefined} at
 */
export const timeAt = (paras, at) => (at ? countOf(wordsAt(paras[at[0]] ?? "", [at[1]])) : "");

/**
 * A count, in figures or as a number word; null where the word is neither.
 * @param {string[]} paras
 * @param {At} at
 */
export const numberAt = (paras, [para, word]) => numberOf(wordsAt(paras[para] ?? "", [word]));
