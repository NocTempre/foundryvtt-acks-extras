/**
 * A printed name, read rather than shipped.
 *
 * An adventure's own names — a gate, a guild, a quarter — are the book's
 * expression, so a register row and the cookbook entry compiled from it carry
 * a neutral label ("POI 30") and a LOCATOR, and the words come off the Judge's
 * own page when the document is built. Two locators, because a book prints two
 * kinds of heading: a keyed place opens with its key number, which is a pointer
 * like a page number and ships as written; a name with no number beside it is
 * located by a key of its folded letters, which finds and identifies the words
 * without saying what they are. At import a key identifies only: the executor
 * reads whatever stands under a row's box, and the compiler and verifier prove
 * the key against the reference copy.
 *
 * Foundry-free: the runtime matches with it in the browser, the compiler
 * locates with it under Node, and the two must agree to the character.
 */
import { hash36 } from "../lib/source-stamp.mjs";

export { hash36 } from "../lib/source-stamp.mjs";

/**
 * A printed label reduced to what survives extraction: accents split off and
 * dropped, case dropped, everything but letters and digits dropped. The same
 * fold the executor's `expect` compares by, so a heading that checks under one
 * checks under the other.
 */
export const foldLabel = (s) =>
  String(s ?? "").normalize("NFKD").replaceAll(/\p{M}/gu, "").toLowerCase().replaceAll(/[^a-z0-9]/g, "");

/**
 * The key an unnumbered printed name is located and checked by: a hash of its
 * fold, so the row holds nothing a reader could take for the name. Empty for a
 * text with no letters or digits in it, which can locate nothing.
 */
export function printKey(text) {
  const folded = foldLabel(text);
  return folded ? hash36(folded) : "";
}

/**
 * The key a magic item is found by, in a heading and in a table row alike: the
 * `printKey` of the name once a bracketed marker of one to three letters is
 * dropped. A row prints its marker as small-capital initials in brackets where
 * a heading has none, so the two spellings of one item give one key.
 */
export const itemKey = (text) => printKey(String(text ?? "").replaceAll(/\[\s*\p{L}{1,3}\s*\]/gu, ""));

