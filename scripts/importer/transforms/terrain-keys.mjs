/**
 * Stage 2 transform: the terrain a book's own words give an area, read from the
 * Judge's copy and never shipped. A hint row (`kind.terrainKey`) is a box over
 * the whole lines that carry one printed word for the ground, the `hash` of
 * those lines' text, the `at` span of the ground word or phrase inside that
 * text and, where the area is named, the `name` key of its distinctive word. It
 * ships positions and hashes and no word; this module proves a row against the
 * text the executor reads from a printing and turns the span into a ground.
 *
 * It holds no Foundry global, opens no file and reads no source: the text, the
 * hint and the word table (`register/_refs/terrainWord.json`, or `routeWord.json`
 * for a river's hint, which this module reads the same way) arrive as plain
 * data, and which of two books is the later printing arrives as a function.
 *
 * What it guards:
 * - **A hint reads only the printing it was written for.** The text's hash must
 *   be the row's, so a copy that words the lines differently reads nothing; the
 *   span's position is pinned by that hash, which is why it need not be a whole
 *   word (a text layer welds some words together).
 * - **A span reads a word of the table or nothing.** The span's letters, folded
 *   as `printKey` folds a name, must be a word or a phrase of the table; a word
 *   the table lacks is no ground and no guess is made.
 * - **A named area's hint names it.** At compile the text must hold a word whose
 *   key is the row's `name`; a row for an unnamed area carries none, and its
 *   reviewer ties it to its text.
 * - **The latest printing decides.** Among the held books' reads the one no other
 *   held book is later than governs; books the pair cannot be ordered between
 *   must agree. A governing hint that reads nothing leaves the area blank, and
 *   an earlier printing is never taken in its place.
 */
import { foldLabel, holdsKey } from "../printed-name.mjs";
import { boxSpanProblems, spanText } from "../text-spans.mjs";

/** The kind of a hint row. */
export const TERRAIN_KEY_KIND = "kind.terrainKey";

/** The table's words folded to their letters, to the value each names. */
function foldedTable(table) {
  const out = new Map();
  for (const [word, value] of Object.entries(table ?? {})) out.set(foldLabel(word), value);
  return out;
}

/**
 * What a span of the text names: the table's value for the span's folded
 * letters, a ground (`"desert"`) or an encounter terrain (`"barrensRocky"`),
 * else null.
 * @param {string} text the printed lines as the executor reads them
 * @param {[number, number]} at `[from, to]` into `text`
 * @param {Record<string, string>} table `registers.tables.terrainWord`
 * @returns {string|null}
 */
export function wordOf(text, at, table) {
  const letters = spanText(text, at);
  return letters === null ? null : foldedTable(table).get(foldLabel(letters)) ?? null;
}

/**
 * @typedef {{hash: string, at: [number, number], name?: string, depth?: number[], current?: number[], fields?: object}} Hint
 * @typedef {{kind: string, name: string, cite: string, pages: number[], key: Hint}} HintRow
 * @typedef {{terrainKeys?: Record<string, HintRow>, routeKeys?: Record<string, HintRow>, tradeRoutes?: Record<string, HintRow>}} HintBook
 */

/** The word table each group of a book's hint rows is read with. */
const GROUPS = /** @type {const} */ ({ terrainKeys: "terrainWord", routeKeys: "routeWord", tradeRoutes: "tradeWord" });

/** @type {(book: unknown, id: string) => {row: HintRow, words: string} | null} a book's hint row, whichever kind it is, and the word table that reads it */
export function hintIn(book, id) {
  for (const group of /** @type {(keyof typeof GROUPS)[]} */ (Object.keys(GROUPS))) {
    const row = /** @type {HintBook | null | undefined} */ (book)?.[group]?.[id];
    if (row) return { row, words: GROUPS[group] };
  }
  return null;
}

/**
 * How deep a river is and how it runs, from whichever proved hint says: a printing that says neither takes nothing back.
 * @param {{text: string, key: Hint, read: string | null}[]} hints
 * @param {unknown} currents `registers.tables.currentWord`
 */
