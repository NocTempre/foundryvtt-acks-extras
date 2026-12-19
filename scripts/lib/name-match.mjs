// @ts-check
/**
 * Matching a printed word against names: the fold a name is compared by and
 * the one-candidate match that allows an English inflection. Pure and
 * Foundry-free; no name is stated here, a caller passes its candidates.
 */

/**
 * The fold of a printed name for matching: letters and digits, lowercased.
 *
 * @param {string | number | null | undefined} s
 * @returns {string}
 */
export const foldName = (s) => String(s ?? "").toLowerCase().replaceAll(/[^a-z0-9]/gu, "");

/**
 * Does a printed name say nothing but another's: the folded names are equal, or
 * the printed one is its plural (`s` / `es`). Compared whole: a slash or comma
 * variant is not plain, since the folded forms differ.
 * @param {string | null | undefined} printed
 * @param {string | null | undefined} name
 * @returns {boolean}
 */
export function plainNameMatch(printed, name) {
  const said = foldName(printed);
  const base = foldName(name);
  return said !== "" && base !== "" && (said === base || said === `${base}s` || said === `${base}es`);
}

/** Words that only join others, so one left beside a word taken out says nothing. */
const JOINS = new Set(["with", "of", "and", "for", "in", "on", "to", "a", "an", "the"]);
/** What opens a wording to count or measure a unit the item's quantity states already. */
const COUNTS = new Set(["1", "lb", "st", "week"]);
/** Leftovers that describe nothing alone. */
const EMPTY = /^(?:\d*|each|armor)$/iu;

/**
 * One word's fold, without its possessive or plural.
 * @param {string | undefined} word
 * @returns {string}
 */
const foldWord = (word) => foldName((word ?? "").replace(/[’']s?$/u, "")).replace(/(?<=..)(?<!s)s$/u, "");

/** @typedef {{name: string, affix: string}} NamePart a variation as a name reads it; `affix` is "prefix", "suffix" or "" for either */

/**
 * What a printed wording says beside the item it names, in parts: the words
 * before the item's name a prefix, those after it a suffix, none of them the
 * name's own. A container ("a flask of") and a word built on the name's
 * ("unholy") are suffixes, since neither reads before the name. A bracket is kept whole.
 * @param {string} printed
 * @param {string} name
 * @returns {NamePart[]} none where the wording adds nothing
 */
export function wordingParts(printed, name) {
  const named = name.split(/[\s,/&()-]+/u).map(foldWord).filter((w) => w && !JOINS.has(w));
  const held = new Set([...named, ...named.slice(1).map((w, i) => `${named[i]}${w}`)]);
  const words = printed.match(/\([^)]*\)|[^\s(]+/gu) ?? [];
  const folds = words.map((w) => (w.startsWith("(") ? "" : foldWord(w)));
  /** @type {(i: number) => boolean} Do this word and the next spell one of the name's between them. */
  const spells = (i) => Boolean(folds[i]) && Boolean(folds[i + 1]) && held.has(`${folds[i]}${folds[i + 1]}`);
  const out = folds.map((f, i) => held.has(f) || spells(i) || spells(i - 1) || (f === "" && name.includes(words[i] ?? "")));
  /** @type {(from: number, to: number) => string} What the words from one index to another say. */
  const said = (from, to) => {
    /** @type {string[]} */
    const kept = [];
    for (let i = from; i < to; i++) {
      const fold = folds[i] ?? "";
      if (out[i] || (JOINS.has(fold) && (out[i + 1] || kept.length === 0)) || (kept.length === 0 && COUNTS.has(fold))) continue;
      kept.push(words[i] ?? "");
    }
    const text = kept.join(" ").replace(/[,;]+$/u, "");
    const bare = kept.length === 1 ? text.replaceAll(/^\(|\)$/gu, "") : text;
    return EMPTY.test(bare) ? "" : bare.charAt(0).toUpperCase() + bare.slice(1);
  };
  const at = Math.max(0, out.indexOf(true));
  const leads = folds[at - 1] !== "of" && folds.slice(0, at).every((f) => named.every((n) => !f.endsWith(n)));
  return [{ name: said(0, at), affix: leads ? "prefix" : "suffix" }, { name: said(at, words.length), affix: "suffix" }].filter((part) => part.name);
}

/**
 * The words that go before a name and after it, prefixes spaced and suffixes
 * after a comma. A part that states no side leads where it is one word.
 * @param {NamePart[]} parts
 * @returns {{before: string, after: string}}
 */
export function nameSides(parts) {
  const leads = (/** @type {NamePart} */ p) => (p.affix || (/\s/u.test(p.name) ? "suffix" : "prefix")) === "prefix";
  return { before: parts.filter(leads).map((p) => p.name).join(" "), after: parts.filter((p) => !leads(p)).map((p) => p.name).join(", ") };
}

/**
 * An item's name with its parts on either side.
 * @param {string} name
 * @param {NamePart[]} parts
 * @returns {string}
 */
export function nameWith(name, parts) {
  const { before, after } = nameSides(parts);
  return `${before ? `${before} ` : ""}${name}${after ? `, ${after}` : ""}`;
}

/** English inflectional endings a printed word and a library name may differ by. */
const INFLECTIONS = new Set(["s", "es", "ed", "er", "ers", "ing", "ings", "ion", "ions", "ation", "ment", "ance", "ence", "ist"]);
/** The shortest fold the inflection match accepts, so a short word cannot swallow an unrelated name. */
const MIN_STEM = 4;

/**
 * The one candidate (an object with a `name`) that a printed word names, or
 * null. An exact fold wins and the first such candidate answers. Failing that,
 * a candidate answers when its fold and the word's fold differ only by an
 * English inflection (one is the other plus an ending from a short fixed set)
 * and the shorter fold is at least four characters; the match holds only when
 * the candidates that qualify carry one folded name, so an ambiguous word
 * answers null rather than a guess.
 *
 * @template {{ name?: string | null }} T
 * @param {string | null | undefined} word
 * @param {Iterable<T | null | undefined> | null | undefined} candidates
 * @returns {T | null}
 */
export function matchProficiency(word, candidates) {
  const target = foldName(word);
  if (!target) return null;
  /** @type {T[]} */
  const list = [];
  for (const c of candidates ?? []) if (c && foldName(c.name)) list.push(c);
  const exact = list.find((c) => foldName(c.name) === target);
  if (exact) return exact;
  const inflected = list.filter((c) => {
    const name = foldName(c.name);
    const [short, long] = name.length < target.length ? [name, target] : [target, name];
    return short.length >= MIN_STEM && long.startsWith(short) && INFLECTIONS.has(long.slice(short.length));
  });
  return new Set(inflected.map((c) => foldName(c.name))).size === 1 ? inflected[0] ?? null : null;
}
