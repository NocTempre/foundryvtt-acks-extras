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
 * passage cut there.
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

/**
 * A trap's passage cut at its stated levels: what stands before the first is the trap itself, and each level runs to the
 * next. Six rows always; a level stated twice takes the last. Where a stated place prints no marker the passage is not
 * cut at all, and `read` is false.
 * @param {readonly string[]} blocks the entry's paragraphs, in reading order
 * @param {readonly number[]} [at] where each marker opens, in words
 */
export function trapTiers(blocks, at = []) {
  const words = blocks.join(" ").split(/\s+/u).filter(Boolean);
  const levels = Array.from({ length: TRAP_LEVELS }, () => ({ text: "", damageFormula: "" }));
  const marks = at.map((from) => ({ from, level: /^(?<n>\d)\p{L}+$/u.exec(words[from] ?? "")?.groups?.["n"], closes: words[from + 1]?.endsWith(":") }));
  const read = marks.every(({ level, closes }) => level && closes);
  if (!read || !marks.length) return { description: words.join(" "), levels, read };
  for (const [i, { from, level }] of marks.entries()) {
    const row = levels[Number(level) - 1];
    if (!row) continue;
    row.text = words.slice(from + MARKER_WORDS, at[i + 1] ?? words.length).join(" ");
    row.damageFormula = TIER_DICE.exec(row.text)?.[0].replaceAll(/\s+/gu, "") ?? "";
  }
  return { description: words.slice(0, at[0] ?? 0).join(" "), levels, read };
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
  const tiers = trapTiers((description ?? []).map((block) => (typeof block === "string" ? block : (block.text ?? ""))), Object.values(TIERS[id] ?? {}));
  if (!tiers.read) noteBlank(id, "its levels did not read at the stated positions, left in the description");
  return { ...node, tiers };
}

/**
 * Whether the entry `id` belongs to a book listed in `BOOKS`.
 * @param {string} id
 */
export const serves = (id) => bookOf(cookbookEntry(id)) in BOOKS;
