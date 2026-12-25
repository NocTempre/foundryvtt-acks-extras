// @ts-check
/**
 * What somebody did, as a strip of letters: one a deed, the oldest first, in the
 * capitals a Roman wall list scores its fighters with. What each letter is called
 * is the page's to say. `templates/lib/record-strip.hbs` draws it.
 */

/** The marks a deed ends in, each with its letter: vicit, missus, stans, captus, periit. */
const LETTERS = Object.freeze({ won: "V", lost: "M", drawn: "S", caught: "C", died: "P" });
/** @typedef {keyof typeof LETTERS} Mark */
/** @typedef {{mark: string, tip: string}} Scored a deed, with what its letter says on hover */

export const MARKS = /** @type {readonly Mark[]} */ (Object.freeze(Object.keys(LETTERS)));

/** The letters a strip shows; the rest are counted before them. */
const NEWEST = 12;

/** @param {string} mark */
const letterOf = (mark) => /** @type {Record<string, string>} */ (LETTERS)[mark] ?? "";

/**
 * A strip as its template reads it.
 * @param {Scored[]} deeds oldest first
 * @param {number} [most]
 */
export function stripView(deeds, most = NEWEST) {
  return { earlier: Math.max(0, deeds.length - most), letters: deeds.slice(-most).map(({ mark, tip }) => ({ letter: letterOf(mark), tip })) };
}

/**
 * The key to a strip: every letter a page uses, with its word.
 * @param {readonly string[]} marks
 * @param {(mark: string) => string} wordOf
 */
export const legendView = (marks, wordOf) => marks.map((mark) => ({ letter: letterOf(mark), word: wordOf(mark) }));
