/**
 * Stage 2 transform: a stored cell of the Attribute Adjustments by Age table
 * (RR 19, the registry's `influence.ageAdjustments`) to the score deltas it
 * prints. It reads the stored cell only: it opens no book and matches no word.
 *
 * The extraction stores each progressive cell raw, as printed. Its words are
 * signed whole figures, each followed by the abbreviation of the attribute it
 * applies to, which `ATTRIBUTE_TOKENS` (`text-spans.mjs`) keys by its
 * `printKey`. A figure set against its abbreviation with no space between, and
 * an abbreviation whose letters arrive apart, still read. `lib/aging.mjs`
 * `progressiveAdjustments` reads every stored row through `ageDeltas`.
 */
import { printKey } from "../printed-name.mjs";
import { ATTRIBUTE_TOKENS } from "../text-spans.mjs";

/**
 * The deltas one stored cell prints, `{str?, int?, wis?, dex?, con?, cha?}`,
 * summing a score the cell names twice. Null for a cell that is not a string,
 * holds no figure, opens with a word that is not a figure, or holds a word that
 * is no attribute abbreviation, so a cell reads whole or not at all.
 *
 * @param {unknown} cell the stored progressive cell
 * @returns {Record<string, number>|null}
 */
export function ageDeltas(cell) {
  if (typeof cell !== "string") return null;
  const words = cell.replace(/[−–—]/g, "-").replace(/[-+]?\d+/g, " $& ").split(/[\s,]+/).filter(Boolean);
  const pairs = [];
  for (const word of words) {
    if (/^[-+]?\d+$/.test(word)) pairs.push([Number(word), ""]);
    else if (pairs.length) pairs[pairs.length - 1][1] += word;
    else return null;
  }
  const out = {};
  for (const [delta, letters] of pairs) {
    const key = ATTRIBUTE_TOKENS.get(printKey(letters));
    if (!key) return null;
    out[key] = (out[key] ?? 0) + delta;
  }
  return pairs.length ? out : null;
}
