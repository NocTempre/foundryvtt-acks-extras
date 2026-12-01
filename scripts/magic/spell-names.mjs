/**
 * Printed spell names: a list split, a title resolved, a creature's spells
 * read off its prose. Pure — no Foundry global — so the importer's binder,
 * the class picker and the offline suite share one reading of a name.
 */
import { foldKey, toNumber } from "./spell-logic.mjs";

/**
 * A printed spell name as a lookup key: the reversible mark and a closing
 * abbreviation stop dropped, an ampersand read as the word, then folded.
 */
export const spellNameKey = (name) =>
  foldKey(
    String(name ?? "")
      .replace(/\*+\s*$/, "")
      .replace(/&/g, " and ")
      .trim(),
  );

/** The folded name with each word's plural dropped, so a printed plural meets a singular title. */
const singularKey = (name) =>
  foldKey(
    String(name ?? "")
      .replace(/\*+\s*$/, "")
      .replace(/&/g, " and ")
      .replace(/ies\b/gi, "y")
      .replace(/([a-z])s\b/gi, "$1"),
  );

/**
 * A resolver over known spell titles — the register's entries or the
 * world's documents. `pairs` is an iterable of `[key, name]`; the first key
 * for a name wins. `has(name)` answers whether a printed name is a title and
 * `resolve(name)` returns its key, or null.
 *
 * Three readings, in order: the name whole; the name with each word's plural
 * dropped, since a list can print a plural for a title in the singular (MM
 * p. 179); and a name closing on a stop, an abbreviation, as the one title
 * it opens — a narrow column prints a clipped title for one too long for it
 * (RR p. 189).
 */
export function titleIndex(pairs) {
  const whole = new Map();
  const singular = new Map();
  for (const [key, name] of pairs ?? []) {
    const k = spellNameKey(name);
    if (!k) continue;
    if (!whole.has(k)) whole.set(k, key);
    const s = singularKey(name);
    if (!singular.has(s)) singular.set(s, key);
  }
  const resolve = (name) => {
    const raw = String(name ?? "").trim();
    if (!raw) return null;
    const k = spellNameKey(raw);
    if (whole.has(k)) return whole.get(k);
    const s = singularKey(raw);
    if (singular.has(s)) return singular.get(s);
    if (/\.\s*\*?\s*$/.test(raw)) {
      const stem = spellNameKey(raw.replace(/\.\s*\*?\s*$/, ""));
      const hits = stem ? [...whole.entries()].filter(([t]) => t.startsWith(stem)) : [];
      if (hits.length === 1) return hits[0][1];
    }
    return null;
  };
  return { has: (name) => resolve(name) != null, resolve, size: whole.size };
}

/**
 * The names a printed list of spells holds, split on its commas, semicolons
 * and conjunctions — except an "and" that is a title's own word. `known` is
 * a predicate on a printed name (a `titleIndex`'s `has`); two neighbouring
 * fragments are rejoined on " and " when neither is a title and the join is.
 * With no `known`, every conjunction splits.
 */
