// @ts-check
/**
 * Printed words told apart without being written: the fold and the key a word
 * is matched by, tables of generic words by that key, and a heading's capitals
 * set as a title. Pure.
 */
import { hash36 } from "./source-stamp.mjs";
import { printedText } from "./words.mjs";

/**
 * A printed label reduced to what survives extraction: accents split off and
 * dropped, case dropped, everything but letters and digits dropped. The same
 * fold the executor's `expect` compares by, so a heading that checks under one
 * checks under the other.
 * @type {(s: unknown) => string}
 */
export const foldLabel = (s) =>
  printedText(s).normalize("NFKD").replaceAll(/\p{M}/gu, "").toLowerCase().replaceAll(/[^a-z0-9]/gu, "");

/**
 * The key an unnumbered printed name is located and checked by: a hash of its
 * fold, so the row holds nothing a reader could take for the name. Empty for a
 * text with no letters or digits in it, which can locate nothing.
 * @param {unknown} text
 */
export function printKey(text) {
  const folded = foldLabel(text);
  return folded ? hash36(folded) : "";
}

/** Words a title sets in lower case when they are not its first. */
export const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on", "or", "the", "to", "with"]);

/** Tower and gate numerals, which stay in capitals. Only I, V and X: no English word is spelled from them. */
const ROMAN_RE = /^(?=[ivx]+$)x{0,3}(?:ix|iv|v?i{0,3})$/iu;

/** A plain key number: an optional letter, its digits, an optional letter, an optional stop. */
const KEY_TOKEN_RE = /^[A-Za-z]?\d+[A-Za-z]?[.:]?$/u;

/**
 * A heading set in capitals, as a name: each word's first letter raised, small
 * words lowered unless they open the name or a gloss, numerals kept, and the
 * key number left as printed, its letters raised where a plain key reads them
 * lower case (a small capital extracts as one). Presentation only — no letter
 * is added or taken away.
 * @param {unknown} text
 */
export function titleCaseHeading(text) {
  const tokens = printedText(text).normalize("NFC").trim().split(/\s+/u).filter(Boolean);
  let opening = true;
  return tokens
    .map((token, i) => {
      if (i === 0 && /\d/u.test(token)) return KEY_TOKEN_RE.test(token) ? token.toUpperCase() : token;
      const lead = /^[^\p{L}\p{N}]*/u.exec(token)?.[0] ?? "";
      const tail = /[^\p{L}\p{N}]*$/u.exec(token.slice(lead.length))?.[0] ?? "";
      const core = token.slice(lead.length, token.length - tail.length);
      // A gloss opens its own title: the word after "(" or an opening quote is
      // raised even when it is a small one.
      if (/[(“‘"]$/u.test(lead)) opening = true;
      const cased = core
        .split(/(?<mark>[-‐‑/])/u)
        .map((part, j) => {
          if (j % 2) return part;
          if (!part) return part;
          if (ROMAN_RE.test(part)) return part.toUpperCase();
          const lower = part.toLocaleLowerCase();
          if (!opening && j === 0 && SMALL_WORDS.has(lower)) return lower;
          return lower.charAt(0).toLocaleUpperCase() + lower.slice(1);
        })
        .join("");
      if (core) opening = false;
      return lead + cased + tail;
    })
    .join(" ");
}

/**
 * A table of generic words by `printKey`, from `{word: value}`.
 * @template T
 * @param {Record<string, T>} rows
 * @returns {Map<string, T>}
 */
export const byPrintKey = (rows) => new Map(Object.entries(rows).map(([word, value]) => [printKey(word), value]));

/** Attribute abbreviations (key attributes, requirements), by `printKey` to the system's attribute key. */
export const ATTRIBUTE_TOKENS = byPrintKey({ STR: "str", INT: "int", WIL: "wis", WIS: "wis", DEX: "dex", CON: "con", CHA: "cha" });

/** The number words a printed count is written in, by `printKey` to the count. */
export const COUNT_WORDS = byPrintKey({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, dozen: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20 });
