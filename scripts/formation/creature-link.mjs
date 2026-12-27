/**
 * A creature a drawn table row names, found and linked: the one reading every
 * surface that shows a zone or delve table's result shares (the journey's
 * encounter card, the delve's whispered draw, the city's incident line).
 *
 * `creatureResolver` is printed creature names against the world's actors and
 * the imported library (`resolveCreature` for one name). `linkCreatureNames`
 * reads a row's text for the names it can find whole and turns each into the
 * `@UUID` link the card already draws, the rest of the sentence kept as
 * printed. A row that names nothing the world or library holds is returned
 * unchanged by answering `null`: a miss is a book line, not an error, and
 * nothing is imported by the draw.
 */
import { foldCreatureNames, joinCreatureNames, looseCreatureName, nameKeys, qualifierKeys, slug } from "../lib/vocab.mjs";
import { libraryRows } from "../lib/library.mjs";
import { optTable } from "../lib/tables.mjs";
import { ANIMAL_TYPE, TEMPLATE_TYPE } from "../lib/constants.mjs";
import { variantCreatures, variantNames } from "../lib/template-variants.mjs";

/** @typedef {(name: string) => ({uuid?: string | null, variant?: string} | null | undefined)} Answer a printed name to the document or row it names, a template's variant by its key */
/** @typedef {{start: number, end: number, uuid: string, variant?: string, count?: string}} NameHit where a name stands in a text, and the count printed beside it */

/** The actor types a printed creature name may name; a place or a group that bears one is no creature. */
const CREATURE_TYPES = new Set(["monster", "character", ANIMAL_TYPE, TEMPLATE_TYPE]);

/**
 * A resolver of printed creature names against the creatures of the world and
 * the imported library, matched through the name-form fold so "Horse, War"
 * finds "War Horse". The world's actors are read and folded once, on the
 * resolver's first call, and the library's index rows (`libraryRows`, so a
 * creature resolves with no shelf loaded) on the first name the world does not
 * hold; every call after reads the same pools, so a row of many names costs one
 * fold of the library, not one a name. A name no pool entry's keys meet falls
 * to `looseCreatureName` (a family head, a number, an abbreviation, a
 * truncation) over both pools together, so an exact match anywhere outranks a
 * loose one and the world outranks the library. A name no actor bears may be a
 * template's variant (`variantCreatures`): the caller awaits `loadVariantCreatures`
 * first, and a variant's word alone counts where one template has it. `standIn` answers what a
 * terrain grid's notes say of a label (`standInOf`). A call answers the actor, or a
 * row carrying its `name` and `uuid`, or null: a miss is a book line, not an
 * error.
 * @param {{standIn?: (name: string) => {as?: string}|null}} [options]
 */
export function creatureResolver({ standIn = () => null } = {}) {
  let world = null;
  let library = null;
  let both = null;
  /** @type {ReturnType<typeof variantNames> | null} */
  let variants = null;
  const poolOf = (rows) => ({ rows, folded: foldCreatureNames(rows.map((a) => a?.name ?? "")) });
  const holding = (pool, wanted) =>
    pool.rows.findIndex((_, i) => {
      for (const k of pool.folded.keys(i)) if (wanted.has(k)) return true;
      return false;
    });
  /** The one row of a pool a noun phrase of the notes names, by its own words or its qualifier; null where none or several do. */
  const baseIn = (pool, phrase) => {
    const wanted = slug(phrase);
    const fits = pool.rows.filter((r) => qualifierKeys(r?.name).has(wanted));
    return new Set(fits.map((r) => slug(r.name))).size === 1 ? fits[0] : null;
  };
  return (/** @type {string} */ name) => {
    const wanted = nameKeys(name);
    world ??= poolOf((game.actors?.contents ?? []).filter((a) => CREATURE_TYPES.has(a.type)));
    const inWorld = holding(world, wanted);
    if (inWorld >= 0) return world.rows[inWorld];
    library ??= poolOf(libraryRows("Actor", (row) => CREATURE_TYPES.has(row.type)));
    const inLibrary = holding(library, wanted);
    if (inLibrary >= 0) return library.rows[inLibrary];
    variants ??= variantNames();
    const inTemplates = variants.named(name);
    if (inTemplates) return inTemplates;
    // The page's notes say what a label stands in for: the world's row for it first, then the library's.
    const stand = standIn(name);
    if (stand?.as) {
      const hit = baseIn(world, stand.as) ?? baseIn(library, stand.as) ?? variants.loose(stand.as);
      if (hit) return hit;
    }
    both ??= { rows: [...world.rows, ...library.rows], folded: joinCreatureNames(world.folded, library.folded) };
    const variant = variants.loose(name, both.folded);
    if (variant) return variant;
    const at = looseCreatureName(name, both.folded);
    return at === null ? null : both.rows[at];
  };
}