export function waterSaid(hints, currents) {
  const words = /** @type {Record<string, string>} */ (currents);
  const said = hints.filter(({ read }) => read).map(({ text, key }) => waterFigures(text, key, words));
  return { depth: said.find(({ depth }) => depth !== null)?.depth ?? null, current: said.find(({ current }) => current !== null)?.current ?? null };
}

/**
 * What a river's hint says of its water beside its name: the depth in feet at
 * the hint's `depth` span and the current at its `current` span, null for one
 * it does not carry or the text does not hold.
 * @param {string} text the printed lines as the executor reads them
 * @param {{depth?: number[], current?: number[]}} hint
 * @param {Record<string, string>} currents `registers.tables.currentWord`
 * @returns {{depth: number | null, current: string | null}}
 */
export function waterFigures(text, hint, currents) {
  const feet = Number(spanText(text, hint.depth ?? []) ?? Number.NaN);
  return { depth: Number.isInteger(feet) && feet > 0 ? feet : null, current: hint.current ? wordOf(text, /** @type {[number, number]} */ (hint.current), currents) : null };
}

/**
 * Everything wrong with a hint against the text of its box, as sentences that
 * name a position and never a word; empty when the hint holds. The hash is
 * judged first, and a hint of another printing has no other fault worth
 * saying.
 * @param {string} text what the executor reads from the hint's box
 * @param {{hash: string, at: number[], name?: string, depth?: number[], current?: number[]}} hint the row's `terrainKey` block
 * @param {Record<string, string>} table `registers.tables.terrainWord`
 * @param {Record<string, string>} [currents] `registers.tables.currentWord`, for a river's hint
 * @returns {string[]}
 */
export function hintProblems(text, hint, table, currents = {}) {
  const out = boxSpanProblems(text, hint);
  if (out.length) return out;
  if (wordOf(text, hint.at, table) === null) out.push("the span reads no word of the word table");
  if (hint.name !== undefined && !holdsKey(text, hint.name)) out.push("the box holds no word whose key is the area's name");
  const water = waterFigures(text, hint, currents);
  for (const figure of /** @type {const} */ (["depth", "current"])) if (hint[figure] && water[figure] === null) out.push(`the ${figure} span reads no ${figure}`);
  return out;
}

/**
 * The ground or encounter terrain a hint reads from the text a printing gives
 * its box, or null where the printing is another one or the span is no word of
 * the table. The area's name is proved at compile and not read again here: the
 * hash already says the text is the one that held it.
 * @param {string} text what the executor reads from the hint's box
 * @param {{hash: string, at: number[]}} hint
 * @param {Record<string, string>} table
 * @returns {string|null}
 */
export function readHint(text, hint, table) {
  return boxSpanProblems(text, hint).length ? null : wordOf(text, hint.at, table);
}

/**
 * Settle one area's hints, one per held book, into its key. The governing
 * reads are those of the books no other held book is later than (`later`, as
 * `laterBook` answers: the later book, or null where it cannot say). One
 * governing read decides; several, which the books cannot be ordered between,
 * must all read and agree. An area no held book hints has no key (`unheld`); a
 * governing hint that reads nothing (`unread`), or books that read nothing
 * together (`tied`) or read differently (`disagree`), leave it blank.
 * @param {{book: string, read: string|null}[]} hints one per held book
 * @param {(a: string, b: string) => string|null} later
 * @returns {{key: string|null, why: string, books: string[]}} `books` are the governing books
 */
export function resolveKey(hints, later) {
  if (!hints.length) return { key: null, why: "unheld", books: [] };
  const governing = hints.filter((h) => hints.every((o) => !(o !== h && later(h.book, o.book) === o.book)));
  const books = governing.map((h) => h.book);
  if (governing.some((h) => h.read === null)) return { key: null, why: governing.length === 1 ? "unread" : "tied", books };
  const keys = new Set(governing.map((h) => h.read));
  if (keys.size > 1) return { key: null, why: "disagree", books };
  return { key: [...keys][0], why: governing.length > 1 ? "agreed" : hints.length > 1 ? "later" : "single", books };
}
