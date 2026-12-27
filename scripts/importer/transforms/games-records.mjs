// @ts-check
/**
 * Stage 2 transform: a place's games read off the pages its row points at. A
 * figure or a name is the word that stands at a stated place in a passage, a
 * place under zero counted from its end; no word is matched.
 */
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { COUNT_WORDS } from "../text-spans.mjs";
import { printKey } from "../printed-name.mjs";
import { nodeOfPress } from "./records.mjs";

/** @typedef {import("../../location/games/fields.mjs").Member} Member */
/** @typedef {import("../../location/games/fields.mjs").GameRow} GameRow */
/** @typedef {{words?: number[], table?: string, count?: number}} StatedMember the words that name some of a side, or the table it is drawn from and the word that counts them */
/** @typedef {{a?: StatedMember[], b?: StatedMember[], odds?: number, value?: number, house?: boolean, once?: boolean, on?: string, times?: number, team?: boolean}} StatedBout what each word of a contest's row is; `on` and `team` send to a table, for one contest or for two joined */
/** @typedef {{section?: string, text: string}} Cell */

/** The books whose games this transform stands for. */
const BOOKS = /** @type {Record<string, boolean>} */ ({ ax3: true });
/** Two contests are joined into one of teams. */
const JOINED = 2;

/** One entry's node, as the press read it; null where it read nothing. */
export const nodeOf = nodeOfPress;

/**
 * Whether the entry belongs to a book listed in `BOOKS`.
 * @param {string} id the entry's cookbook id
 * @returns {boolean}
 */
export const serves = (id) => BOOKS[String(bookOf(cookbookEntry(id)))] === true;

/** @param {string} text */
const wordsOf = (text) => text.trim().split(/\s+/u);

/**
 * The words of a passage that stand at the stated places.
 * @param {string} text
 * @param {number[]} at
 */
export const wordsAt = (text, at) => at.map((i) => wordsOf(text).at(i) ?? "").join(" ").trim();

/**
 * A word without the marks around it.
 * @param {string} word
 */
const bare = (word) => word.replaceAll(/^[^\p{L}\p{N}+-]+|[^\p{L}\p{N}]+$/gu, "");

/**
 * The first figure a word holds, its thousands joined; null where it holds none.
 * @param {string} word
 * @returns {number | null}
 */
export function figureOf(word) {
  const [digits] = /\d+/u.exec(word.replaceAll(",", "")) ?? [];
  return digits === undefined ? null : Number(digits);
}

/**
 * A figure with its part after the point, or a number word; null where a word is neither.
 * @param {string} word
 * @returns {number | null}
 */
export function numberOf(word) {
  const [digits] = /\d+(?:\.\d+)?/u.exec(word.replaceAll(",", "")) ?? [];
  const said = String(digits ?? COUNT_WORDS.get(printKey(bare(word))) ?? "");
  return said ? Number(said) : null;
}

/**
 * A name without the marks a sentence puts around it.
 * @param {string} name
 */
export const bareName = (name) => bare(name);

/**
 * The dice a word prints, or "" where it prints none.
 * @param {string} word
 */
export const diceOf = (word) => (/^\d+d\d+/iu.test(bare(word)) ? bare(word) : "");

/**
 * How many a word says, as dice, a figure or a number word; "" where it says none.
 * @param {string} word
 */
export const countOf = (word) => diceOf(word) || String(figureOf(word) ?? COUNT_WORDS.get(printKey(bare(word))) ?? "");

/**
 * The lowest and highest totals a row's section stands for.
 * @param {string} [section]
 */
export function rangeOf(section = "") {
  const [from = 0, to = from] = [...section.matchAll(/\d+/gu)].map(Number);
  return { from, to };
}

/**
 * How much of the die each row of a table takes, and its text.
 * @param {Cell[]} cells
 */
export const sharesOf = (cells) => cells.map(({ section, text }) => {
  const { from, to } = rangeOf(section);
  return { from, text: text.trim(), share: to - from + 1 };
});

/**
 * What each row of a table of contests stands for.
 * @param {Cell[]} cells the table's rows
 * @param {StatedBout[]} bouts what the words of each row are, in printed order
 * @param {string} list the list the table is rolled for
 * @param {{listOf: (table: string) => string, uuidOf: (table: string) => string}} known the lists and tables a row names by their cookbook ids
 * @returns {Omit<GameRow, "id">[]}
 */
export function rowsOf(cells, bouts, list, { listOf, uuidOf }) {
  return cells.flatMap(({ section, text }, i) => {
    const bout = bouts[i];
    if (!bout) return [];
    const word = (/** @type {number | undefined} */ at) => (at === undefined ? "" : wordsAt(text, [at]));
    const side = (/** @type {StatedMember[]} */ members = []) => members.map((one) => ({ count: figureOf(word(one.count)) ?? 1, name: one.words ? wordsAt(text, one.words) : "", tableUuid: one.table ? uuidOf(one.table) : "" }));
    // Blank for the row's own list, as the setup form writes it.
    const again = bout.on ? listOf(bout.on) : "";
    const [oddsA, oddsB] = word(bout.odds).split(":").map(figureOf);
    return [{
      list, at: rangeOf(section).from, a: side(bout.a), b: side(bout.b), oddsA: oddsA ?? null, oddsB: oddsB ?? null, value: figureOf(word(bout.value)),
      house: bout.house === true, once: bout.once === true, again: bout.team ? JOINED : Number(Boolean(bout.on)), on: again && again !== list ? again : "", times: figureOf(word(bout.times)) ?? 1,
    }];
  });
}

/**
 * A table a page prints sideways: each of its rows with the total it starts at,
 * the one it ends at and who its second die gives.
 * @param {Record<string, Cell[]>} columns `range`, and a column named for each face of the second die
 * @returns {{from: number, to: number, faces: string[]}[]}
 */
export function acrossOf({ range = [], ...faces }) {
  return range.map(({ section, text }) => ({ ...rangeOf(text), faces: Object.keys(faces).toSorted((x, y) => x.localeCompare(y)).map((face) => faces[face]?.find((cell) => cell.section === section)?.text.trim() ?? "") }));
}