/**
 * What the imported encounters document says of a label printed on a terrain's
 * monster grid (`monsterStandIns`): `{as, die}` where the notes under the grid
 * say it stands in for another creature (`as`, the notes' noun phrase) or the
 * label rolls a die for its type (`die`); null for a label the notes do not
 * mention, with no table named, or with nothing imported.
 * @param {string} name
 * @param {string|null} table
 * @returns {{as?: string, die?: string}|null}
 */
export function standInOf(name, table) {
  if (!table) return null;
  return optTable("encounters", "monsterStandIns")?.[table]?.[slug(name)] ?? null;
}

/**
 * The rows of the world and the library that are the kinds of a family a label
 * names with a die to roll for its type ("Head (roll d4 for type)"): every
 * creature whose name is that head and a qualifier, the world's first, as the
 * rows a Judge picks among. Empty where the label rolls no die (`standInOf`) or
 * the catalogues hold no member of the head.
 */
export function creatureFamily(name, { table = null } = {}) {
  if (!standInOf(name, table)?.die) return [];
  const head = slug(String(name).replace(/\([^)]*\)/g, " "));
  const rows = [
    ...(game.actors?.contents ?? []).filter((a) => CREATURE_TYPES.has(a.type)),
    ...libraryRows("Actor", (row) => CREATURE_TYPES.has(row.type)),
    ...variantCreatures(),
  ];
  const seen = new Set();
  return rows.filter((r) => {
    const n = String(r?.name ?? "");
    const at = n.indexOf(",");
    if (at < 1 || slug(n.slice(0, at)) !== head || seen.has(slug(n))) return false;
    seen.add(slug(n));
    return true;
  });
}

/** One printed creature name against the creatures of the world and the library (`creatureResolver`, made for the one call). */
export const resolveCreature = (name) => creatureResolver()(name);

/** A name is at most this many words; a longer run of words is a sentence. */
const MAX_NAME_WORDS = 5;

/** A paragraph of at most this many words is a heading or a list of creatures; a longer one is prose, read only beside a count. */
const LIST_ROW_WORDS = 20;

