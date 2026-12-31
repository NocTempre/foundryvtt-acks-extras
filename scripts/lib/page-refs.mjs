// @ts-check
/**
 * Printed page references of the module's own words: which book and page each
 * names, how it is written as a link, and a tooltip's text without them. A page
 * is read only where it stands inside one of the module's own language strings,
 * or is the citation its element says it shows (`markOwn`), so one named in
 * imported text or typed by a user stays the plain words it is. Foundry-free.
 */
import { REGISTRY } from "./books.mjs";

/**
 * One reference in a text: `page` is the PDF page, `name` the one way it is written, and `label` the same where it stands, less the book in a list.
 * @typedef {{start: number, end: number, book: string, page: number, name: string, label: string}} PageRef
 */

/** @typedef {{short?: string, printedOffset?: number, chapters?: Readonly<Record<string, number>>}} RefBook */

/** Books whose short name is no English word or measure, so a bare number after one is a page. */
// ratchet-ok: run over shown text, imported text too; links only a page the module's own words or a template's mark vouch for, and stores nothing
const BARE = /^(?:RR|JJ|MM|BTA|TT|AX\d)$/u;

const PAGES = String.raw`\d+(?:\s?(?:[-–]|to)\s?\d+)?`;

/**
 * @param {Record<string, RefBook>} books
 * @returns {RegExp}
 */
const refPattern = (books) => {
  const shorts = Object.values(books).flatMap(({ short }) => short ?? []).toSorted((a, b) => b.length - a.length).join("|");
  // ratchet-ok: run over shown text, imported text too; links only a page the module's own words or a template's mark vouch for, and stores nothing
  return new RegExp(String.raw`\b(?<short>${shorts}) ?(?:(?:ch\. ?|App\. ?)(?<chapter>\d+|[A-Z])\b(?:, p\. ?(?<within>\d+))?(?<heading>, (?:"[^"]+"|[A-Z][\w' ]+(?=[);]|$)))?|(?<pdf>PDF )?(?<mark>pp?\. ?)?(?<pages>${PAGES}(?:, ${PAGES}(?=\s*(?:[),.;·]|$)))*))`, "gu");
};

const KNOWN = refPattern(REGISTRY);

/**
 * The pages of one list, "22, 45-47", each a reference of its own.
 * @param {string} pages
 * @param {{start: number, end: number, book: string, short: string, offset: number}} list where the whole match stands, and its book
 * @returns {PageRef[]}
 */
function listed(pages, { start, end, book, short, offset }) {
  let at = end - pages.length;
  return pages.split(", ", pages.length).map((part, nth) => {
    // ratchet-ok: run over shown text, imported text too; links only a page the module's own words or a template's mark vouch for, and stores nothing
    const [first = "", last] = part.split(/\s?(?:[-–]|to)\s?/u, 2);
    const said = last ? `pp. ${first}-${last}` : `p. ${first}`;
    const name = `${short} ${said}`;
    const ref = { start: nth ? at : start, end: at + part.length, book, page: Number(first) + offset, name, label: nth ? said : name };
    at = ref.end + ", ".length;
    return ref;
  });
}

/** The marks round a citation while a text is read: zero-width spaces, never kept in what is drawn or saved. */
const MARK = "\u{200B}";
const OPENS = `${MARK}${MARK}`;
const CLOSES = `${OPENS}${MARK}`;
// ratchet-ok: finds the module's own marks and no words
const SPAN = new RegExp(`${MARK}{2,}(?<cite>[^${MARK}]+)${MARK}{3,}`, "gu");

/** The parts of a language string something is put in, and those a citation is. */
// ratchet-ok: a part of a language string, never page text
const SLOT = /\{(?<name>\w+)\}/u;
// ratchet-ok: a part of a language string, never page text
const CITE_SLOT = /(?:cite|page)s?$/iu;

/** What is left of a bracket, a sentence or a " · " part that held nothing but references. */
const EMPTY = /^[\s(),.:;·]*$/u;

/** The letters of its own words a string needs to be told from other text at all, and to be told inside one. */
const FEWEST = 3;
const LETTERS = 8;

/** @type {(text: string) => boolean} whether a text holds a marked citation */
export const isMarked = (text) => text.includes(OPENS);

/** @type {(cite: string) => string} */
const marked = (cite) => `${OPENS}${cite}${CLOSES}`;

/**
 * Where a language string names a page: `cite` as written, or null where one is
 * put in, and the string's own words on each side, the nearest first. An
 * `alone` one is told only where the whole string stands by itself.
 * @typedef {{cite: string | null, before: string[], after: string[], alone: boolean}} Place
 */

