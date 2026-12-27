// @ts-check
/**
 * Stage 2 transform: a trap's node, from the staging records the entry press
 * puts for it (`entry-press.mjs` `pressEntry`). It reads records only: it opens
 * no book and matches no word. It carries the read of `importTraps`
 * (`importing/variations.mjs`), which hands this module to the shared loop
 * (`importing/entry-import.mjs`); `bindTrap` builds the item from the node.
 *
 * A trap prints its six levels as sentences inside one flowed passage, so where
 * each opens is stated by position (`TIERS`) and `tiers` on the node holds the
 * passage cut there. An ordinal's raised ending is a run of its own on the page,
 * so a marker may read as three words ("1 st level:"), and every one before a
 * place moves it by a word. Where the places hold no marker, the six markers
 * themselves, told by their shape and standing in order, say where to cut.
 */
import { TRAP_LEVELS } from "../../formation/trap-rules.mjs";
import { noteBlank } from "../blank-reads.mjs";
import { cookbookEntry, bookOf } from "../importing/state.mjs";
import { nodeOfPress } from "./records.mjs";

/** The books whose trap entries this transform stands for, by book id. */
export const BOOKS = Object.freeze({ jj: true });

/** Where each level's marker opens in an entry's passage, by level, counted in words from the passage's start. */
const TIERS = /** @type {Readonly<Record<string, Readonly<Record<number, number>>>>} */ (
  Object.freeze({
    "def.trap.ceilingCollapse": { 1: 54, 2: 63, 3: 72, 4: 81, 5: 90, 6: 108 },
    "def.trap.deadfall": { 1: 43, 2: 58, 3: 73, 4: 88, 5: 106, 6: 124 },
    "def.trap.excavatedEarthPit": { 1: 62, 2: 70, 3: 78, 4: 88, 5: 98, 6: 108 },
    "def.trap.fire": { 1: 36, 2: 93, 3: 139, 4: 183, 5: 227, 6: 271 },
    "def.trap.missile": { 1: 29, 2: 47, 3: 69, 4: 134, 5: 170, 6: 192 },
    "def.trap.needle": { 1: 23, 2: 67, 3: 111, 4: 155, 5: 194, 6: 259 },
    "def.trap.portcullis": { 1: 62, 2: 75, 3: 88, 4: 128, 5: 162, 6: 196 },
    "def.trap.rockCutPit": { 1: 84, 2: 92, 3: 100, 4: 110, 5: 120, 6: 130 },
    "def.trap.rollingRock": { 1: 44, 2: 61, 3: 78, 4: 95, 5: 112, 6: 129 },
    "def.trap.scythingBlade": { 1: 54, 2: 67, 3: 80, 4: 93, 5: 129, 6: 165 },
    "def.trap.springSnare": { 1: 96, 2: 116, 3: 136, 4: 156, 5: 176, 6: 196 },
    "def.trap.swingingLog": { 1: 48, 2: 56, 3: 68, 4: 80, 5: 118, 6: 156 },
    "def.trap.whippingBranch": { 1: 23, 2: 40, 3: 57, 4: 74, 5: 118, 6: 162 },
  })
);

/** The words of a level's marker: its ordinal, then the word its colon closes. */
const MARKER_WORDS = 2;

/** The first dice expression in a level's sentence. */
const TIER_DICE = /\b\d+d\d+(?:\s*[+-]\s*\d+)?\b/u;

/** A marker by its shape: a lone digit, the two letters of its ordinal, joined to it or apart, and a word a colon closes. */
// ratchet-ok: the letters are group names and classes; the shape is a figure, two letters and a colon
const MARKER = /(?<![\p{L}\p{N}])(?<n>\d)\s*\p{L}{2}\s*(?<closes>\p{L}+)\s*:/gu;

/** @typedef {{level: number, opens: number, from: number, to: number}} Mark a level's marker: the word it opens at, the first word after it, and the word the level ends before */

/** @type {(marks: {level: number, opens: number, from: number}[], end: number) => Mark[]} Each marker with where its level ends. */
const ended = (marks, end) => marks.map((mark, i) => ({ ...mark, to: marks[i + 1]?.opens ?? end }));

/**
 * The markers at the stated places, or null where one of them prints none.
 * @param {readonly string[]} words
 * @param {readonly number[]} at
 * @returns {Mark[] | null}
 */
function marksAt(words, at) {
  const levels = at.map((from) => (words[from + 1]?.endsWith(":") ? /^(?<n>\d)\p{L}+$/u.exec(words[from] ?? "")?.groups?.["n"] : undefined));
  if (!levels.every(Boolean)) return null;
  return ended(at.map((opens, i) => ({ level: Number(levels[i]), opens, from: opens + MARKER_WORDS })), words.length);
}

/**
 * The markers by their shape, where one closing word closes a marker of every level, once each and in order; null otherwise.
 * @param {readonly string[]} words
 * @returns {Mark[] | null}
 */
