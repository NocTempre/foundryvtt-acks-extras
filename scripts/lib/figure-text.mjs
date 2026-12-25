// @ts-check
/**
 * How a weight and a sum of gold print — pure, Foundry-free. Every surface that
 * shows one of these figures reads through here, so a badge, a chat line, a
 * tooltip and a sheet cannot disagree about how the same number looks.
 * The caller chooses what an unknown figure reads as: `gpText` makes 0 of one,
 * `gpLabel` and `stoneLabel` make the dash.
 */

/** An em dash, the one "nothing here" mark. */
export const DASH = "—";

/** The six sixths of a stone as the books print them. Index = sixths. */
const SIXTHS = ["", "¹⁄₆", "¹⁄₃", "¹⁄₂", "²⁄₃", "⁵⁄₆"];
/** Sixths of a stone in one stone, the unit weights are counted in. */
export const SIXTHS_PER_STONE = 6;

/**
 * A weight in sixths of a stone as it prints: `4`, `¹⁄₆`, `2¹⁄₂`, and a dash for
 * nothing at all. Anything that is not a whole number of sixths (a hand-typed
 * 0.25) falls back to two decimals so it is never silently rounded to a
 * fraction it is not; a weight too small to print still weighs something and
 * reads `<0.01`.
 * @param {number | string | null | undefined} weight6 sixths of a stone
 * @returns {string}
 */
export function stoneLabel(weight6) {
  const w = Number(weight6);
  if (!Number.isFinite(w) || w <= 0) return DASH;
  if (!Number.isInteger(w)) {
    const stone = Math.round((w / SIXTHS_PER_STONE) * 100) / 100;
    return stone > 0 ? String(stone) : "<0.01";
  }
  const whole = Math.floor(w / SIXTHS_PER_STONE);
  const rest = w % SIXTHS_PER_STONE;
  if (!rest) return String(whole);
  return `${whole || ""}${SIXTHS[rest] ?? ""}`;
}

/**
 * A sum of gold as the figure a sentence or a badge shows: to the copper,
 * trailing zeros dropped, no grouping (`0.03`, `0.5`, `1200`), so a sum under a
 * gold piece never reads as nothing. An unreadable sum reads `0`. The unit is
 * the caller's, since the sentences that carry this figure write their own.
 * @param {number | string | null | undefined} gp
 * @returns {string}
 */
export function gpText(gp) {
  const n = Number(gp);
  return String(Math.round((Number.isFinite(n) ? n : 0) * 100) / 100);
}

/**
 * A gold amount with its unit (`1200 gp`). `null`, `undefined`, a blank or a
 * non-number reads as a dash: an unknown price is not a free one.
 * @param {number|string|null} [cost]
 * @returns {string}
 */
export function gpLabel(cost) {
  if (cost === null || cost === undefined || cost === "") return DASH;
  const n = Number(cost);
  if (!Number.isFinite(n)) return DASH;
  return `${gpText(n)} gp`;
}

const NUMERALS = ["", "I", "II", "III", "IV", "V", "VI"];

/**
 * A market's class as the books write it, "" for none.
 * @param {number | null | undefined} cls
 */
export const classNumeral = (cls) => NUMERALS[cls ?? 0] ?? "";