/** @typedef {{written: Map<string, Place[]>, slots: Place[]}} OwnPages written ones by their first page, and those put in */

/** @type {(match: string) => string} the book and first number a written reference opens with */
// ratchet-ok: reads only the module's own language strings, and what is compared with them
const headOf = (match) => /^\D*\d*/u.exec(match)?.[0] ?? match;

/**
 * Every place the module's own language strings name a page.
 * @param {Iterable<string>} strings
 * @returns {OwnPages}
 */
export function ownPages(strings) {
  /** @type {OwnPages} */
  const own = { written: new Map(), slots: [] };
  const add = (/** @type {Place & {cite: string}} */ place) => {
    // Its own bracket opens before the page.
    const head = headOf(place.cite.replace(/^\(/u, ""));
    own.written.set(head, [...(own.written.get(head) ?? []), place]);
  };
  for (const string of strings) {
    // A string of citations alone is one citation, however many pages it names.
    if (EMPTY.test(string.replaceAll(KNOWN, "")) && pageRefs(string).length > 0) {
      add({ cite: string, before: [], after: [], alone: true });
      continue;
    }
    // The odd parts are the names of what is put in.
    const parts = string.split(SLOT);
    const words = parts.filter((_, at) => at % 2 === 0);
    const slots = parts.filter((_, at) => at % 2 === 1);
    const letters = words.join("").replaceAll(KNOWN, "").match(/\p{L}/gu)?.length ?? 0;
    const told = letters >= FEWEST;
    const alone = letters < LETTERS;
    for (const [at, part] of words.entries()) {
      const earlier = words.slice(0, at).toReversed();
      const later = words.slice(at + 1);
      for (const ref of part.matchAll(KNOWN)) {
        if (!told || pageRefs(ref[0]).length === 0) continue;
        add({ cite: ref[0], before: [part.slice(0, ref.index), ...earlier], after: [part.slice(ref.index + ref[0].length), ...later], alone });
      }
      if (told && CITE_SLOT.test(slots[at] ?? "")) own.slots.push({ cite: null, before: [part, ...earlier], after: later, alone });
    }
  }
  return own;
}

/** What stands before and after one string in a text the module joined of several. */
const OPEN = /(?:^\s*| · |\n)$/u;
const SHUT = /^(?:\s*$| · |\n)/u;

/**
 * Whether a string's own words stand round a citation, the nearest touching it
 * and the rest in their order beyond.
 * @param {Place} place
 * @param {string} left the text up to the citation
 * @param {string} right the text from its end
 * @returns {boolean}
 */
function standsIn({ before, after, alone }, left, right) {
  const [near = "", ...earlier] = before;
  const [next = "", ...later] = after;
  if (!left.endsWith(near) || !right.startsWith(next)) return false;
  let end = left.length - near.length;
  for (const words of earlier) {
    end = left.slice(0, end).lastIndexOf(words);
    if (end === -1) return false;
  }
  let start = next.length;
  for (const words of later) {
    const at = right.indexOf(words, start);
    if (at === -1) return false;
    start = at + words.length;
  }
  return !alone || (OPEN.test(left.slice(0, end)) && SHUT.test(right.slice(start)));
}

/** How a citation put in with its own bracket opens. */
const BRACKET = " (";

/** What may stand between two references put in as one citation. */
// ratchet-ok: run over shown text; joins only the module's own citations into one link, and stores nothing
const BETWEEN = /^(?:[;,] | and | · )$/u;

/**
 * A drawn text with each of the module's own citations marked.
 * @param {string} text
 * @param {OwnPages} own
 * @param {string[]} [shown] the citations the element says it shows
 * @returns {string}
 */
export function markOwn(text, own, shown = []) {
  const found = [...text.matchAll(KNOWN)];
  /** @type {{start: number, end: number}[]} */
  const spans = [];
  for (const [nth, ref] of found.entries()) {
    const start = ref.index;
    if (start < (spans.at(-1)?.end ?? 0)) continue;
    const written = own.written.get(headOf(ref[0]))?.find((place) => text.startsWith(place.cite ?? "", start) && standsIn(place, text.slice(0, start), text.slice(start + (place.cite ?? "").length)));
    if (written) {
      spans.push({ start, end: start + (written.cite ?? "").length });
      continue;
    }
    let end = start + ref[0].length;
    const ends = [end];
    for (const next of found.slice(nth + 1)) {
      if (!BETWEEN.test(text.slice(end, next.index))) break;
      end = next.index + next[0].length;
      ends.unshift(end);
    }
    const left = text.slice(0, start);
    const said = shown.find((cite) => cite && text.startsWith(cite, start));
    // A citation is put in with its bracket or without.
    const cut = said ? start + said.length : ends.find((each) => own.slots.some((place) => standsIn(place, left, text.slice(each)) || (left.endsWith(BRACKET) && text[each] === ")" && standsIn(place, left.slice(0, -BRACKET.length), text.slice(each + 1)))));
    if (cut) spans.push({ start, end: cut });
  }
  let out = text;
  for (const { start, end } of spans.toReversed()) out = out.slice(0, start) + marked(out.slice(start, end)) + out.slice(end);
  return out;
}

/**
 * A text without its marks, and the pages its marked spans name where they then stand.
 * @param {string} text
 * @returns {{words: string, refs: PageRef[]}}
 */
export function markedRefs(text) {
  const bare = (/** @type {string} */ part) => part.replaceAll(MARK, "");
  let words = "";
  let at = 0;
  /** @type {PageRef[]} */
  const refs = [];
  for (const span of text.matchAll(SPAN)) {
    const cite = span.groups?.["cite"] ?? "";
    words += bare(text.slice(at, span.index));
    const { length } = words;
    refs.push(...pageRefs(cite).map((ref) => ({ ...ref, start: ref.start + length, end: ref.end + length })));
    words += cite;
    at = span.index + span[0].length;
  }
  return { words: words + bare(text.slice(at)), refs };
}

/**
 * Every page a citation names, in order. A list of pages after one short name is a reference each.
 * @param {string} text
 * @param {Record<string, RefBook>} [books]
 * @returns {PageRef[]}
 */
export function pageRefs(text, books = REGISTRY) {
  const pattern = books === REGISTRY ? KNOWN : refPattern(books);
  return [...text.matchAll(pattern)].flatMap((match) => {
    const { short = "", chapter, within, heading = "", pdf, mark, pages } = match.groups ?? {};
    const [book, { printedOffset = 0, chapters = {} }] = Object.entries(books).find(([, each]) => each.short === short) ?? ["", {}];
    const start = match.index;
    const end = start + match[0].length;
    if (chapter) {
      const folio = Number(within ?? chapters[chapter] ?? 0);
      const name = within ? `${short} p. ${within}${heading}` : match[0];
      return folio ? [{ start, end, book, page: folio + printedOffset, name, label: name }] : [];
    }
    if (!pages || !(mark || pdf || BARE.test(short))) return [];
    return listed(pages, { start, end, book, short: pdf ? `${short} PDF` : short, offset: pdf ? 0 : printedOffset });
  });
}

/** Where a tooltip's sentences end: the dot of "p.", "ch." and "App." ends none. */
const STOP = String.raw`(?<=(?<!\b(?:pp?|ch|App))[!.?]\s)`;

/** Where its " · " parts, its sentences and its lines end. */
// ratchet-ok: run over shown text, imported text too; links only a page the module's own words or a template's mark vouch for, and stores nothing
const PARTS = new RegExp(String.raw`(?<= · )|(?<=[\n>])|${STOP}`, "u");

/**
 * A tooltip's text with its marked references taken out: a bracket, a " · "
 * part or a sentence of references alone goes whole; one named inside a
 * sentence stays, since the sentence needs it.
 * @param {string} text
 * @returns {string}
 */
export function withoutRefs(text) {
  const cut = (/** @type {string} */ part) => {
    const { words, refs } = markedRefs(part);
    let left = words;
    for (const { start, end } of refs.toReversed()) left = left.slice(0, start) + left.slice(end);
    return refs.length > 0 ? left : null;
  };
  // ratchet-ok: run over shown text, imported text too; links only a page the module's own words or a template's mark vouch for, and stores nothing
  const bracketless = text.replaceAll(/\s?\((?<inside>[^()]*)\)/gu, (whole, /** @type {string} */ inside) => {
    const left = cut(inside);
    if (left === null) return whole;
    return EMPTY.test(left) ? "" : ` (${left.replaceAll(/^[\s,;:·]+|[\s,;:·]+$/gu, "")})`;
  });
  const kept = bracketless.split(PARTS).filter((part) => {
    const left = cut(part);
    return left === null || !EMPTY.test(left);
  });
  return markedRefs(kept.join("")).words.trim().replace(/ ·$/u, "");
}