export function splitSpellNames(text, known = null) {
  const frags = String(text ?? "")
    .split(/\s*(?:[,;]|\band\b|&)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (typeof known !== "function") return frags;
  const out = [];
  for (let i = 0; i < frags.length; i++) {
    let cur = frags[i];
    while (i + 1 < frags.length && !known(cur) && known(`${cur} and ${frags[i + 1]}`)) {
      cur = `${cur} and ${frags[i + 1]}`;
      i++;
    }
    out.push(cur);
  }
  return out;
}

/** The sentence around an offset, for a frequency read beside a name. */
const sentenceAround = (text, at) => {
  const start = text.lastIndexOf(". ", at) + 1;
  const end = text.indexOf(". ", at);
  return text.slice(start, end < 0 ? text.length : end + 1);
};

/**
 * The spells a creature's prose names, read four ways: "X (as the spell)",
 * "(as the spell X)", a "spell-like abilities:" list whose groups close on a
 * frequency in parentheses, and a printed repertoire "1st - a, b; 2nd - c".
 * `known` trims a paraphrase to the title its last words name, and without it
 * the words after "can cast" stand; `freqOf` reads a frequency phrase to its
 * key, and `phraseOf` reads the words to keep beside a key whose wording is
 * the book's (empty for any other). Returns
 * `{named: [{name, frequency?, frequencyText?}], repertoire: [{level, names}]}`,
 * names as printed, each once.
 */
export function scanMonsterSpells(text, { known = null, freqOf = null, phraseOf = null } = {}) {
  const prose = String(text ?? "").replace(/\s+/g, " ");
  const named = [];
  const seen = new Set();
  const add = (name, frequency = "", frequencyText = "") => {
    const n = String(name ?? "")
      .trim()
      .replace(/^(?:the|an?)\s+/i, "");
    const k = spellNameKey(n);
    if (!k || seen.has(k)) return;
    seen.add(k);
    named.push({ name: n, ...(frequency ? { frequency } : {}), ...(frequency && frequencyText ? { frequencyText } : {}) });
  };
  const freq = (s) => (typeof freqOf === "function" ? freqOf(s) || "" : "");
  const phrase = (s) => (typeof phraseOf === "function" ? phraseOf(s) || "" : "");
  for (const m of prose.matchAll(/\(as the spell ([a-z][a-z'’ -]+?)\)/gi)) {
    const around = sentenceAround(prose, m.index);
    add(m[1], freq(around), phrase(around));
  }
  const AS_THE_SPELL = /((?:[a-z][a-z'’-]*\s+){0,7}[a-z][a-z'’-]*)\s+\(as the (?:\d+(?:st|nd|rd|th)?[- ]?level )?(?:divine |arcane )?spell\)/gi;
  for (const m of prose.matchAll(AS_THE_SPELL)) {
    const words = m[1].split(/\s+/);
    let title = null;
    if (typeof known === "function") {
      for (let i = 0; i < words.length && !title; i++) {
        const cand = words.slice(i).join(" ");
        if (known(cand)) title = cand;
      }
    } else {
      const v = /\b(?:casts?|uses?|bestows?|performs?)\s+(.+)$/i.exec(m[1]);
      title = v ? v[1] : null;
    }
    if (title) {
      const around = sentenceAround(prose, m.index);
      add(title, freq(around), phrase(around));
    }
  }
  // A list may open on its frequency — "spell-like abilities thrice per
  // day:", "spell-like abilities, each of which can be used thrice per
  // day:" — or close each group on one in parentheses; a group's own
  // frequency outranks the one the list opened on. A creature may print
  // several such lists.
  for (const list of prose.matchAll(/spell-like abilities([^:.]{0,80}):\s*([^.]+)\./gi)) {
    const opening = freq(list[1] ?? "");
    const openingText = phrase(list[1] ?? "");
    for (const group of list[2].split(/;\s*(?:and\s+)?/i)) {
      const g = /^(.*?)\s*(?:\(([^)]*)\))?\s*$/.exec(group.trim());
      if (!g?.[1]) continue;
      const own = freq(g[2] ?? "");
      const frequency = own || opening;
      const frequencyText = own ? phrase(g[2] ?? "") : openingText;
      for (const name of splitSpellNames(g[1], known)) add(name, frequency, frequencyText);
    }
  }
  const repertoire = [];
  const rep = /spells in (?:its|their|his|her) repertoire[:]\s*([^.]+)\./i.exec(prose);
  if (rep) {
    for (const group of rep[1].split(/;\s*/)) {
      const g = /^(\d+)(?:st|nd|rd|th)?\s*[-–—:]\s*(.+)$/.exec(group.trim());
      if (!g) continue;
      const names = splitSpellNames(g[2], known);
      if (names.length) repertoire.push({ level: parseInt(g[1], 10), names });
    }
  }
  return { named, repertoire };
}

/**
 * Prose of the form "casts spells as a Nth-level <class>" or "the spellcasting
 * abilities of a Nth level <class>": the class word and the level, or null. The
 * level's ordinal may run straight into "level" — extraction drops the hyphen —
 * and the class may be printed in the plural.
 */
export function castsAsClass(text) {
  const m =
    /(?:casts? spells(?: and uses magic items)? as|spellcasting abilities of) (?:an? )?(\d+)(?:st|nd|rd|th)?[- ]?level ([a-z]+)/i.exec(
      String(text ?? "").replace(/\s+/g, " "),
    );
  return m ? { level: parseInt(m[1], 10), className: m[2] } : null;
}

/**
 * What a creature's prose says it casts as: a tradition key (`arcane`,
 * `divine`) where it casts that magic outright, else the class word it casts
 * as, in the singular and lower case; "" when the prose says neither.
 */
export function castSourceOf(text) {
  const prose = String(text ?? "").replace(/\s+/g, " ");
  const tradition = /\bcasts? (arcane|divine) spells\b/i.exec(prose);
  if (tradition) return tradition[1].toLowerCase();
  const CLASS_WORD =
    /\b(?:casts? spells(?: and uses magic items)? as (?:if (?:it|they) were )?|spellcasting abilities of )(?:an? |the )?(?:\d+(?:st|nd|rd|th)?[- ]?level )?([a-z]+)/i;
  const cls = CLASS_WORD.exec(prose);
  return cls ? cls[1].toLowerCase().replace(/s$/, "") : "";
}

/**
 * The level a spell holds under one of `keys` (folded tradition keys), read
 * off its lists; core's own level when the lists say nothing; null when
 * neither states one.
 */
export function levelUnder(extras, systemLevel, keys) {
  const row = (extras?.lists ?? []).find((l) => keys.has(foldKey(l?.source)));
  const raw = row?.level ?? systemLevel;
  if (raw == null || String(raw).trim() === "") return null;
  const level = toNumber(raw);
  return Number.isFinite(level) ? level : null;
}

/**
 * A printed spell name's words, lower case and unmarked, in reading order:
 * what two names that differ only in word order (or in a comma) share.
 */
const nameWords = (name) =>
  String(name ?? "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[a-z0-9]+/g) ?? [];

/** The words of a name, sorted: one key for "Greater X" and "X, Greater". */
export const spellWordsKey = (name) => nameWords(name).sort().join(" ");

/** The words key with each long word's participle or plural ending dropped, so "warded" meets "ward". */
const stemmedWordsKey = (name) =>
  nameWords(name)
    .map((w) => (w.length >= 6 ? w.replace(/(?:ed|s)$/, "") : w))
    .sort()
    .join(" ");

/**
 * The spells a name may be found by when its words come in another order (the
 * library prints a qualifier after a comma where a list prints it first) or,
 * failing that, when a long word differs only by a closing "ed" or "s".
 * `find` answers the one ref a name's words give, and null for no spell or for
 * several (an ambiguous name is never guessed at).
 *
 * @param {Iterable<[string, string]>} pairs `[ref, name]` of every spell held
 * @returns {{find: function(string): string|null, size: number}}
 */
export function spellWordsIndex(pairs) {
  const byKey = new Map();
  const byStem = new Map();
  const put = (map, key, ref) => key && map.set(key, map.has(key) && map.get(key) !== ref ? null : ref);
  for (const [ref, name] of pairs ?? []) {
    put(byKey, spellWordsKey(name), ref);
    put(byStem, stemmedWordsKey(name), ref);
  }
  return { find: (name) => (byKey.has(spellWordsKey(name)) ? byKey.get(spellWordsKey(name)) : byStem.get(stemmedWordsKey(name))) ?? null, size: byKey.size };
}

/**
 * The names a printed spell name stands for. A slash double is each side, and
 * a one-word side after the first takes the first side's leading words, so
 * "Greater A/B" is "Greater A" and "Greater B"; any other name is itself.
 */
export function spellNameForms(printed) {
  const raw = String(printed ?? "").replace(/\s+/g, " ").trim();
  const sides = raw.split("/").map((s) => s.trim()).filter(Boolean);
  if (sides.length < 2) return raw ? [raw] : [];
  const lead = sides[0].split(" ").slice(0, -1).join(" ");
  const forms = sides.map((side, i) => (i > 0 && lead && !side.includes(" ") ? `${lead} ${side}` : side));
  return [...new Set(forms)];
}

/**
 * The older edition's word and the word ACKS II prints in its place, as the
 * rulebook renames them: a spell of the first edition's "Person" is the
 * second's "Humanoid".
 */
const RENAMED = Object.freeze([["person", ["humanoid", "humanoids"]]]);

/** A name with an older edition's word put as the newer one prints it, each way singular or plural; none where it holds no such word. */
function renamedForms(name) {
  const words = String(name ?? "").split(" ");
  const at = words.findIndex((w) => RENAMED.some(([old]) => new RegExp(`^${old}s?$`, "i").test(w.replace(/[^a-z]/gi, ""))));
  if (at < 0) return [];
  const old = RENAMED.find(([o]) => new RegExp(`^${o}s?$`, "i").test(words[at].replace(/[^a-z]/gi, "")));
  return old[1].map((now) => words.map((w, i) => (i === at ? now : w)).join(" "));
}

/**
 * A printed list entry resolved to the spells it names: the name whole, else
 * each of its forms (`spellNameForms`), each through `find` (exact title, then
 * the same words in any order, then with an older edition's word renamed as the
 * rulebook renames it).
 *
 * @param {string} printed
 * @param {function(string): string|null} find a name's one ref, or null
 * @returns {{hits: {name: string, ref: string}[], misses: string[]}} the refs found and the forms that resolve nowhere
 */
export function resolveSpellName(printed, find) {
  const found = (name) => find(name) ?? renamedForms(name).map(find).find(Boolean) ?? null;
  const whole = found(printed);
  if (whole) return { hits: [{ name: printed, ref: whole }], misses: [] };
  const hits = [];
  const misses = [];
  for (const name of spellNameForms(printed)) {
    const ref = found(name);
    if (ref) hits.push({ name, ref });
    else misses.push(name);
  }
  return { hits, misses };
}

/** The words a name shares with another do not count when they only join (a "the" or an "of"). */
const JOINING = new Set(["of", "the", "a", "an", "and", "to", "in", "on", "for"]);

/** Words that count in a name: all but the joining ones. */
const meaningful = (name) => nameWords(name).filter((w) => !JOINING.has(w));

/** The words of a name that count and another name does not hold. */
export const wordsApart = (name, other) => {
  const held = new Set(meaningful(other));
  return meaningful(name).filter((w) => !held.has(w));
};

/** The creature ids of `[id, name]` pairs whose printed name holds `word`, singular or plural. */
export const creaturesNaming = (pairs, word) => {
  const one = (w) => w.replace(/s$/, "");
  return [...(pairs ?? [])].filter(([, name]) => nameWords(name).some((w) => one(w) === one(word))).map(([id]) => id);
};

/** Whether two words are one, or the longer of two long words holds the other whole (a prefixed or suffixed word finds its root). */
const sameWord = (a, b) => a === b || (a.length >= 5 && b.includes(a)) || (b.length >= 5 && a.includes(b));

/** How many of a name's words another holds. */
const sharedWords = (wanted, held) => wanted.filter((w) => held.some((h) => sameWord(w, h))).length;

/**
 * The stored spell a name with no entry of its own follows: of the candidates
 * that open on its opening word, the one that shares the most words with it;
 * among those, the one at the same `level`, else the nearest level below, else
 * the nearest above; among those, one `listed` does not hold, since a list names
 * a spell and its stand-in apart; then by name, so the choice never depends on
 * the order the library is read in. Null when none opens on that word.
 *
 * @param {string} name the printed name
 * @param {number|null} level the level the list prints it at
 * @param {{ref: string, name: string, level: number|null}[]} candidates the stored spells
 * @param {Set<string>} [listed] the refs the same list already holds
 * @returns {object|null} the chosen candidate
 */
export function substituteFor(name, level, candidates, listed = new Set()) {
  const wanted = meaningful(name);
  const scored = (candidates ?? [])
    .map((c) => ({ c, words: meaningful(c.name) }))
    .filter(({ words }) => wanted.length && words.length && sameWord(wanted[0], words[0]))
    .map(({ c, words }) => ({ c, n: sharedWords(wanted, words) }));
  if (!scored.length) return null;
  const top = Math.max(...scored.map((x) => x.n));
  const best = scored.filter((x) => x.n === top).map((x) => x.c);
  const lv = (c) => (Number.isFinite(c.level) ? c.level : null);
  const rank = (c) => {
    if (level == null || lv(c) == null) return [3, 0];
    const d = level - lv(c);
    return d === 0 ? [0, 0] : d > 0 ? [1, d] : [2, -d];
  };
  return best.sort((a, b) => {
    const [ra, da] = rank(a);
    const [rb, db] = rank(b);
    return ra - rb || da - db || listed.has(a.ref) - listed.has(b.ref) || String(a.name).localeCompare(String(b.name));
  })[0];
}

/**
 * What a name no library holds is made from. A stored spell whose own text
 * prints the name as its reverse (`reversedName`) is the spell it reverses;
 * else the stored spell it follows by shared words (`substituteFor`); else
 * nothing, and the spell stands alone.
 *
 * @param {string} name the printed name
 * @param {number|null} level the level the list prints it at
 * @param {{ref: string, name: string, level: number|null, reversedName?: string}[]} stored the spells the libraries hold
 * @param {Set<string>} [listed] the refs the same list already holds
 * @returns {{kind: "reverse"|"substitute"|"none", base: object|null}}
 */
export function mintSpell(name, level, stored, listed) {
  const key = spellWordsKey(name);
  const reverses = (stored ?? []).filter((s) => s.reversedName && spellWordsKey(s.reversedName) === key);
  if (reverses.length === 1) return { kind: "reverse", base: reverses[0] };
  const base = substituteFor(name, level, stored, listed);
  return base ? { kind: "substitute", base } : { kind: "none", base: null };
}
