/**
 * A class's facts stated by position in the texts the executor read: a register
 * row points at the characters of a text that hold a figure or a generic word,
 * and this file's shared tables say what each generic word stands for. The row
 * ships no figure and no word, only where in the text each one stands, and a
 * hash of each text so another printing reads nothing.
 *
 * A text is one of the four a class node holds: its body columns joined, its
 * race columns joined, its key-attribute line and its requirements line
 * (`classTexts`). A span is `[text, from, to]`, a half-open range of characters
 * in that text's exact string. `spanReader` reads one back only while its text
 * hashes to the shipped hash; an altered letter anywhere in a text refuses
 * every span of that text and leaves the other texts' spans readable.
 *
 * A span is proven at compile (`readsProblems`) by what it holds: a whole figure
 * (digits, with thousands commas, bounded by non-digits, so a figure welded to
 * letters is still whole), a word whose `printKey` is in a shared table, or a
 * proper name (a tongue the class speaks, read as the page prints it).
 * Foundry-free, no pattern matching, no book: the compiler runs it under Node
 * and the transform in the browser.
 */
import { hash36, printKey } from "./printed-name.mjs";

/** The four texts a span can point into, in the order a class node holds them. */
export const SPAN_TEXTS = Object.freeze(["body", "race", "keyAttribute", "requirements"]);

const isDigit = (ch) => ch >= "0" && ch <= "9";

/** The index after the run of digits that starts at `i`. */
function digitsEnd(s, i) {
  let j = i;
  while (j < s.length && isDigit(s[j])) j++;
  return j;
}

/** Whether `key` is `prefix`, a page number, and, where `needColumn`, `c` and a column number (or optionally so). */
function isFieldKey(key, prefix, needColumn) {
  if (!key.startsWith(prefix)) return false;
  const page = digitsEnd(key, prefix.length);
  if (page === prefix.length) return false;
  if (page === key.length) return !needColumn;
  if (key[page] !== "c") return false;
  const col = digitsEnd(key, page + 1);
  return col > page + 1 && col === key.length;
}

/**
 * The four texts of an executed class node's fields: the body columns
 * (`body<page>` or `body<page>c<col>`) and the race columns (`race<page>c<col>`)
 * each joined by one space in emission order, and the two header lines as read.
 * A field that did not read as a string contributes nothing.
 * @param {object} fields the node's `fields`
 * @returns {{body: string, race: string, keyAttribute: string, requirements: string}}
 */
export function classTexts(fields) {
  const entries = Object.entries(fields ?? {}).filter(([, v]) => typeof v === "string");
  const joined = (test) => entries.filter(([k]) => test(k)).map(([, v]) => v).join(" ");
  const line = (key) => (typeof fields?.[key] === "string" ? fields[key] : "");
  return {
    body: joined((k) => isFieldKey(k, "body", false)),
    race: joined((k) => isFieldKey(k, "race", true)),
    keyAttribute: line("keyAttribute"),
    requirements: line("requirements"),
  };
}

/** A text's key: a hash of its exact characters, so the row holds nothing a reader could take for the text. */
export const textHash = (text) => hash36(String(text ?? ""));

/** The hash of each of `texts`, by text name. */
export const textHashes = (texts) => Object.fromEntries(SPAN_TEXTS.map((name) => [name, textHash(texts?.[name])]));

/** A table of generic words by `printKey`, from `{word: value}`. */
const byPrintKey = (rows) => new Map(Object.entries(rows).map(([word, value]) => [printKey(word), value]));

/** Attribute abbreviations (key attributes, requirements), by `printKey` to the system's attribute key. */
export const ATTRIBUTE_TOKENS = byPrintKey({ STR: "str", INT: "int", WIL: "wis", WIS: "wis", DEX: "dex", CON: "con", CHA: "cha" });

/** The words that say how often a class cleaves, by `printKey` to the per-level rule. */
export const CLEAVE_PHRASES = byPrintKey({
  level: { kind: "perLevel", base: 1, per: 1 },
  "class level": { kind: "perLevel", base: 1, per: 1 },
  "two class levels": { kind: "perLevel", base: 0.5, per: 0.5, round: "down" },
});

/** The two kinds of proficiency a class gains, by `printKey` to the kind. */
export const GAIN_KINDS = byPrintKey({ class: "class", general: "general" });

/** The proficiency tag a gain kind awards (`C` class, `G` general), by `GAIN_KINDS` value. */
const GAIN_TAGS = Object.freeze({ class: "C", general: "G" });

/** The characters `[from, to)` of `text`, or null where the range is not whole integers inside it. */
function sliceOf(text, from, to) {
  return Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from < to && to <= text.length ? text.slice(from, to) : null;
}

const isLetter = (ch) => ch.toLowerCase() !== ch.toUpperCase();
const isUpper = (ch) => isLetter(ch) && ch === ch.toUpperCase();

/**
 * The proper name a slice is, else null: one or more words set apart by single
 * spaces, each a capital then lower-case letters only (a printed name carries
 * no internal capital, digit or mark), with no letter touching either end, so a
 * name welded to the word beside it is not read as a whole.
 */
function properName(text, from, to) {
  const part = sliceOf(text, from, to);
  if (part === null) return null;
  if ((from > 0 && isLetter(text[from - 1])) || (to < text.length && isLetter(text[to]))) return null;
  let atStart = true;
  for (const ch of part) {
    if (ch === " ") {
      if (atStart) return null;
      atStart = true;
    } else if (atStart ? !isUpper(ch) : !isLetter(ch) || isUpper(ch)) return null;
    else atStart = false;
  }
  return atStart ? null : part;
}