/** Where a text breaks into the tokens `holdsKey` tests: whitespace and the marks a list or a heading sets between words. */
const KEY_TOKEN_BREAK = /[\s,;:()[\]{}"“”]+/u;

/**
 * Whether a text holds a printed name whose key is `key`: any one of its
 * tokens folds to it. The name is found without being written — a list's first
 * entry is located by the key of its folded letters, the way a heading is.
 * An empty key holds nothing.
 */
export function holdsKey(text, key) {
  if (!key) return false;
  return String(text ?? "").split(KEY_TOKEN_BREAK).some((token) => token && printKey(token) === key);
}

/**
 * Where the `occurrence`th token of a text whose key is `key` stands:
 * `{idx, len}` into the text as given, or null. The tokens are the ones
 * `holdsKey` tests, so a name found there is found here, and the name is
 * located without being written. A token keeps whatever punctuation the break
 * marks leave on it (a full stop, a hyphen); the caller strips what it does
 * not want. An empty key finds nothing.
 */
export function keyTokenAt(text, key, occurrence = 1) {
  if (!key) return null;
  const s = String(text ?? "");
  const breaks = new RegExp(KEY_TOKEN_BREAK.source, "gu");
  let start = 0;
  let seen = 0;
  for (;;) {
    const m = breaks.exec(s);
    const token = s.slice(start, m ? m.index : s.length);
    if (token && printKey(token) === key && ++seen === occurrence) return { idx: start, len: token.length };
    if (!m) return null;
    start = m.index + m[0].length;
  }
}

/** The most runs one heading is joined from: a heading wraps over a few lines, and a display-heavy page holds hundreds of runs. */
const HEADING_MAX_RUNS = 8;

/**
 * Every candidate heading on a page: the runs set at `minH` or taller, taken
 * where they stand consecutively, and every contiguous join of them up to
 * `HEADING_MAX_RUNS` runs, since a heading that wraps its line prints as two
 * runs and a page can set another heading's run beside it. Callers match a
 * group's `printKey` against a key.
 *
 * @param {{str: string, h: number}[]} items a page's runs, in the order given
 * @param {number} minH the smallest height that counts as display type
 * @returns {{text: string, from: number, to: number}[]} `text` is the joined
 *   runs, space-separated; `from` and `to` index `items`, both inclusive
 */
export function headingGroups(items, minH) {
  const groups = [];
  let start = -1;
  const close = (end) => {
    for (let from = start; from <= end; from++) {
      for (let to = from; to <= end && to - from < HEADING_MAX_RUNS; to++) {
        const text = items.slice(from, to + 1).map((it) => String(it.str ?? "").trim()).filter(Boolean).join(" ");
        if (text) groups.push({ text, from, to });
      }
    }
    start = -1;
  };
  items.forEach((it, i) => {
    if (it.h >= minH) {
      if (start < 0) start = i;
    } else if (start >= 0) close(i - 1);
  });
  if (start >= 0) close(items.length - 1);
  return groups;
}

/** The first heading group whose key is `key`, or null: where a keyed heading stands on a page. */
export const findHeading = (items, minH, key) =>
  key ? headingGroups(items, minH).find((g) => printKey(g.text) === key) ?? null : null;

/** The first run of non-space characters: where a keyed heading prints its number. */
export const firstToken = (text) => /^\s*(\S+)/.exec(String(text ?? ""))?.[1] ?? "";

/**
 * A key number reduced the way `foldLabel` reduces a label, except that a dash
 * or a slash between its parts is kept, as "-" or "/": "1-3." and "13." are two
 * keys, and so are "1/2" and "12". Any printed dash folds to the hyphen, and
 * the stop that closes the key, a full stop or a colon, is dropped.
 */
const keyFold = (s) =>
  String(s ?? "").normalize("NFKD").replaceAll(/\p{M}/gu, "").toLowerCase()
    .replaceAll(/[‐‑‒–—]/gu, "-").replaceAll(/[^a-z0-9/-]/g, "").replaceAll(/^[-/]+|[-/]+$/g, "");

/** A key number at the head of a heading, closed by its stop and a space: "30. ", "20/20U. ", and "4c - f. " spaced. */
const KEY_HEAD = /^\s*([A-Z]?\d+[A-Za-z]?(?:\s*[-–/]\s*[A-Z]?\d*[A-Za-z]?)*)\s*[.:](?=\s|$)/u;

/** The key a heading opens with: its key number where one stands closed by its stop, else its first token. */
export const leadingKey = (text) => KEY_HEAD.exec(String(text ?? ""))?.[1] ?? firstToken(text);

/** Whether a heading opens with this key number — "36." is not "36U.", "3." is not "30." and "1-3." is not "13.". */
export const opensWithNumber = (text, number) => Boolean(keyFold(number)) && keyFold(leadingKey(text)) === keyFold(number);

/**
 * A keyed heading without its key number: what a body of people is called when
 * it is named after the place it keeps. A text that opens with no key number is
 * returned as it came.
 */
export const withoutKeyNumber = (text) =>
  String(text ?? "").replace(/^\s*[A-Z]?\d+(?:[A-Za-z][-–][A-Za-z]|[A-Za-z]?(?:[-–]\d+[A-Za-z]?)?)(?:\/[A-Z]?\d+[A-Za-z]?)?\.\s+/u, "").trim();

/** Words a title sets in lower case when they are not its first. */
const SMALL_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on", "or", "the", "to", "with"]);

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
 */
export function titleCaseHeading(text) {
  const tokens = String(text ?? "").normalize("NFC").trim().split(/\s+/u).filter(Boolean);
  let opening = true;
  return tokens
    .map((token, i) => {
      if (i === 0 && /\d/u.test(token)) return KEY_TOKEN_RE.test(token) ? token.toUpperCase() : token;
      const lead = /^[^\p{L}\p{N}]*/u.exec(token)[0];
      const tail = /[^\p{L}\p{N}]*$/u.exec(token.slice(lead.length))[0];
      const core = token.slice(lead.length, token.length - tail.length);
      // A gloss opens its own title: the word after "(" or an opening quote is
      // raised even when it is a small one.
      if (/[(“‘"]$/u.test(lead)) opening = true;
      const cased = core
        .split(/([-‐‑/])/u)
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
 * Whether a printed line's CASE carries nothing: it is set in capitals, or in
 * small capitals, whose glyphs extract as a scatter of upper and lower case.
 * A naturally cased line has lower-case letters, no
 * capital after a lower-case letter inside a word, and no word but a small one
 * opening in lower case. Decided where the page can be seen, by the compiler,
 * and shipped as the heading's `caps`.
 */
export function caseCarriesNothing(text) {
  const words = String(text ?? "").normalize("NFC").split(/[\s\-‐‑/]+/u).map((w) => w.replaceAll(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(Boolean);
  if (words.every((w) => !/\p{Ll}/u.test(w))) return true;
  return words.some((w) => /\p{Ll}.*\p{Lu}/u.test(w) || (/^\p{Ll}/u.test(w) && !SMALL_WORDS.has(w.toLocaleLowerCase())));
}

/**
 * What a binder names a document built from an entry: the words the executor
 * read off the page — set as a title when the page prints them in capitals or
 * small capitals, left as printed otherwise, and without the colon a label
 * closes with — or the entry's own neutral label when the page gave none.
 * @param {{fields?: {name?: {title?: string|null, caps?: boolean}}}|null} node an executed entry
 * @param {string} fallback the entry's shipped label
 */
export function printedNameOf(node, fallback = "") {
  const read = String(node?.fields?.name?.title ?? "").trim().replace(/\s*:$/u, "");
  if (!read) return fallback;
  const named = node.fields.name.caps === true || !/\p{Ll}/u.test(read) ? titleCaseHeading(read) : read;
  // A heading that wraps after a slash reads "A/ B": the space is the line
  // break's, so the slash is given its other one. "A/B" is left as printed.
  return named.replaceAll(/(\S)\/ (?=\S)/gu, "$1 / ").replaceAll(/(\S) \/(?=\S)/gu, "$1 / ");
}

/** The fewest letters a keyed word holds: a shorter piece could split a weld at a false edge. */
const KEYED_WORD_MIN = 3;

/**
 * A text's words and figures, by key. Each run of letters is split whole, by
 * position and in order, into words of at least three letters whose `printKey`
 * is in `vocab`; each run of digits is a figure. A run the vocabulary does not
 * split whole, or splits more than one way, is one word with no key. So a word
 * the text layer welded to the next one still reads, and a word the vocabulary
 * does not hold reads as unknown, never as a near one. Positions are into the
 * text as given. The words are found without being written: `vocab` holds keys.
 * @param {string} text
 * @param {{has: (key: string) => boolean}} vocab `printKey`s
 * @returns {({key: string|null, from: number, to: number}|{figure: number, from: number, to: number})[]}
 */
export function keyedWords(text, vocab) {
  const out = [];
  for (const m of String(text ?? "").matchAll(/\p{L}+|\p{N}+/gu)) {
    const run = m[0];
    const at = (from, to) => ({ from: m.index + from, to: m.index + to });
    if (/^\p{N}/u.test(run)) {
      out.push({ figure: Number(run), ...at(0, run.length) });
      continue;
    }
    // ways[i]: how run[0, i) splits — undefined none, a list of pieces one way, null more than one.
    const ways = new Array(run.length + 1).fill(undefined);
    ways[0] = [];
    for (let i = 0; i < run.length; i++) {
      if (ways[i] === undefined) continue;
      for (let j = i + KEYED_WORD_MIN; j <= run.length; j++) {
        if (!vocab.has(printKey(run.slice(i, j)))) continue;
        ways[j] = ways[j] === undefined && ways[i] !== null ? [...ways[i], [i, j]] : null;
      }
    }
    const split = ways[run.length];
    if (!split) out.push({ key: null, ...at(0, run.length) });
    else for (const [i, j] of split) out.push({ key: printKey(run.slice(i, j)), ...at(i, j) });
  }
  return out;
}

/**
 * The name a grid row's words print: its tidied label (the press's `tidy`)
 * from the first of `read` to the last, `read` being `keyedWords` over it. A
 * word the text layer welded to the one before it is set apart by a space, and
 * it and the name's first word open with a capital, since a small capital
 * extracts lower-case and the tidy restores only the opening of a comma part.
 * A linking word, and the noun a figure counts, keep the case they are set in.
 * @param {string} tidy
 * @param {{from: number, to: number}[]} read
 * @returns {string}
 */
export function printedRowName(tidy, read) {
  let name = "";
  for (const [i, w] of read.entries()) {
    const word = tidy.slice(w.from, w.to);
    const gap = i ? tidy.slice(read[i - 1].to, w.from) : "";
    const kept = i > 0 && (gap !== "" || SMALL_WORDS.has(word.toLowerCase()) || /\d$/u.test(tidy.slice(0, w.from)));
    name += i && !gap ? " " : gap;
    name += kept ? word : `${word[0].toUpperCase()}${word.slice(1)}`;
  }
  return name;
}
