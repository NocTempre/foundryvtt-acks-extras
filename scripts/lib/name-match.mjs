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
