/**
 * A block's text as ordered tokens, the addressing a map line's reads use. A
 * token is a run of letters and digits, or one other character: so `3rd` and
 * `XY1` are one token each, and `5+`, `10%` and `well-known` are two, two and
 * three. Whitespace is not a token. Every token keeps its offsets in the text,
 * so a span of tokens reads back as the text as printed, punctuation inside
 * the span included. Characters are classified one by one; nothing here looks
 * for a word (`docs/importer/PIPELINE.md`, principle 2).
 */
import { foldLabel } from "../printed-name.mjs";

/** Whether a character is a letter or a digit of any script. */
const isWordChar = (ch) => (ch >= "0" && ch <= "9") || ch.toLowerCase() !== ch.toUpperCase();

/** Whether a character is whitespace, the no-break space included. */
const isGap = (ch) => ch === " " || ch === "\u00a0" || ch === "\t" || ch === "\n" || ch === "\r";

/**
 * The tokens of a text, in order.
 *
 * @param {string} text
 * @returns {{text: string, start: number, end: number}[]} `end` is exclusive
 */
export function tokensOf(text) {
  const source = String(text ?? "");
  const out = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (isGap(ch)) {
      i++;
    } else if (isWordChar(ch)) {
      let j = i + 1;
      while (j < source.length && isWordChar(source[j])) j++;
      out.push({ text: source.slice(i, j), start: i, end: j });
      i = j;
    } else {
      out.push({ text: ch, start: i, end: i + 1 });
      i++;
    }
  }
  return out;
}

/**
 * The `n` tokens from ordinal `at` as the text prints them, or null where the
 * span is not a whole count of tokens inside the text.
 *
 * @param {string} text the block's text
 * @param {{text: string, start: number, end: number}[]} tokens `tokensOf(text)`
 * @param {number} at
 * @param {number} n
 * @returns {string|null}
 */
export function spanText(text, tokens, at, n) {
  if (!Number.isInteger(at) || !Number.isInteger(n) || at < 0 || n < 1 || at + n > tokens.length) return null;
  return String(text).slice(tokens[at].start, tokens[at + n - 1].end);
}

/**
 * A span's tokens folded to one key: case, accents and every non-letter,
 * non-digit dropped, the fold `printKey` hashes, so `two-handed` and
 * `Two Handed` are one.
 *
 * @param {{text: string}[]} tokens
 * @param {number} at
 * @param {number} n
 * @returns {string}
 */
export const foldSpan = (tokens, at, n) => foldLabel(tokens.slice(at, at + n).map((t) => t.text).join(" "));

/** Whether a token is a word: it holds a letter or a digit the fold keeps (its `foldSpan` is not empty). */
export const isWord = (token) => foldSpan([token], 0, 1) !== "";