function marksByShape(words) {
  const text = words.join(" ");
  const wordAt = (/** @type {number} */ index) => text.slice(0, index).split(" ").length - 1;
  const found = [...text.matchAll(MARKER)].map((m) => ({ closes: m.groups?.["closes"]?.toLowerCase() ?? "", level: Number(m.groups?.["n"]), opens: wordAt(m.index), from: wordAt(m.index + m[0].length) + 1 }));
  const whole = Object.values(Object.groupBy(found, ({ closes }) => closes)).find((marks) => marks?.length === TRAP_LEVELS && marks.every(({ level }, i) => level === i + 1));
  return whole ? ended(whole, words.length) : null;
}

/** @type {(blocks: readonly string[]) => string[]} The passage's words, in reading order. */
const wordsOf = (blocks) => blocks.join(" ").split(/\s+/u).filter(Boolean);

/**
 * A trap's passage cut at its stated levels: what stands before the first is the trap itself, and each level runs to the
 * next. Six rows always; a level stated twice takes the last. Where a stated place prints no marker, a passage whose
 * whole set of levels is stated is cut at its markers' shape (`marksByShape`); failing that it is not cut at all, and
 * `read` is false.
 * @param {readonly string[]} blocks the entry's paragraphs, in reading order
 * @param {readonly number[]} [at] where each marker opens, in words
 */
export function trapTiers(blocks, at = []) {
  const words = wordsOf(blocks);
  const levels = Array.from({ length: TRAP_LEVELS }, () => ({ text: "", damageFormula: "" }));
  const marks = marksAt(words, at) ?? (at.length === TRAP_LEVELS ? marksByShape(words) : null);
  for (const { level, from, to } of marks ?? []) {
    const row = levels[level - 1];
    if (!row) continue;
    row.text = words.slice(from, to).join(" ");
    row.damageFormula = TIER_DICE.exec(row.text)?.[0].replaceAll(/\s+/gu, "") ?? "";
  }
  return { description: words.slice(0, marks?.[0]?.opens ?? words.length).join(" "), levels, read: marks !== null };
}

/** How many words a place's shape is told by: a marker's, with its ordinal's ending apart. */
const SHAPE_WORDS = 3;

/** @type {(words: string[], place: number) => string} The words at a place, each letter an "a" and each digit a "9", so none of them is told. */
const shapeAt = (words, place) => words.slice(place, place + SHAPE_WORDS).join(" ").replaceAll(/\p{L}/gu, "a").replaceAll(/\p{N}/gu, "9");

/**
 * What stands where each level's marker was expected, by shape alone, and how many words off the nearest of its digit stands.
 * @param {readonly string[]} blocks
 * @param {readonly number[]} at
 * @returns {string}
 */
export function tierShapes(blocks, at) {
  const words = wordsOf(blocks);
  const places = at.map((place, i) => {
    const level = String(i + 1);
    const near = words.flatMap((word, n) => (new RegExp(`^${level}(?!\\d)`, "u").test(word) ? [n] : [])).toSorted((a, b) => Math.abs(a - place) - Math.abs(b - place))[0];
    const nearest = near === undefined ? "none near" : `nearest ${near - place} words off "${shapeAt(words, near)}"`;
    return `${level} at ${place} "${shapeAt(words, place)}", ${nearest}`;
  });
  return `${words.length} words; ${places.join("; ")}`;
}

/** The traps whose levels did not read since the last `takeUnread`, by id, each with its `tierShapes`. */
const unread = /** @type {Map<string, string>} */ (new Map());

/**
 * The traps whose levels did not read since this was last asked, and forget them.
 * @returns {[string, string][]}
 */
export function takeUnread() {
  const taken = [...unread];
  unread.clear();
  return taken;
}

/**
 * The cut passage a node carries, or an empty one where nothing was read.
 * @param {unknown} node
 */
export const tiersOf = (node) => /** @type {{tiers?: ReturnType<typeof trapTiers>} | null | undefined} */ (node)?.tiers ?? trapTiers([]);

/**
 * One trap entry's node, as `bindTrap` reads an executed one, with its passage
 * cut into `tiers`; null where the press read nothing.
 * @param {Parameters<typeof nodeOfPress>[0]} press `pressEntry`'s result
 * @param {string} id the entry's cookbook id
 */
export function nodeOf(press, id) {
  const node = nodeOfPress(press, id);
  if (!node) return null;
  const { description } = /** @type {{description?: ReadonlyArray<string | {text?: string}> | null}} */ (node.fields);
  const blocks = (description ?? []).map((block) => (typeof block === "string" ? block : (block.text ?? "")));
  const at = Object.values(TIERS[id] ?? {});
  const tiers = trapTiers(blocks, at);
  if (!tiers.read) {
    noteBlank(id, "its levels did not read at the stated positions, left in the description");
    unread.set(id, tierShapes(blocks, at));
  }
  return { ...node, tiers };
}

/**
 * Whether the entry `id` belongs to a book listed in `BOOKS`.
 * @param {string} id
 */
export const serves = (id) => bookOf(cookbookEntry(id)) in BOOKS;