const WORD = String.raw`\p{L}+(?:['’]\p{L}+)*(?:-\p{L}+)*`;
const DICE = String.raw`\d+d\d+(?:\s*[+×x*-]\s*\d+)?`;
const COUNT = new RegExp(`(${DICE}|\\d+)\\s+(?=\\p{L})`, "giu");
const WORD_AT = new RegExp(WORD, "uy");
const NAME_SHAPE = new RegExp(`^${WORD}(?: ${WORD}){0,${MAX_NAME_WORDS - 1}}$`, "u");
/** What may follow a name for it to be whole: the end, punctuation, or a joining word. */
const NAME_END = /^\s*(?:$|[,;:.()*—–[/]|(?:and|or|plus)\b)/iu;
/** A sentence's next word: any after a plural, and after one creature a verb, whose "s" no single creature's own name takes. */
const PLURAL = /[^s]s$/iu;
const NEXT_WORD = /^ (?<word>\p{L}+)/u;
/**
 * Whether a counted name is whole before the sentence that goes on: "1d6 Rattlers in …", "1 Rattler steps …", and not "1 Orc warrior".
 * @param {string} name
 * @param {string} rest
 */
const runsOn = (name, rest) => {
  const next = NEXT_WORD.exec(rest)?.groups?.word ?? "";
  return next !== "" && (PLURAL.test(name) || PLURAL.test(next));
};
const JOIN = /^\s*,?\s*(?:and|or|plus)\s+/iu;
const PAREN_COUNT = new RegExp(String.raw`\(\s*(?:${DICE}|\d+)\s*\)`, "giu");
/** The last word of a text, found where a word begins: not the tail of a longer one. */
const LAST_WORD = new RegExp(String.raw`(?<![\p{L}'’-])${WORD}$`, "u");
const LEADING_COUNT = new RegExp(`^(?:${DICE}|\\d+)\\s+`, "iu");

/** Whether a bare number at `at` introduces a count: it opens a clause or follows a joining word. */
const countsAt = (seg, at) => {
  const before = seg.slice(0, at).trimEnd();
  return before === "" || /[,;:.(]$/.test(before) || /\b(?:of|by|with|and|or|plus)$/i.test(before);
};

/** The words from `from` as the end offset of each, up to `MAX_NAME_WORDS`, joined by single spaces only. */
function wordEnds(seg, from) {
  const ends = [];
  let at = from;
  while (ends.length < MAX_NAME_WORDS) {
    WORD_AT.lastIndex = at;
    const m = WORD_AT.exec(seg);
    if (!m) break;
    at = m.index + m[0].length;
    ends.push(at);
    if (seg[at] !== " ") break;
    at += 1;
  }
  return ends;
}

/**
 * The longest name starting at `from` that ends where a name ends and resolves: `{end, uuid}` or null.
 * @param {string} seg
 * @param {number} from
 * @param {Answer} resolve
 * @returns {{end: number, uuid: string, variant?: string} | null}
 */
function nameAt(seg, from, resolve) {
  const ends = wordEnds(seg, from);
  for (let n = ends.length; n >= 1; n--) {
    const rest = seg.slice(ends[n - 1]);
    if (!NAME_END.test(rest) && !runsOn(seg.slice(from, ends[n - 1]), rest)) continue;
    const found = resolve(seg.slice(from, ends[n - 1]));
    if (found?.uuid) return { end: ends[n - 1], uuid: found.uuid, variant: found.variant };
  }
  return null;
}

/**
 * A count's names in a text segment: the name after the count, and each name a joining word then adds, with its own count where it has one.
 * @param {string} seg
 * @param {Answer} resolve
 * @returns {NameHit[]}
 */
function countedNames(seg, resolve) {
  /** @type {NameHit[]} */
  const hits = [];
  for (const m of seg.matchAll(COUNT)) {
    if (!/d/i.test(m[1]) && !countsAt(seg, m.index)) continue;
    let count = m[1];
    let from = m.index + m[0].length;
    for (;;) {
      const hit = nameAt(seg, from, resolve);
      if (!hit) break;
      if (!hits.some((h) => h.start === from)) hits.push({ start: from, count, ...hit });
      const join = JOIN.exec(seg.slice(hit.end));
      if (!join) break;
      from = hit.end + join[0].length;
      const next = LEADING_COUNT.exec(seg.slice(from));
      count = next ? next[0].trim() : "";
      if (next) from += next[0].length;
    }
  }
  return hits;
}

/**
 * The name a parenthesised count follows ("Name (2d4)"): the longest run of words just before it that resolves.
 * @param {string} seg
 * @param {Answer} resolve
 * @returns {NameHit[]}
 */
function namesBeforeCounts(seg, resolve) {
  /** @type {NameHit[]} */
  const hits = [];
  for (const m of seg.matchAll(PAREN_COUNT)) {
    const before = seg.slice(0, m.index).replace(/ +$/, "");
    const starts = [];
    let end = before.length;
    while (starts.length < MAX_NAME_WORDS) {
      const word = LAST_WORD.exec(before.slice(0, end));
      if (!word) break;
      starts.unshift(word.index);
      if (before[word.index - 1] !== " ") break;
      end = word.index - 1;
    }
    for (let n = starts.length; n >= 1; n--) {
      const start = starts[starts.length - n] ?? 0;
      const found = resolve(before.slice(start));
      if (found?.uuid) {
        hits.push({ start, end: before.length, uuid: found.uuid, variant: found.variant, count: m[0].slice(1, -1).trim() });
        break;
      }
    }
  }
  return hits;
}

/**
 * The clauses of a list row, each as `{start, end}` of its name words: parentheses, counts and marks left out.
 * @param {string} seg
 * @param {Answer} resolve
 * @returns {NameHit[]}
 */
function listNames(seg, resolve) {
  const masked = seg
    .replace(/\([^)]*\)/g, (s) => " ".repeat(s.length))
    .replace(/\b(?:and|or|plus)\b/gi, (s) => ";".repeat(s.length));
  /** @type {NameHit[]} */
  const hits = [];
  const whole = [...masked.matchAll(/[^;]+/g)];
  // An inverted name ("Horse, War") is one clause with its comma.
  const tryClause = (start, text, allowComma) => {
    const lead = LEADING_COUNT.exec(text.trimStart());
    if (lead) return;
    const label = text.replace(/[*.\s]+$/u, "").trim();
    if (!label || (!allowComma && /,/.test(label))) return;
    const flat = label.replace(/,/g, "");
    if (!NAME_SHAPE.test(flat.replace(/\s+/g, " "))) return;
    const found = resolve(label);
    if (!found?.uuid) return;
    const from = start + text.indexOf(label);
    hits.push({ start: from, end: from + label.length, uuid: found.uuid, variant: found.variant });
  };
  if (whole.length === 1 && (masked.match(/,/g) ?? []).length === 1) {
    tryClause(whole[0].index, whole[0][0], true);
    if (hits.length) return hits;
  }
  for (const piece of whole) for (const part of piece[0].matchAll(/[^,]+/g)) tryClause(piece.index + part.index, part[0], false);
  return hits;
}

/**
 * An answer that asks each printed name once.
 * @param {Answer} answer
 * @returns {Answer}
 */
function asked(answer) {
  /** @type {Map<string, ReturnType<Answer>>} */
  const memo = new Map();
  return (name) => {
    if (!memo.has(name)) memo.set(name, answer(name));
    return memo.get(name);
  };
}

/**
 * Every name a text segment holds that resolves, in reading order and none over another: `{start, end, uuid, count?}`.
 * @param {string} seg
 * @param {Answer} resolve
 * @returns {NameHit[]}
 */
function namesIn(seg, resolve) {
  const hits = countedNames(seg, resolve);
  const more = namesBeforeCounts(seg, resolve);
  if (seg.trim().split(/\s+/u).length <= LIST_ROW_WORDS) more.push(...listNames(seg, resolve));
  for (const hit of more) if (hits.every((h) => hit.start >= h.end || h.start >= hit.end)) hits.push(hit);
  return hits.sort((a, b) => a.start - b.start);
}

/**
 * The creatures a table result's text names, read as `linkCreatureNames` reads them, each with
 * the count printed beside it ("" for none).
 * @param {string} text the result's name or description
 * @param {Answer} [answer]
 * @returns {{uuid: string, variant: string, formula: string}[]}
 */
export function namedCreatures(text, answer = creatureResolver()) {
  const resolve = asked(answer);
  return text.split(/<[^>]*>/u).filter((seg) => seg.trim())
    .flatMap((seg) => namesIn(seg, resolve).map(({ uuid, variant = "", count = "" }) => ({ uuid, variant, formula: count })));
}

/**
 * The names a table result's text holds that the world or the library holds
 * too, as `@UUID[<uuid>]{<name as printed>}` links in the same text; `null`
 * when it names none. `text` is plain text or HTML, and only its text between
 * tags is read.
 *
 * Three readings, each linking a name only where the name is whole (what
 * follows it is the end, punctuation, a parenthesis, a mark or
 * "and"/"or"/"plus"): the words after a count ("2d6 …", or a bare number
 * opening a clause), the words before a parenthesised count ("Name (2d4)"),
 * each taken as the longest run that resolves, and, in a short paragraph (a
 * heading, a list), each clause of it ("Name (3), Name (1)") or the paragraph
 * as one name. A longer paragraph is read only beside a count, so a name in
 * the middle of a sentence stays text. A name `answer` does not know, and a
 * name that runs into more words than a name has, link nothing. A counted name
 * whose sentence goes on is whole (`runsOn`).
 *
 * @param {string} text the result's name or description
 * @param {Answer} [answer]
 * @returns {string|null}
 */
export function linkCreatureNames(text, answer = creatureResolver()) {
  const memo = new Map();
  const resolve = (name) => (memo.has(name) ? memo.get(name) : memo.set(name, answer(name)).get(name));
  const parts = String(text ?? "").split(/(<[^>]*>)/);
  let any = false;
  const out = parts.map((seg) => {
    if (seg.startsWith("<") || !seg.trim()) return seg;
    const hits = countedNames(seg, resolve);
    const more = namesBeforeCounts(seg, resolve);
    if (seg.trim().split(/\s+/).length <= LIST_ROW_WORDS) more.push(...listNames(seg, resolve));
    for (const hit of more) if (!hits.some((h) => hit.start < h.end && h.start < hit.end)) hits.push(hit);
    if (!hits.length) return seg;
    any = true;
    hits.sort((a, b) => a.start - b.start);
    let built = "";
    let at = 0;
    for (const h of hits) {
      built += `${seg.slice(at, h.start)}@UUID[${h.uuid}]{${seg.slice(h.start, h.end)}}`;
      at = h.end;
    }
    return built + seg.slice(at);
  });
  return any ? out.join("") : null;
}