/** The figure a slice is, where it is digits with thousands commas and its neighbours are not digits, else null. */
function wholeFigure(text, from, to) {
  const part = sliceOf(text, from, to);
  if (part === null || !isDigit(part[0]) || !isDigit(part[part.length - 1])) return null;
  for (const ch of part) if (!isDigit(ch) && ch !== ",") return null;
  if ((from > 0 && isDigit(text[from - 1])) || (to < text.length && isDigit(text[to]))) return null;
  return Number(part.replaceAll(",", ""));
}

/**
 * Reads spans out of a class's texts, each only while its text hashes to the shipped hash.
 * @param {{body?: string, race?: string, keyAttribute?: string, requirements?: string}} texts from `classTexts`
 * @param {Record<string, string>} hashes the shipped `textHashes`
 * @returns {{figure: (span: Array) => number|null, token: (span: Array, table: Map) => *, name: (span: Array) => string|null, holds: (name: string) => boolean}}
 *   `figure` the whole figure a span holds, `token` the table value of the word it holds, `name` the proper name it
 *   holds as printed, each null where the span is malformed, the text is not the shipped one or the span does not hold
 *   what is asked; `holds` whether a text is the shipped one
 */
export function spanReader(texts, hashes) {
  const holds = (name) => SPAN_TEXTS.includes(name) && typeof hashes?.[name] === "string" && hashes[name] === textHash(texts?.[name]);
  const at = (span, read) => (Array.isArray(span) && holds(span[0]) ? read(String(texts[span[0]]), span[1], span[2]) : null);
  return {
    holds,
    figure: (span) => at(span, wholeFigure),
    name: (span) => at(span, properName),
    token: (span, table) => at(span, (text, from, to) => {
      const part = sliceOf(text, from, to);
      return part === null ? null : (table.get(printKey(part)) ?? null);
    }),
  };
}

/**
 * What is wrong with a class row's `reads` against the texts the executor read,
 * as messages naming the group and position, never a word: an unknown text, a
 * span that does not hold a whole figure or a table word. Empty for a sound row.
 * @param {object} reads `{attributes, requirements, cleave, raceCost, gains, tongues}` as the register authors it
 * @param {object} texts from `classTexts`
 * @returns {string[]}
 */
export function readsProblems(reads, texts) {
  const read = spanReader(texts, textHashes(texts));
  const out = [];
  const figure = (where, span) => read.figure(span) === null && out.push(`${where} holds no whole figure`);
  const word = (where, span, table) => read.token(span, table) === null && out.push(`${where} holds no word of its table`);
  (reads.attributes ?? []).forEach((s, i) => word(`attributes ${i}`, s, ATTRIBUTE_TOKENS));
  (reads.requirements ?? []).forEach((r, i) => {
    word(`requirements ${i} attr`, r?.attr, ATTRIBUTE_TOKENS);
    figure(`requirements ${i} min`, r?.min);
  });
  if (reads.cleave) word("cleave", reads.cleave, CLEAVE_PHRASES);
  if (reads.raceCost) figure("raceCost", reads.raceCost);
  (reads.tongues ?? []).forEach((s, i) => read.name(s) === null && out.push(`tongues ${i} holds no proper name`));
  (reads.gains?.start ?? []).forEach((s, i) => word(`gains.start ${i}`, s, GAIN_KINDS));
  (reads.gains?.later ?? []).forEach((g, i) => {
    word(`gains.later ${i} kind`, g?.kind, GAIN_KINDS);
    (g?.at ?? []).forEach((s, j) => figure(`gains.later ${i} at ${j}`, s));
  });
  return out;
}

/**
 * The facts a class's `reads` state, looked up in its texts: key attributes,
 * requirements, the cleave rule, the proficiency gains (`C`/`G` per level, the
 * shape the class binder awards from) and the tongues it speaks. A fact whose
 * text is not the shipped one reads as blank, never as a partial list.
 * @param {object} reads the cookbook entry's `reads`, with its shipped `hashes`
 * @param {{body?: string, race?: string, keyAttribute?: string, requirements?: string}} texts from `classTexts`
 * @returns {{keyAttributes: string[], requirements: Array<{attr: string, min: number}>, cleaves: object,
 *   gains: object|null, tongues: string[]}}
 */
export function classFacts(reads, texts) {
  const reader = spanReader(texts, reads?.hashes);
  const keyAttributes = (reads?.attributes ?? []).map((span) => reader.token(span, ATTRIBUTE_TOKENS)).filter(Boolean);
  const requirements = (reads?.requirements ?? []).flatMap((row) => {
    const attr = reader.token(row?.attr, ATTRIBUTE_TOKENS);
    const min = reader.figure(row?.min);
    return attr && Number.isInteger(min) ? [{ attr, min }] : [];
  });
  const cleaves = { ...(reads?.cleave ? (reader.token(reads.cleave, CLEAVE_PHRASES) ?? {}) : {}) };
  const cells = {};
  const gain = (level, kind) => {
    const tag = GAIN_TAGS[kind];
    if (!tag || !Number.isInteger(level) || level < 1) return;
    const key = `l${level}`;
    if (!String(cells[key] ?? "").includes(tag)) cells[key] = cells[key] ? `${cells[key]}+${tag}` : tag;
  };
  for (const span of reads?.gains?.start ?? []) gain(1, reader.token(span, GAIN_KINDS));
  for (const row of reads?.gains?.later ?? []) {
    const kind = reader.token(row?.kind, GAIN_KINDS);
    for (const span of row?.at ?? []) gain(reader.figure(span), kind);
  }
  const names = (reads?.tongues ?? []).map((span) => reader.name(span));
  // A list with a span that does not read stands for no list: a partly read list is never the page's.
  const tongues = names.includes(null) ? [] : [...new Set(names)];
  return { keyAttributes, requirements, cleaves, gains: Object.keys(cells).length ? cells : null, tongues };
}
