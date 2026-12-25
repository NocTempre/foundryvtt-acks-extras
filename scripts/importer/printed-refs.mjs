// @ts-check
/**
 * The page references a book prints in its own text: where each stands, which
 * book it names and which PDF page. Foundry-free. This is the one place a
 * printed page reference is read; `ref-targets.mjs` finds what is on the page
 * and `prose.mjs` writes the link.
 */
import { REGISTRY } from "./books.mjs";

/**
 * One reference: `start` and `end` in the text, `page` and `last` PDF pages, and `words` the run of its sentence that led to it.
 * @typedef {{start: number, end: number, book: string, page: number, last: number, words: string}} PrintedRef
 */

/** @typedef {{label: string, short?: string, pages: number, printedOffset?: number}} RefBook */

/** The page mark and its first numbers. */
// ratchet-ok: the one mechanical read of a printed page mark, asked for by the owner (docs/importer/DECISIONS.md, 2026-12-24)
const MARK = /(?<![\p{L}\d])(?:pp?\.|pg\.?|pages?)\s*(?<first>\d{1,3})(?:\s*[-–—]\s*(?<last>\d{1,3}))?/giu;
/** What after a number says it is no page: a figure broken by a space, or run into a word. */
const BROKEN = /^(?:[\d\p{L}]|\s\d)/u;
/** A further page of the same list. */
const MORE = /,\s*(?<a>\d{1,3})(?:\s*[-–—]\s*(?<z>\d{1,3}))?(?=\s*(?:[),;]|$))/uy;
/** Where a sentence ends before the reference. */
const STOP = /[.!?]\s+(?=[\p{Lu}(])/gu;
/** The clause after a reference, up to its first mark. */
const CLAUSE = /^[^.,;:()!?]*/u;
/** How many words after a reference may still name its book ("p. 5 of the ..."). */
const AFTER = 6;

/** Titles printed beside a page that no registered book answers for: the first edition's rules and other lines. */
const OUTSIDE = ["ACKS", "Adventurer Conqueror King", "Axioms", "Auran Empire Primer", "Barbarian Conquerors of Kanahu", "Domains at War", "Shadowdark"];
/** Short names that are also words of the rules, so they name a book only in its full title. */
const WORDS = new Set(["PC", "CAT", "LE", "TT", "SHEET"]);

/**
 * A text's words, marks gone and case folded unless a word is all capitals.
 * @param {string} text
 * @returns {string[]}
 */
const wordsOf = (text) =>
  text.replaceAll(/['’]/gu, "").split(/[^\p{L}\d]+/u).filter(Boolean).map((word) => (/^[\p{Lu}\d]+$/u.test(word) ? word : word.toLowerCase()));

/**
 * @param {string} word
 * @returns {string}
 */
const folded = (word) => word.toLowerCase();

/**
 * Every way a book's name is printed, as words: its title whole, without the line's name, and up to its colon or comma.
 * @param {string} label
 * @param {string} short
 * @returns {string[][]}
 */
function titlesOf(label, short) {
  const forms = new Set([label]);
  for (const form of forms) {
    forms.add(form.split(/[:,]/u, 1)[0] ?? form);
    for (const lead of ["ACKS II ", "ACKS ", `${short} `]) if (form.startsWith(lead)) forms.add(form.slice(lead.length));
  }
  return [...forms].map((form) => wordsOf(form).filter((word) => folded(word) !== "and").map(folded));
}

/** @typedef {{book: string, words: string[], exact: boolean}} Title a name in print; `book` is "" for one no registered book answers for */

/**
 * @param {Record<string, RefBook>} books
 * @returns {Title[]}
 */
const titlesIn = (books) => [
  ...OUTSIDE.map((title) => ({ book: "", words: wordsOf(title).map(folded), exact: false })),
  ...Object.entries(books).flatMap(([book, { label, short = "" }]) => [
    ...titlesOf(label, short).map((words) => ({ book, words, exact: false })),
    ...(short && !WORDS.has(short) ? [{ book, words: [short], exact: true }] : []),
  ]),
];

const KNOWN = titlesIn(REGISTRY);

/**
 * The book a run of text names last, the longest name where two start together; null where it names none.
 * @param {string} text
 * @param {Title[]} titles
 * @returns {string | null}
 */
function bookNamed(text, titles) {
  const words = wordsOf(text).filter((word) => folded(word) !== "and");
  /** @type {{at: number, size: number, book: string} | null} */
  let best = null;
  for (const title of titles) {
    const size = title.words.length;
    for (let at = words.length - size; at >= 0; at--) {
      if (title.words.some((word, i) => word !== (title.exact ? words[at + i] : folded(words[at + i] ?? "")))) continue;
      const ends = at + size;
      const held = best ? best.at + best.size : -1;
      if (ends > held || (ends === held && size > (best?.size ?? 0))) best = { at, size, book: title.book };
      break;
    }
  }
  return best?.book ?? null;
}

/**
 * Every page reference printed in a text of book `home`, in order. A
 * reference names the book its sentence names, else `home`; one naming a book
 * the module does not know, or a page that book has not got, is left out.
 * @param {string} text plain text or HTML
 * @param {string} home register id of the book the text was read from, "" for none
 * @param {Record<string, RefBook>} [books]
 * @returns {PrintedRef[]}
 */
export function printedRefs(text, home, books = REGISTRY) {
  const titles = books === REGISTRY ? KNOWN : titlesIn(books);
  /** @type {PrintedRef[]} */
  const refs = [];
  let from = 0;
  for (const match of text.matchAll(MARK)) {
    const start = match.index;
    let end = start + match[0].length;
    if (BROKEN.test(text.slice(end))) continue;
    const lead = text.slice(from, start);
    const stop = [...lead.matchAll(STOP)].at(-1);
    const words = stop ? lead.slice(stop.index + stop[0].length) : lead;
    const after = (CLAUSE.exec(text.slice(end))?.[0] ?? "").split(/\s+/u).slice(0, AFTER + 1).join(" ");
    const book = bookNamed(words, titles) ?? bookNamed(after, titles) ?? home;
    const { pages = 0, printedOffset = 0 } = books[book] ?? {};
    const add = (/** @type {number} */ at, /** @type {Record<string, string | undefined>} */ { first, last }) => {
      const page = Number(first) + printedOffset;
      if (page > printedOffset && page <= pages) refs.push({ start: at, end, book, page, last: Math.min(pages, Math.max(page, Number(last ?? 0) + printedOffset)), words });
    };
    add(start, { first: match.groups?.["first"], last: match.groups?.["last"] });
    MORE.lastIndex = end;
    for (let more = MORE.exec(text); more; more = MORE.exec(text)) {
      end = MORE.lastIndex;
      add(more.index + more[0].search(/\d/u), { first: more.groups?.["a"], last: more.groups?.["z"] });
    }
    from = end;
  }
  return refs;
}
