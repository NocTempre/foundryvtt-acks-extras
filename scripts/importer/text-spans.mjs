/**
 * A class's facts stated by position in the texts the executor read: a register
 * row points at the characters of a text that hold a figure or a generic word,
 * and this file's shared tables say what each generic word stands for. The row
 * ships no figure and no word, only where in the text each one stands.
 *
 * A text is one of the four a class node holds: its body columns joined, its
 * race columns joined, its key-attribute line and its requirements line
 * (`classTexts`). A span is `[text, from, to]`, a half-open range of characters
 * in that text's exact string. `spanReader` reads whatever stands at the span
 * and answers only where that has the shape asked for; `classFacts` leaves a
 * value that does not read blank, and a list with such a span blank whole.
 *
 * A span is proven at compile (`readsProblems`) by what it holds: a whole figure
 * (digits, with thousands commas, bounded by non-digits, so a figure welded to
 * letters is still whole), a word whose `printKey` is in a shared table, or a
 * proper name (a tongue the class speaks, read as the page prints it). Where the text layer welds a name to the
 * word beside it, a weld record (`weldNames`) states the run of letters and the names inside it, and the compile
 * and the import both prove each gap holds nothing or words of `TONGUE_JOINERS` only.
 * The chargen chapter's Languages section (`def.classmeta.startingTongues`) holds the same kind of body text, and
 * its row states the common tongue's name by one span over it (`reads.common`).
 * A template's Proficiencies cell is stated the same way (`profCellProblems`,
 * `readProfCell`): per entry a span for the name, one for a printed selection and
 * one for a rank, over the cell's folded text (`profCellText`).
 * A class's abilities column is stated the same way, one list of entries per progression
 * row (`abilitiesCellProblems`, `readAbilitiesCell`), each entry a name and, where the
 * page brackets one, a selection.
 * A template's name cell is stated the same way, one entry per row (`templateNameProblems`,
 * `readTemplateName`): a name and, where the page brackets one, an annotation.
 * A person's weapons are stated the same way over the two texts of its quick-stat
 * line that name them (`attackTexts`, `weaponSpanProblems`, `readWeapons`): one
 * span per printed weapon.
 * A person's equipment is stated over the line's whole printed text
 * (`equipmentSpanProblems`, `readEquipment`): one span per piece of the list, so
 * a clause that sets a condition and a joining word stand in no span. A span of a
 * thing the line puts in a bag names the sheet's list for that bag as its third part.
 * A person's class, level, save, proficiencies and spells are stated over the same text
 * (`personFactsProblems`, `readPersonFacts`), the proficiencies as a template
 * cell's entries are.
 * Weapons, equipment and a person's facts are read by position too: what stands
 * at the spans is read where it passes the proof the compiler ran on it, and is
 * blank where it does not.
 * A map place's name is stated over the text of a box (`nameSpanProblems`,
 * `readNameSpan`): one span, the hash of the box's text, and the place's own key,
 * which the span's `printKey` must equal. The box-and-span check (`boxSpanProblems`)
 * is shared with the terrain hints.
 * A creature's stat-block words are stated the same way (`statCellProblems`,
 * `readStatCells`): per cell a record of spans over the staged cell, or for the
 * spellcasting sentence over the description's text (`descriptionText`). What a
 * word span means comes only from the shared table of its slot, never from the
 * row, and a figure is read by its characters, a decimal point included.
 * An equipment entry's own price, weight, damage die and, for a vessel, what it
 * holds and a day's need are stated over the description's text
 * (`statedFiguresProblems`, `readStatedFigures`), a figure beside the unit word
 * a table of its own names.
 * A vehicle table's crew cell is stated over the staged cell, one record per
 * row (`crewCellProblems`, `readCrewCell`): the counts of a driver, of warriors
 * or of passengers, each a span over a whole count, so no word joins them.
 * A merchandise grid's price cells are stated the same way (`priceCellProblems`,
 * `readPriceCell`): per row, per price column, a list of coin records, each a
 * span over the digits straight before its coin letters.
 * Foundry-free, no pattern matching, no book: the compiler runs it under Node
 * and the transform in the browser.
 */
import { hash36, printKey } from "./printed-name.mjs";
import { ANY, LOWEST } from "../classes/attributes.mjs";
import { slug } from "../lib/vocab.mjs";
import { PLACE_CONTAINER } from "../character-sheet/pdf/plan.mjs";
import { ATTRIBUTE_TOKENS, COUNT_WORDS, byPrintKey } from "../lib/printed-words.mjs";

export { ATTRIBUTE_TOKENS, COUNT_WORDS, byPrintKey } from "../lib/printed-words.mjs";

/** The texts a span can point into, in the order a class node holds them. */
const SPAN_TEXTS = Object.freeze(["body", "race", "keyAttribute", "requirements", "templateInt"]);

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
 * The texts of an executed class node's fields: the body columns
 * (`body<page>` or `body<page>c<col>`) and the race columns (`race<page>c<col>`: the
 * race's own pages, or the boxes a class's `tongues` bounds, one field per box)
 * each joined by one space in emission order, and the two header lines and the sentence on the templates' Intellect bonus as read.
 * A field that did not read as a string contributes nothing.
 * @param {object} fields the node's `fields`
 * @returns {{body: string, race: string, keyAttribute: string, requirements: string, templateInt: string}}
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
    templateInt: line("templateInt"),
  };
}

/** @typedef {{hash: string, at: number[]}} FigureSpan A figure in a line of running text: the hash of its box's text, and where the figure stands in it. */

/**
 * What is wrong with a market record's figure span against the text its box reads, empty when it holds.
 * @param {string} text
 * @param {FigureSpan} span
 * @param {string} figure `families`, a whole number, or `marketClass`, a numeral with no letter against it
 * @returns {string[]}
 */
export function figureSpanProblems(text, span, figure) {
  const out = boxSpanProblems(text, span);
  if (out.length) return out;
  const [from = 0, to = 0] = span.at;
  if (figure === "families") return wholeFigure(text, from, to) === null ? ["the span holds no whole figure"] : [];
  const isNumeral = ["I", "II", "III", "IV", "V", "VI"].includes(text.slice(from, to));
  const isBare = [text.charAt(from - 1), text.charAt(to)].every((ch) => ch.toLowerCase() === ch.toUpperCase());
  return isNumeral && isBare ? [] : ["the span holds no whole numeral"];
}

/** A text's key: a hash of its exact characters, so the row holds nothing a reader could take for the text. */
export const textHash = (text) => hash36(String(text ?? ""));

/** `ATTRIBUTE_TOKENS` and the words a page names the key attribute with where it is the character's lowest score. */
export const KEY_ATTRIBUTE_TOKENS = new Map([...ATTRIBUTE_TOKENS, ...byPrintKey({ "lowest ability score": LOWEST })]);

/** `ATTRIBUTE_TOKENS` and the words a page states a requirement any one score meets with. */
export const REQUIREMENT_TOKENS = new Map([...ATTRIBUTE_TOKENS, ...byPrintKey({ "any ability score": ANY })]);

/**
 * The words that say how often a class cleaves, by `printKey` to the per-level rule; the two words a page
 * negates the power with give a flat none.
 */
export const CLEAVE_PHRASES = byPrintKey({
  "not cleave": { kind: "flat", flat: 0 },
  "level": { kind: "perLevel", base: 1, per: 1 },
  "class level": { kind: "perLevel", base: 1, per: 1 },
  "two class levels": { kind: "perLevel", base: 0.5, per: 0.5, round: "down" },
});

/** The words an amount is written in for things that come as a set, which a list of gear counts as one of. */
const SET_WORDS = byPrintKey({ pair: 2, couple: 2, trio: 3 });

/** The two kinds of proficiency a class gains, by `printKey` to the kind. */
export const GAIN_KINDS = byPrintKey({ class: "class", general: "general" });

/**
 * The words that may stand welded to a tongue's name in a run of letters (`weldNames`), by `printKey`: the article
 * and the conjunction a list of names is written with, the nouns that name a tongue, and the words of the sentence
 * that opens the list (a people's plural noun, a verb of ability and a verb of speech). Generic English; none is
 * a tongue's name, and none is under three letters, so a name's edge moved by one letter leaves a gap this table
 * cannot split into its words.
 */
export const TONGUE_JOINERS = byPrintKey({ the: true, and: true, tongue: true, tongues: true, language: true, languages: true, dwarves: true, can: true, speak: true });

/** Whether `gap` is empty or splits whole into words of `TONGUE_JOINERS`, by position and in order. */
function joinerRun(gap) {
  const reach = new Array(gap.length + 1).fill(false);
  reach[0] = true;
  for (let i = 0; i < gap.length; i++) {
    if (!reach[i]) continue;
    for (let j = i + 3; j <= gap.length; j++) if (TONGUE_JOINERS.has(printKey(gap.slice(i, j)))) reach[j] = true;
  }
  return reach[gap.length];
}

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

/**
 * The names a weld record holds, read from `text`, or what is wrong with it. A record is `{weld: [text, from, to],
 * names: [[from, to], ...]}`: the weld is a maximal run of letters (no letter touches either end), the names are
 * offsets in that same text, in order, not overlapping and inside the weld, each one word of a capital then
 * lower-case letters, and each gap, between two names or between a name and the weld's edge, is empty or made
 * whole of words of `TONGUE_JOINERS` (`joinerRun`). Nothing is derived: a name is the slice its range holds.
 * @param {string} text the exact text the weld lies in
 * @param {*} record the weld record
 * @returns {{names: string[]|null, problem: string|null}} the names in order, or null and a sentence naming the position
 */
function weldNames(text, record) {
  const refuse = (problem) => ({ names: null, problem });
  const [, from, to] = Array.isArray(record?.weld) ? record.weld : [];
  const run = sliceOf(text, from, to);
  if (run === null || ![...run].every(isLetter)) return refuse("weld is not a run of letters");
  if ((from > 0 && isLetter(text[from - 1])) || (to < text.length && isLetter(text[to]))) return refuse("weld is not a maximal run of letters");
  if (!Array.isArray(record.names) || !record.names.length) return refuse("weld states no name");
  const gap = (a, b) => {
    const between = text.slice(a, b);
    return between === "" || joinerRun(between);
  };
  const names = [];
  let at = from;
  for (const [i, range] of record.names.entries()) {
    const [a, b] = Array.isArray(range) ? range : [];
    const name = sliceOf(text, a, b);
    if (name === null || a < at || b > to) return refuse(`weld name ${i} is no range inside the weld after the one before it`);
    if (!isUpper(name[0]) || [...name].slice(1).some((ch) => !(isLetter(ch) && !isUpper(ch)))) return refuse(`weld name ${i} is not shaped like a name`);
    if (!gap(at, a)) return refuse(`weld gap before name ${i} is neither empty nor made of joining words`);
    names.push(name);
    at = b;
  }
  return gap(at, to) ? { names, problem: null } : refuse("weld gap after the last name is neither empty nor made of joining words");
}

/**
 * The figure a slice is, where it is digits with thousands commas and its neighbours are not digits, else null.
 * @returns {number|null}
 */
function wholeFigure(text, from, to) {
  const part = sliceOf(text, from, to);
  if (part === null || !isDigit(part[0]) || !isDigit(part.at(-1))) return null;
  for (const ch of part) if (!isDigit(ch) && ch !== ",") return null;
  if ((from > 0 && isDigit(text[from - 1])) || (to < text.length && isDigit(text[to]))) return null;
  return Number(part.replaceAll(",", ""));
}

/**
 * The characters a `[from, to]` pair holds of a text, or null where the pair is
 * no range of it (not two whole counts, empty, or past the end). Shared by every
 * reader that points into a box's text by position.
 * @param {string} text what the executor reads from the box
 * @param {number[]} at `[from, to]`, half-open
 * @returns {string|null}
 */
export function spanText(text, at) {
  if (!Array.isArray(at) || at.length !== 2) return null;
  const s = String(text ?? "");
  return sliceOf(s, at[0], at[1]);
}

/**
 * What is wrong with a box-and-span row against the text its box reads, as
 * sentences that name a position and never a word; empty when it holds. The hash
 * is judged first, and a row of another printing has no other fault worth
 * saying. This is the check every position-only row shares (a terrain hint, a
 * map place's name): the box's text is the printing the row was written for,
 * and the span is a range inside it.
 * @param {string} text what the executor reads from the row's box
 * @param {{hash?: string, at?: number[]}} row the shipped `{hash, at}`
 * @returns {string[]}
 */
export function boxSpanProblems(text, row) {
  if (textHash(text) !== row?.hash) return ["the box does not hold the printing the row was written for"];
  if (spanText(text, row.at) === null) return ["at is not a [from, to] range inside the box's text"];
  return [];
}

/**
 * Everything wrong with a map place's name span: the box-and-span check, the
 * slice being a proper name as printed, and the slice's `printKey` being the
 * row's own `anchor.hash`. The key check is what pins the span to this place's
 * name: a box holds other proper names that pass the shape test, and a span moved
 * onto a neighbour is refused by the key alone.
 * @param {string} text what the executor reads from the row's box
 * @param {{hash?: string, at?: number[]}} span the shipped `nameSpan`
 * @param {string} key the row's `anchor.hash`
 * @returns {string[]}
 */
export function nameSpanProblems(text, span, key) {
  const out = boxSpanProblems(text, span);
  if (out.length) return out;
  const name = properName(String(text), span.at[0], span.at[1]);
  if (name === null) out.push("the span holds no whole proper name");
  else if (printKey(name) !== key) out.push("the span's key is not the row's anchor key");
  return out;
}

/**
 * The name a map place's span holds in the text a printing gives its box, as
 * printed, or null where the printing is another one (the text does not hash to
 * the row's) or the span does not hold the place's name (`nameSpanProblems`).
 * No other printing's name, and no guess, stands in for a null.
 * @param {string} text what the executor reads from the row's box
 * @param {{hash?: string, at?: number[]}} span the shipped `nameSpan`
 * @param {string} key the row's `anchor.hash`
 * @returns {string|null}
 */
export function readNameSpan(text, span, key) {
  return nameSpanProblems(text, span, key).length ? null : spanText(text, span.at);
}

/**
 * Reads spans out of a class's texts, each by its position alone.
 * @param {{body?: string, race?: string, keyAttribute?: string, requirements?: string}} texts from `classTexts`
 * @returns {{figure: (span: Array) => number|null, token: (span: Array, table: Map) => *, name: (span: Array) => string|null,
 *   weld: (record: object) => {names: string[]|null, problem: string|null}}}
 *   `figure` the whole figure a span holds, `token` the table value of the word it holds, `name` the proper name it
 *   holds as printed, each null where the span names no text of `SPAN_TEXTS` or does not hold what is asked; `weld`
 *   the names of a weld record (`weldNames`), null with the problem where it does not hold
 */
export function spanReader(texts) {
  const at = (span, read) => (Array.isArray(span) && SPAN_TEXTS.includes(span[0]) ? read(String(texts?.[span[0]] ?? ""), span[1], span[2]) : null);
  return {
    figure: (span) => at(span, wholeFigure),
    name: (span) => at(span, properName),
    weld: (record) => {
      const span = record?.weld;
      return Array.isArray(span) && SPAN_TEXTS.includes(span[0]) ? weldNames(String(texts?.[span[0]] ?? ""), record) : { names: null, problem: "weld names no text" };
    },
    token: (span, table) => at(span, (text, from, to) => {
      const part = sliceOf(text, from, to);
      return part === null ? null : (table.get(printKey(part)) ?? null);
    }),
  };
}

/**
 * What is wrong with a class row's `reads` against the texts the executor read,
 * as messages naming the group and position, never a word: an unknown text, a
 * span that does not hold a whole figure or a table word, a weld record that does not hold (`weldNames`). Empty for a
 * sound row.
 * @param {object} reads `{attributes, requirements, cleave, raceCost, bonus (a whole figure or a number word), gains, tongues, common}` as the register authors it; `cleave` is also refused where a letter follows it (a phrase cut out of a longer one); an
 *   entry of `tongues` is a span over a proper name, or a weld record over a run of letters that joins names to a word beside them;
 *   `common` is the one span a class-meta row states, over the name of the common tongue (`classMeta.commonTongue` reads it)
 * @param {object} texts from `classTexts`
 * @returns {string[]}
 */
export function readsProblems(reads, texts) {
  const read = spanReader(texts);
  const out = [];
  const figure = (where, span) => read.figure(span) === null && out.push(`${where} holds no whole figure`);
  const word = (where, span, table) => read.token(span, table) === null && out.push(`${where} holds no word of its table`);
  (reads.attributes ?? []).forEach((s, i) => word(`attributes ${i}`, s, KEY_ATTRIBUTE_TOKENS));
  (reads.requirements ?? []).forEach((r, i) => {
    word(`requirements ${i} attr`, r?.attr, REQUIREMENT_TOKENS);
    figure(`requirements ${i} min`, r?.min);
  });
  if (reads.cleave) {
    word("cleave", reads.cleave, CLEAVE_PHRASES);
    // A phrase is whole: a span cut out of a longer word or phrase (a per-level span out of the half-rate one) reads the wrong rule.
    const [key, , to] = Array.isArray(reads.cleave) ? reads.cleave : [];
    const text = String(texts?.[key] ?? "");
    if (SPAN_TEXTS.includes(key) && Number.isInteger(to) && to < text.length && isLetter(text[to])) out.push("cleave is followed by a letter");
  }
  if (reads.raceCost) figure("raceCost", reads.raceCost);
  for (const key of ["bonus", "templateInt"]) if (reads[key] && countOf(read, reads[key]) === null) out.push(`${key} holds no count`);
  if (reads.common) read.name(reads.common) === null && out.push("common holds no proper name");
  (reads.tongues ?? []).forEach((s, i) => {
    if (Array.isArray(s)) return void (read.name(s) === null && out.push(`tongues ${i} holds no proper name`));
    const { problem } = read.weld(s);
    if (problem !== null) out.push(`tongues ${i} ${problem}`);
  });
  (reads.gains?.start ?? []).forEach((s, i) => word(`gains.start ${i}`, s, GAIN_KINDS));
  (reads.gains?.later ?? []).forEach((g, i) => {
    word(`gains.later ${i} kind`, g?.kind, GAIN_KINDS);
    (g?.at ?? []).forEach((s, j) => figure(`gains.later ${i} at ${j}`, s));
  });
  return out;
}

/**
 * The facts a class's `reads` state, looked up in its texts: key attributes,
 * requirements, the cleave rule, the proficiency gains (one `{atLevel, kind}` per
 * award, `kind` `class` or `general`, by level and class before general), the
 * tongues it speaks and the count of open language picks (`bonus`). A fact one of
 * whose spans does not read is blank, never a partial list.
 * @param {object} reads the cookbook entry's `reads`
 * @param {{body?: string, race?: string, keyAttribute?: string, requirements?: string}} texts from `classTexts`
 * @returns {{keyAttributes: string[], requirements: Array<{attr: string, min: number}>, cleaves: object,
 *   gains: Array<{atLevel: number, kind: "class"|"general"}>|null, tongues: string[], bonus: number, templateInt: number, blank: string[]}} `bonus`, and `templateInt`, the Intellect bonus the templates assume, are 0 where the entry states none; `blank` names the facts a span of which did not read
 */
export function classFacts(reads, texts) {
  const reader = spanReader(texts);
  const blank = new Set();
  const whole = (fact, items) => {
    if (!items.includes(null)) return items;
    blank.add(fact);
    return [];
  };
  const keyAttributes = whole("keyAttributes", (reads?.attributes ?? []).map((span) => reader.token(span, KEY_ATTRIBUTE_TOKENS)));
  const requirements = whole("requirements", (reads?.requirements ?? []).map((row) => {
    const attr = reader.token(row?.attr, REQUIREMENT_TOKENS);
    const min = reader.figure(row?.min);
    return attr && min !== null ? { attr, min } : null;
  }));
  const cleave = reads?.cleave ? reader.token(reads.cleave, CLEAVE_PHRASES) : {};
  if (cleave === null) blank.add("cleaves");
  const cleaves = { ...cleave };
  const { bonus: picks, templateInt: assumed } = /** @type {{bonus?: unknown, templateInt?: unknown}} */ (reads ?? {});
  const bonus = picks ? /** @type {number|null} */ (countOf(reader, picks)) : 0;
  const templateInt = assumed ? /** @type {number|null} */ (countOf(reader, assumed)) : 0;
  if (bonus === null) blank.add("bonus");
  if (templateInt === null) blank.add("templateInt");
  const awarded = [];
  const gain = (level, kind) => {
    if ((kind !== "class" && kind !== "general") || !Number.isInteger(level) || level < 1) return void blank.add("gains");
    if (awarded.every((g) => !(g.atLevel === level && g.kind === kind))) awarded.push({ atLevel: level, kind });
  };
  for (const span of reads?.gains?.start ?? []) gain(1, reader.token(span, GAIN_KINDS));
  for (const row of reads?.gains?.later ?? []) {
    const kind = reader.token(row?.kind, GAIN_KINDS);
    for (const span of row?.at ?? []) gain(reader.figure(span), kind);
  }
  // A span reads one name, a weld record its names in order; one that does not read blanks the whole list.
  const named = (reads?.tongues ?? []).flatMap((item) => (Array.isArray(item) ? [reader.name(item)] : (reader.weld(item).names ?? [null])));
  const tongues = [...new Set(whole("tongues", named))];
  const byLevel = (a, b) => a.atLevel - b.atLevel || (a.kind === b.kind ? 0 : a.kind === "class" ? -1 : 1);
  const gains = !blank.has("gains") && awarded.length ? awarded.sort(byLevel) : null;
  return { keyAttributes, requirements, cleaves, gains, tongues, bonus: bonus ?? 0, templateInt: templateInt ?? 0, blank: [...blank] };
}

/** The count a span holds, as a whole figure or a word of `COUNT_WORDS`, else null. */
function countOf(reader, span) {
  return reader.figure(span) ?? reader.token(span, COUNT_WORDS);
}

/**
 * What is wrong with the spans an entry's awards state, as messages naming the award and never a word: `at`, the
 * level the award is granted at, holds a whole figure of one or more, and `copies`, how many of its ability the award
 * stands for, holds a whole figure or a word of `COUNT_WORDS`, of one or more. An award that starts with the class
 * states no `at`. The proof says the span holds a count, never that it is the right one: which award a span belongs to is
 * the register's statement, checked by the import's own result.
 * @param {object[]} awards the entry's `awards`
 * @param {object} texts from `classTexts`
 * @returns {string[]}
 */
export function awardsProblems(awards, texts) {
  const reader = spanReader(texts);
  const out = [];
  (awards ?? []).forEach((a, i) => {
    if (a?.at !== undefined) {
      const level = reader.figure(a.at);
      if (level === null || level < 1) out.push(`award ${i} at holds no whole figure of one or more`);
      if (a.starting) out.push(`award ${i} starts with the class and states an at`);
    }
    if (a?.copies !== undefined) {
      const count = Array.isArray(a.copies) ? countOf(reader, a.copies) : null;
      if (count === null || count < 1) out.push(`award ${i} copies holds no count of one or more`);
    }
  });
  return out;
}

/**
 * The level and the copies each award's spans state, in the order of `awards`: `atLevel` and `copies` are null
 * where the award states none or its span does not read, and `blank` names the awards whose span did not.
 * @param {object[]} awards the entry's `awards`
 * @param {object} texts from `classTexts`
 * @returns {{facts: Array<{atLevel: number|null, copies: number|null}>, blank: number[]}}
 */
export function awardFacts(awards, texts) {
  const reader = spanReader(texts);
  const blank = [];
  const facts = (awards ?? []).map((a, i) => {
    const level = a?.at === undefined ? null : reader.figure(a.at);
    const count = a?.copies === undefined ? null : (Array.isArray(a.copies) ? countOf(reader, a.copies) : null);
    if ((a?.at !== undefined && (level === null || level < 1)) || (a?.copies !== undefined && (count === null || count < 1))) blank.push(i);
    return { atLevel: level !== null && level >= 1 ? level : null, copies: count !== null && count >= 1 ? count : null };
  });
  return { facts, blank };
}

/**
 * A template's Proficiencies cell as its spans see it: every run of
 * whitespace one space, none at either end. The compiler and the import fold the
 * executed cell through this one function, so a span means the same characters in both.
 * @param {*} cell the executed `templates.rows[i].cells.proficiencies`
 * @returns {string}
 */
export function profCellText(cell) {
  const words = [];
  let word = "";
  for (const ch of String(cell ?? "")) {
    if (ch.trim() === "") {
      if (word) words.push(word);
      word = "";
    } else word += ch;
  }
  if (word) words.push(word);
  return words.join(" ");
}

const isWordChar = (ch) => isLetter(ch) || isDigit(ch);

/** A span `[from, to]` of `text` that holds whole words (a word character at each end, none beside it), else null. */
function wholeWords(text, span) {
  if (!Array.isArray(span)) return null;
  const part = sliceOf(text, span[0], span[1]);
  if (part === null || !isWordChar(part[0]) || !isWordChar(part.at(-1))) return null;
  if ((span[0] > 0 && isWordChar(text[span[0] - 1])) || (span[1] < text.length && isWordChar(text[span[1]]))) return null;
  return part;
}

/**
 * The slice a name span holds: whole words with no bracket in them, else null.
 * @type {(text: unknown, span: unknown) => string|null}
 */
const nameOfSpan = (text, span) => {
  const part = wholeWords(text, span);
  return part !== null && !part.includes("(") && !part.includes(")") ? part : null;
};

/** The slice a span holds where it is whole words, or whole words and the point that closes an abbreviation, else null. */
function wholeWordsOrAbbreviation(text, span) {
  const whole = wholeWords(text, span);
  if (whole !== null || !Array.isArray(span)) return whole;
  const part = /** @type {string|null} */ (sliceOf(text, span[0], span[1]));
  if (part !== null && part.startsWith("+") && wholeWords(text, [Number(span[0]) + 1, span[1]]) !== null) return part;
  return part !== null && part.endsWith(".") && wholeWords(text, [span[0], span[1] - 1]) !== null ? part : null;
}

/**
 * The slice a selection span holds: whole words (the last may be an abbreviation, its point inside the span)
 * standing directly inside one pair of brackets, else null. With `bare` the opening bracket is the one a text layer dropped: a space stands before the words and the closing bracket after.
 */
const selectionOfSpan = (text, span, bare = false) => {
  const part = wholeWordsOrAbbreviation(text, span);
  if (part === null || part.includes("(") || part.includes(")")) return null;
  return text[span[0] - 1] === (bare ? " " : "(") && text[span[1]] === ")" ? part : null;
};

/**
 * Whether a throw is printed with no brackets: a space before its span, and after it a plus that ends the word.
 * @type {(text: string, span: number[]) => boolean}
 */
const isBareThrow = (text, [from = 0, to = 0]) => text[from - 1] === " " && text[to] === "+" && !/[\p{L}\p{N})]/u.test(text[to + 1] ?? "");

/**
 * The figure a throw span holds: one figure, signed or not, directly inside the brackets of a throw ("(" before it, "+)" after it) or printed bare, else null.
 * @type {(text: unknown, span: unknown) => number|null}
 */
const throwOfSpan = (text, span) => {
  if (typeof text !== "string" || !Array.isArray(span)) return null;
  const [from = 0, to = 0] = span.map(Number);
  const isBelow = /[-−]/u.test(text[from] ?? "");
  const figure = /** @type {number|null} */ (wholeFigure(text, from + (isBelow ? 1 : 0), to));
  const isBracketed = text[from - 1] === "(" && text[to] === "+" && text[to + 1] === ")";
  if (figure === null || !(isBracketed || isBareThrow(text, [from, to]))) return null;
  return isBelow ? -figure : figure;
};

/** The digit a rank span holds (one figure), else null. */
const rankOfSpan = (text, span) => {
  const part = wholeWords(text, span);
  return part !== null && part.length === 1 && isDigit(part[0]) ? Number(part) : null;
};

/**
 * What is wrong with one Proficiencies cell's entries against the cell's text, as
 * messages naming the entry and the position, never a word. An entry is
 * `{name: [from, to], selection?: [from, to], bare?: true, aside?: [from, to], throw?: [from, to], rank?: [from, to], ref?, unresolved?}`: the name
 * is whole words, the selection sits directly inside its brackets (`bare`: the
 * opening bracket is the one a text layer dropped, and a space stands where it was),
 * the aside is a whole bracket that explains the name and selects nothing (the name is read without it),
 * the throw is one figure inside a throw's brackets or printed bare, the rank is one
 * figure; the spans lie in text order and do not overlap, and every letter or digit
 * of the cell is inside one, so nothing of the cell is dropped unread. A name
 * answers by its own print through `resolve` (a library surface) and carries no
 * `ref`; a name that is not a library surface carries a `ref` that `exists`, or `unresolved: true` where the library
 * holds no entry the name answers to (it stays on the class's unresolved list). Where
 * `resolve` or `exists` is omitted that half is not proven.
 * @param {object[]} entries
 * @param {string} text the folded cell (`profCellText`)
 * @param {{resolve?: (name: string) => *, exists?: (ref: string) => boolean}} [prove]
 * @returns {string[]}
 */
export function profCellProblems(entries, text, { resolve = null, exists = null } = {}) {
  const out = [];
  const covered = new Array(text.length).fill(false);
  const take = (where, span) => {
    for (let i = span[0]; i < span[1]; i++) {
      if (covered[i]) {
        out.push(`${where} overlaps another span at ${i}`);
        return;
      }
      covered[i] = true;
    }
  };
  let end = 0;
  if (!Array.isArray(entries) || entries.length === 0) return ["no entries"];
  entries.forEach((e, i) => {
    const where = `entry ${i}`;
    const name = nameOfSpan(text, e?.name);
    if (name === null) return out.push(`${where} name is not whole words`);
    const spans = [["name", e.name]];
    if (e.selection !== undefined) {
      if (selectionOfSpan(text, e.selection, e.bare === true) === null) out.push(`${where} selection is not whole words directly inside brackets`);
      else spans.push(["selection", e.selection]);
    }
    if (e.aside !== undefined) {
      const [from, to] = Array.isArray(e.aside) ? /** @type {number[]} */ (e.aside) : [];
      if (sliceOf(text, from, to) === null || text[from - 1] !== "(" || text[to] !== ")") out.push(`${where} aside is not the whole of a bracket`);
      else spans.push(["aside", e.aside]);
    }
    if (e.throw !== undefined) {
      if (throwOfSpan(text, e.throw) === null) out.push(`${where} throw is not one figure of a throw`);
      else spans.push(["throw", e.throw]);
    }
    if (e.rank !== undefined) {
      if (rankOfSpan(text, e.rank) === null) out.push(`${where} rank is not one figure`);
      else spans.push(["rank", e.rank]);
    }
    if (e.name[0] < end) out.push(`${where} starts before the entry above it ends`);
    for (const [kind, span] of spans) {
      if (span !== e.name && span[0] < e.name[1]) out.push(`${where} ${kind} stands before its name ends`);
      take(`${where} ${kind}`, span);
      end = Math.max(end, span[1]);
    }
    const hit = resolve ? resolve(name) : undefined;
    if (e.unresolved !== undefined && e.unresolved !== true) out.push(`${where} unresolved is true or absent`);
    if (e.unresolved === true) {
      if (e.ref !== undefined) out.push(`${where} states no library entry and carries a ref`);
      if (hit) out.push(`${where} states no library entry where its name is a library surface`);
    } else if (e.ref === undefined) {
      if (resolve && !hit) out.push(`${where} name is no library surface: carry a ref`);
    } else {
      if (hit) out.push(`${where} carries a ref where its name is a library surface`);
      if (exists && !exists(e.ref)) out.push(`${where} ref is no library entry`);
    }
  });
  for (let i = 0; i < text.length; i++) if (isWordChar(text[i]) && !covered[i]) return [...out, `a word at ${i} lies in no span`];
  return out;
}

/**
 * The abilities one Proficiencies cell's entries state, in the shape the class
 * binder's template rows take: `{ref, name, rank, selection}`, and `throw` where
 * an entry states one. A name is read by
 * its print through `resolve` unless the entry carries a `ref`, whose library name
 * is `nameOf`'s; an entry whose name no longer resolves is left out and counted.
 * @param {object[]} entries as `profCellProblems` takes them, already proven for this text
 * @param {string} text the folded cell
 * @param {{resolve: (name: string) => ({ref: string, name: string}|null|undefined), nameOf: (ref: string) => string|undefined}} lookup
 * @returns {{abilities: Array<{ref: string, name: string, rank: number, selection: string}>, skipped: number}}
 */
export function readProfCell(entries, text, { resolve, nameOf }) {
  const abilities = [];
  let skipped = 0;
  for (const e of entries ?? []) {
    const printed = nameOfSpan(text, e?.name);
    const hit = printed === null ? null : e.ref !== undefined ? { ref: e.ref, name: nameOf(e.ref) ?? "" } : resolve(printed);
    if (!hit) {
      skipped++;
      continue;
    }
    abilities.push({
      ref: hit.ref,
      name: hit.name,
      rank: (e.rank ? rankOfSpan(text, e.rank) : null) ?? 1,
      selection: e.selection ? (selectionOfSpan(text, e.selection, e.bare === true) ?? "") : "",
      ...(e.throw ? { throw: throwOfSpan(text, e.throw) } : {}),
    });
  }
  return { abilities, skipped };
}

/**
 * What is wrong with the entries one abilities-column cell states, against the cell's folded text: the
 * proof of `profCellProblems` with no name resolved (an award answers by its own print at import, so the row
 * names no library entry). A cell that holds no letter or digit (a dash, a blank) states an empty list, and
 * a cell that holds one states entries for all of its words.
 * @param {object[]} entries `{name, selection?, bare?}` per printed ability, in text order
 * @param {string} text the folded cell (`profCellText`)
 * @returns {string[]}
 */
export function abilitiesCellProblems(entries, text) {
  if (Array.isArray(entries) && entries.length === 0) {
    for (const ch of text) if (isWordChar(ch)) return ["a cell that holds a word states no entries"];
    return [];
  }
  return profCellProblems(entries, text);
}

/**
 * The one answer a class's proficiency list and a template's Proficiencies cell give to a printed name: the library
 * surface it spells (`byKey`), else the withheld name whose letters it carries (`byPrintKey`).
 * @param {{byKey: Map<string, object>, byPrintKey: Map<string, object>}} surfaces `abilitySurfaceIndex`
 * @returns {(name: string) => ({ref: string, name: string}|null)} the lookup (a withheld name's hit is named by the printed words) `profCellProblems` and `readProfCell` take as `resolve`
 */
export function profNameResolver(surfaces) {
  return (name) => {
    const spelled = surfaces.byKey.get(slug(name));
    if (spelled) return spelled;
    // A withheld name's own label is neutral: the entry is named by the words the page prints.
    const withheld = surfaces.byPrintKey.get(printKey(name));
    return withheld ? { ...withheld, name } : null;
  };
}

/** A printed name with its first letter capitalised: small-caps extraction lowercases a leading capital. */
function capFirst(printed) {
  const t = String(printed ?? "").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}

/**
 * The awards one abilities-column cell's entries state, at the level of the cell's row, in text order. An
 * award's printed name is the entry's name, and its selection in brackets after it where one is stated; it
 * is looked up through `resolve` (the library's surface index), and is a fixed grant of a power only where
 * exactly one power answers to it, else a name-only award the sheet lists and a grant skips (the note says so
 * where several powers carry the name).
 * @param {object[]} entries as `abilitiesCellProblems` takes them, already proven for this text
 * @param {string} text the folded cell
 * @param {number} atLevel the level of the cell's row
 * @param {(printed: string) => ({ids?: string[]}|null|undefined)} resolve the library's answer to a printed name
 * @returns {Array<{atLevel: number, kind: "fixed", ref: string, name: string, note: string}>}
 */
export function readAbilitiesCell(entries, text, atLevel, resolve) {
  const out = [];
  for (const e of entries ?? []) {
    const name = nameOfSpan(text, e?.name);
    if (name === null) continue;
    const selection = e.selection ? selectionOfSpan(text, e.selection, e.bare === true) : null;
    const printed = selection ? `${name} (${selection})` : name;
    const powers = (resolve(printed)?.ids ?? []).filter((id) => id.startsWith("def.power."));
    const ref = powers.length === 1 ? powers[0] : "";
    out.push({ atLevel, kind: "fixed", ref, name: ref ? "" : capFirst(printed), note: powers.length > 1 ? "several powers carry this name" : "" });
  }
  return out;
}

/**
 * What is wrong with the entries one template-name cell states, against the cell's folded text: exactly one entry,
 * a name and, where the page brackets an annotation after it, a selection; no throw, rank or ref. The proof is
 * `profCellProblems`' with no name resolved, so every word of the cell lies in the name or the annotation.
 * @param {object[]} entries `[{name, selection?, bare?}]`
 * @param {string} text the folded cell (`profCellText`)
 * @returns {string[]}
 */
export function templateNameProblems(entries, text) {
  if (!Array.isArray(entries) || entries.length !== 1) return ["a template name states one entry"];
  const [e] = entries;
  if (e?.throw !== undefined || e?.rank !== undefined || e?.ref !== undefined) return ["a template name states no throw, rank or ref"];
  return profCellProblems(entries, text);
}

/**
 * The name and the bracketed annotation one template-name cell states.
 * @param {object[]} entries as `templateNameProblems` takes them, already proven for this text
 * @param {string} text the folded cell
 * @returns {{name: string, annotation: string}} the annotation is empty where the entry states none
 */
export function readTemplateName(entries, text) {
  const [e] = entries;
  const annotation = e.selection ? selectionOfSpan(text, e.selection, e.bare === true) : null;
  return { name: nameOfSpan(text, e.name) ?? "", annotation: annotation ?? "" };
}

/**
 * The words that join the parts of a gear cell without stating gear, by `printKey`, to what each joins: a `skip`
 * span may hold either, and only `carries` stands before an item carried in the one above it.
 */
export const GEAR_JOINERS = byPrintKey({ and: "pair", under: "pair", with: "carries" });

/** A span of whole text with a word character at its start and a word character or a closing bracket at its end, else null. */
const gearSlice = (text, span) => {
  const part = Array.isArray(span) ? sliceOf(text, span[0], span[1]) : null;
  if (part === null || !isWordChar(part[0]) || !(isWordChar(part.at(-1)) || part.at(-1) === ")")) return null;
  if (span[0] > 0 && isWordChar(text[span[0] - 1])) return null;
  if (isWordChar(part.at(-1)) && span[1] < text.length && isWordChar(text[span[1]])) return null;
  return part;
};

/**
 * The words that count a kit's things without a figure, by `printKey`.
 * @type {Map<string, number>}
 */
const PAIR_WORDS = byPrintKey({ pair: 2 });

/**
 * The count a gear item's `qty` span states: a figure, or the word for two of a thing; else null.
 * @param {string} text
 * @param {unknown} at the span
 * @returns {number | null}
 */
export const countOfSpan = (text, at) => {
  const span = /** @type {[number, number]} */ (at);
  return PAIR_WORDS.get(printKey(wholeWords(text, span) ?? "")) ?? wholeFigure(text, span[0], span[1]);
};

/** Whether `inner` lies inside `outer` (both `[from, to]`). */
const within = (inner, outer) => Array.isArray(inner) && inner[0] >= outer[0] && inner[1] <= outer[1];

/** The figure at a coin span: a whole figure straight before its unit letters (`gp`, `sp`), else null. */
const coinOfSpan = (text, span, unit) => {
  const figure = Array.isArray(span) ? wholeFigure(text, span[0], span[1]) : null;
  return figure !== null && text.slice(span[1], span[1] + unit.length) === unit ? figure : null;
};

/** The figure a cost span holds: a whole figure straight inside a bracket and before `gp` (a space may stand between), else null. */
const costOfSpan = (text, span) => {
  const figure = Array.isArray(span) ? wholeFigure(text, span[0], span[1]) : null;
  return figure !== null && text[span[0] - 1] === "(" && /^ ?gp/.test(text.slice(span[1], span[1] + 3)) ? figure : null;
};

/**
 * Whether a `coin.rest` span holds the words a coin clause carries after its
 * unit letters: the text, trimmed, with no comma in it, that begins straight
 * after the unit letters of one of the row's coins and ends where the cell ends
 * or a comma follows, or the bracket the row's `enc` states opens.
 */
const coinRestOk = (text, row) => {
  const span = row.coin.rest;
  const part = Array.isArray(span) ? sliceOf(text, span[0], span[1]) : null;
  if (part === null || part !== part.trim() || part.includes(",")) return false;
  const after = text.slice(span[1]).trimStart();
  const opensEnc = Array.isArray(row.enc) && text.length - after.length === row.enc[0] - 1;
  if (after !== "" && after[0] !== "," && !opensEnc) return false;
  const before = text.slice(0, span[0]).trimEnd().length;
  return COIN_UNITS.some((unit) => Array.isArray(row.coin[unit]) && row.coin[unit][1] + unit.length === before);
};

/** The units a coin span can state. */
const COIN_UNITS = Object.freeze(["gp", "sp"]);

/**
 * What is wrong with one template row's Starting Equipment spans against the
 * cell's text, as messages naming the part and position, never a word. A row is
 * `{items, coin?, enc?, companions?, skip?}`; an item is `{name, ref?, qty?, cost?, comma?, carriedIn?, holds?, spells?}`:
 * the name is one printed descriptor (whole text, a word character at its start,
 * one at its end or a closing bracket), `qty` is one figure or the word "pair", and `cost` a figure
 * straight inside a bracket and before `gp` (a space may stand between), each
 * inside the name; `carriedIn: true` marks an item carried in the item straight
 * above it, the `carries` joiner standing between the two names; `comma` is the one
 * comma inside the name, before a `pair` joiner, that the printed name omits (the
 * name reads without it); `holds` is the
 * printed contents of a book that stands after its name, and `spells` are spans
 * inside it, each `{name}` or `{offer}`. `coin` maps a unit (`gp`, `sp`) to a
 * figure straight before its unit letters, and its `rest` is the words a coin
 * clause carries after its unit letters up to the next comma (stated so that
 * none is dropped unread; nothing reads them). `enc` is the text inside its own
 * brackets, a companion is `{creature, phrase, ref}` (the creature the clause
 * names and the words that say what it is to the ability `ref`), and a `skip` span
 * holds one joining word. Items lie in text order and spans do not overlap, and
 * every letter or digit of the cell is inside one (a coin's unit letters count),
 * so nothing of the cell is dropped unread. Where `exists` is given, a ref it
 * refuses is a problem.
 * @param {object} row
 * @param {string} text the folded cell (`profCellText`)
 * @param {{exists?: (ref: string) => boolean}} [prove]
 * @returns {string[]}
 */
export function gearCellProblems(row, text, { exists = null } = {}) {
  const out = [];
  const covered = new Array(text.length).fill(false);
  const take = (where, span) => {
    for (let i = span[0]; i < span[1]; i++) {
      if (covered[i]) return void out.push(`${where} overlaps another span at ${i}`);
      covered[i] = true;
    }
  };
  const refOk = (where, ref) => {
    if (typeof ref !== "string" || !ref) out.push(`${where} ref is not a library id`);
    else if (exists && !exists(ref)) out.push(`${where} ref is no library entry`);
  };
  if (!Array.isArray(row?.items)) return ["no items"];
  let end = 0;
  row.items.forEach((item, i) => {
    const where = `item ${i}`;
    if (gearSlice(text, item?.name) === null) return void out.push(`${where} name is not a descriptor`);
    if (item.name[0] < end) out.push(`${where} starts before the item above it ends`);
    end = item.name[1];
    take(`${where} name`, item.name);
    if (item.ref !== undefined) refOk(where, item.ref);
    if (item.qty !== undefined && (!within(item.qty, item.name) || countOfSpan(text, item.qty) === null)) out.push(`${where} qty is not one figure, or the word for two, inside the name`);
    if (item.cost !== undefined && (!within(item.cost, item.name) || costOfSpan(text, item.cost) === null)) out.push(`${where} cost is not a figure inside a bracket before its unit`);
    if (item.comma !== undefined) {
      const at = Array.isArray(item.comma) ? item.comma[0] : -1;
      const next = /^\s*(\S+)/.exec(text.slice(at + 1))?.[1];
      if (at < item.name[0] || at + 1 > item.name[1] || item.comma[1] !== at + 1 || text[at] !== "," || GEAR_JOINERS.get(printKey(next ?? "")) !== "pair") out.push(`${where} comma is not one comma inside the name, before a joining word`);
    }
    if (item.carriedIn !== undefined) {
      const between = i > 0 && item.carriedIn === true ? text.slice(row.items[i - 1].name[1], item.name[0]).trim() : null;
      if (between === null || GEAR_JOINERS.get(printKey(between)) !== "carries") out.push(`${where} carriedIn is not an item joined to the item above it by the carrying word`);
    }
    if (item.holds !== undefined) {
      if (gearSlice(text, item.holds) === null || item.holds[0] < item.name[1]) out.push(`${where} holds is not a descriptor after the name`);
      else take(`${where} holds`, item.holds);
    }
    (item.spells ?? []).forEach((spell, k) => {
      const span = spell?.name ?? spell?.offer;
      if (!item.holds || !within(span, item.holds) || gearSlice(text, span) === null) out.push(`${where} spell ${k} is not a descriptor inside its holds`);
    });
  });
  for (const unit of COIN_UNITS) {
    const span = row.coin?.[unit];
    if (span === undefined) continue;
    if (coinOfSpan(text, span, unit) === null) out.push(`coin ${unit} is not a figure before its unit`);
    else take(`coin ${unit}`, [span[0], span[1] + unit.length]);
  }
  if (row.coin?.rest !== undefined) {
    if (!coinRestOk(text, row)) out.push("coin rest is not the words after a coin's unit up to the next comma");
    else take("coin rest", row.coin.rest);
  }
  if (row.enc !== undefined) {
    const part = Array.isArray(row.enc) ? sliceOf(text, row.enc[0], row.enc[1]) : null;
    if (part === null || part !== part.trim() || text[row.enc[0] - 1] !== "(" || text[row.enc[1]] !== ")") out.push("enc is not the text inside its brackets");
    else take("enc", row.enc);
  }
  (row.companions ?? []).forEach((c, i) => {
    const where = `companion ${i}`;
    if (gearSlice(text, c?.creature) === null || gearSlice(text, c?.phrase) === null) return void out.push(`${where} creature or phrase is not a descriptor`);
    refOk(where, c.ref);
    take(`${where} creature`, c.creature);
    take(`${where} phrase`, c.phrase);
  });
  (row.skip ?? []).forEach((span, i) => {
    const part = wholeWords(text, span);
    if (part === null || !GEAR_JOINERS.has(printKey(part))) out.push(`skip ${i} is not a joining word`);
    else take(`skip ${i}`, span);
  });
  for (let i = 0; i < text.length; i++) if (isWordChar(text[i]) && !covered[i]) return [...out, `a word at ${i} lies in no span`];
  return out;
}

/**
 * What one template row's Starting Equipment spans state, as the cell prints it:
 * every item `{ref, name, qty, cost, carriedIn, holds, spells}` (the name without
 * its `comma`, a ref blank where the entry names none, a quantity of one where it marks none, a cost of zero
 * where it marks none, `carriedIn` the printed name of the item that carries it
 * or blank, `spells` as `{name}` or `{offer: true}` in print order), the coin as
 * `{gp, sp}`, the encumbrance text without its full stops, and the companions as
 * `{ref, creature}`.
 * @param {object} row as `gearCellProblems` takes it, already proven for this text
 * @param {string} text the folded cell
 * @returns {{items: object[], coin: {gp: number, sp: number}, enc: string, companions: Array<{ref: string, creature: string}>}}
 */
export function readGearCell(row, text) {
  const figure = (span) => (span ? wholeFigure(text, span[0], span[1]) : null);
  const nameOf = (item) => {
    const name = text.slice(item.name[0], item.name[1]);
    const at = item.comma ? item.comma[0] - item.name[0] : -1;
    return at < 0 ? name : name.slice(0, at) + name.slice(at + 1);
  };
  const items = (row?.items ?? []).map((item, i) => {
    const qty = item.qty ? countOfSpan(text, item.qty) ?? 1 : 1;
    return {
      ref: item.ref ?? "",
      name: nameOf(item),
      qty: qty || 1,
      cost: figure(item.cost) ?? 0,
      carriedIn: item.carriedIn === true && i > 0 ? nameOf(row.items[i - 1]) : "",
      holds: item.holds ? text.slice(item.holds[0], item.holds[1]) : "",
      spells: (item.spells ?? []).map((s) => (s.offer ? { offer: true } : { name: text.slice(s.name[0], s.name[1]) })),
    };
  });
  return {
    items,
    coin: { gp: figure(row?.coin?.gp) ?? 0, sp: figure(row?.coin?.sp) ?? 0 },
    enc: row?.enc ? text.slice(row.enc[0], row.enc[1]).replaceAll(".", "") : "",
    companions: (row?.companions ?? []).map((c) => ({ ref: c.ref, creature: text.slice(c.creature[0], c.creature[1]) })),
  };
}

/** The two texts of a parsed quick-stat line a weapon span can point into: its attack and its damage. */
export const ATTACK_TEXTS = Object.freeze(["atk", "dmg"]);

/**
 * The attack's name text and the damage text of an executed quick-stat line, as
 * the strings a weapon span's characters count in. A part that did not read as a
 * string is empty.
 * @param {object} sl the executed statline (`atk.text`, `dmg`)
 * @returns {{atk: string, dmg: string}}
 */
export function attackTexts(sl) {
  return { atk: typeof sl?.atk?.text === "string" ? sl.atk.text : "", dmg: typeof sl?.dmg === "string" ? sl.dmg : "" };
}

const isSign = (ch) => ch === "+" || ch === "-";

/**
 * The weapon name a span `[text, from, to]` holds, else undefined: whole words (a
 * printed bonus sign directly before a figure may open it), no letter or digit
 * touching either end, no bracket and no "and" or "or" inside. `why` receives
 * what failed, as a position-free reason.
 */
function weaponSlice(texts, span, why = () => {}) {
  if (!Array.isArray(span) || span.length !== 3 || !ATTACK_TEXTS.includes(span[0])) return void why("names no attack text");
  const text = texts?.[span[0]] ?? "";
  const part = sliceOf(text, span[1], span[2]);
  if (part === null) return void why("is not a range inside its text");
  const opens = isWordChar(part[0]) || (isSign(part[0]) && part.length > 1 && isDigit(part[1]));
  const signCut = span[1] > 0 && isSign(text[span[1] - 1]) && isDigit(part[0]);
  const touches = signCut || (span[1] > 0 && isWordChar(text[span[1] - 1])) || (span[2] < text.length && isWordChar(text[span[2]]));
  if (!opens || !isWordChar(part.at(-1)) || touches) return void why("is not whole words");
  let word = "";
  for (const ch of `${part} `) {
    if (ch === " ") {
      const w = word.toLowerCase();
      if (w === "and" || w === "or") return void why("holds a joining word");
      word = "";
    } else if (ch === "(" || ch === ")") return void why("holds a bracket");
    else word += ch;
  }
  return part;
}

/**
 * What is wrong with a line's weapon spans against its attack texts, as messages
 * naming the weapon's position, never a word: a span that is no range of its
 * text, is not whole words, holds a bracket or a joining word, overlaps or
 * stands before the span above it in the same text, or names a weapon an earlier
 * span already names. Empty for a sound list (an empty list is sound: the line
 * prints none).
 * @param {Array<[string, number, number]>} spans `["atk"|"dmg", from, to]` each
 * @param {{atk: string, dmg: string}} texts from `attackTexts`
 * @returns {string[]}
 */
export function weaponSpanProblems(spans, texts) {
  if (!Array.isArray(spans)) return ["weapons is not a list"];
  const out = [];
  const last = {};
  const seen = [];
  spans.forEach((span, i) => {
    const where = `weapon ${i}`;
    const name = weaponSlice(texts, span, (reason) => out.push(`${where} ${reason}`));
    if (name === undefined) return;
    const before = last[span[0]];
    if (before && span[1] < before[1][2]) out.push(`${where} ${span[1] < before[1][1] ? "stands before" : "overlaps"} weapon ${before[0]}`);
    last[span[0]] = [i, span];
    const key = name.toLowerCase();
    if (seen.includes(key)) out.push(`${where} repeats an earlier weapon`);
    seen.push(key);
  });
  return out;
}

/**
 * The weapon names a line's `weapons` state, in order, each as printed, read by
 * position. A list `weaponSpanProblems` faults stands for no list, so a partly
 * read list is never the page's.
 * @param {{spans: Array<[string, number, number]>}} map the cookbook entry's `weapons`
 * @param {object} sl the executed statline
 * @returns {string[]|null} null where there is no list or it does not read
 */
export function readWeapons(map, sl) {
  const texts = attackTexts(sl);
  if (!map || weaponSpanProblems(map.spans, texts).length) return null;
  return map.spans.map((span) => weaponSlice(texts, span));
}

/** The whole printed text of an executed statline, empty where it did not read as a string. */
const printedText = (sl) => (typeof sl?.text === "string" ? sl.text : "");

/**
 * The equipment piece a span `[from, to]` holds in a line, else undefined: it
 * opens on a letter or digit, or on a quotation mark ahead of one, closes on anything but a space or a list
 * separator, touches no word character outside, and holds no list separator
 * (a comma or a semicolon) outside its brackets, so one span is one piece of
 * the list. `why` receives what failed, as a position-free reason.
 */
function equipmentSlice(line, span, why = () => {}) {
  const part = Array.isArray(span) ? sliceOf(line, span[0], span[1]) : null;
  if (part === null) return void why("is not a range inside the line");
  const last = part.at(-1);
  // A thing with a name of its own opens on the quotation mark ahead of it.
  const opening = String(part).replace(/^“/u, "").charAt(0);
  if (!opening || !isWordChar(opening) || last === " " || last === "," || last === ";") return void why("does not open on a word or close on a piece's end");
  if ((span[0] > 0 && isWordChar(line[span[0] - 1])) || (span[1] < line.length && isWordChar(line[span[1]]))) return void why("is not whole words");
  let depth = 0;
  for (let i = 0; i < part.length; i++) {
    const ch = part[i];
    // A comma between a figure and three digits is the figure's thousands mark.
    const thousands = ch === "," && isDigit(part[i - 1] ?? "") && /^\d{3}(?!\d)/.test(part.slice(i + 1));
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (depth <= 0 && (ch === ";" || (ch === "," && !thousands))) return void why("holds a list separator");
    if (depth < 0) return void why("closes a bracket it did not open");
  }
  return depth === 0 ? part : void why("leaves a bracket open");
}

/** @typedef {[number, number]|[number, number, string]} EquipmentSpan `[from, to]`, and the bag it lies in */

/**
 * What is wrong with a line's equipment spans against its printed text, as
 * messages naming the piece's position, never a word: a span that is no range
 * of the line, is not whole words, holds a list separator outside a bracket,
 * leaves a bracket unbalanced, overlaps or stands before the span above it, or
 * names a bag that is none of the sheet's (`PLACE_CONTAINER`). Empty for a sound list.
 * @param {EquipmentSpan[]} spans over the line's `text`
 * @param {string} line the executed statline's whole printed `text`
 * @returns {string[]}
 */
export function equipmentSpanProblems(spans, line) {
  if (!Array.isArray(spans) || !spans.length) return ["equipment is not a list of spans"];
  const out = [];
  let end = 0;
  spans.forEach((span, i) => {
    const where = `piece ${i}`;
    const [, , bag, ...more] = Array.isArray(span) ? /** @type {unknown[]} */ (span) : [];
    if (more.length || (bag !== undefined && !(typeof bag === "string" && Object.hasOwn(PLACE_CONTAINER, bag)))) out.push(`${where} lies in no bag of the sheet`);
    if (equipmentSlice(String(line ?? ""), span, (reason) => out.push(`${where} ${reason}`)) === undefined) return;
    if (span[0] < end) out.push(`${where} ${i && span[0] < spans[i - 1][0] ? "stands before" : "overlaps"} piece ${i - 1}`);
    end = span[1];
  });
  return out;
}

/**
 * The equipment pieces a line's `equipment` state, in order, each as printed,
 * read by position. A list `equipmentSpanProblems` faults stands for no list.
 * @param {{spans: EquipmentSpan[]}} map the cookbook entry's `equipment`
 * @param {object} sl the executed statline
 * @returns {{place: string, name: string}[]|null} each with the sheet's list it goes in; null where there is no list or it does not read
 */
export function readEquipment(map, sl) {
  const line = printedText(sl);
  if (!map || equipmentSpanProblems(map.spans, line).length) return null;
  return map.spans.map((span) => ({ place: span[2] ?? "worn", name: String(equipmentSlice(line, span)) }));
}

/**
 * A line's proficiency list as a cell of its own: the text of the range `span`
 * with every entry's spans moved to that text's offsets, so the coverage proof
 * of `profCellProblems` holds the list and nothing else of the line.
 */
function profList(line, span, entries) {
  const text = Array.isArray(span) ? sliceOf(line, span[0], span[1]) : null;
  const moved = (e) => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, Array.isArray(v) ? v.map((n) => n - span[0]) : v]));
  return text === null ? null : { text, entries: entries.map(moved) };
}

/** @typedef {{name: CharSpan, selection?: CharSpan, aside?: CharSpan, throw?: CharSpan, rank?: CharSpan, bare?: boolean}} ProfSpans */

/**
 * The proficiencies a list states over a line, each in one form, "Name (selection) rank (throw+)", with the parts it
 * prints and a throw printed bare left bare; null where the list does not hold.
 * @param {{list?: unknown, profs?: ProfSpans[]|undefined}} row as a person's facts state them (`personFactsProblems`)
 * @param {string} line
 * @returns {string[]|null}
 */
export function readStatedProfs(row, line) {
  if (!row.profs?.length || listProblems(row, line, {}).length) return null;
  return row.profs.map((e) => {
    const pick = e.selection ? ` (${selectionOfSpan(line, e.selection, e.bare === true)})` : "";
    const rank = e.rank ? ` ${rankOfSpan(line, e.rank)}` : "";
    const thrown = e.throw ? `${throwOfSpan(line, e.throw)}+` : "";
    const target = thrown && !isBareThrow(line, e.throw) ? `(${thrown})` : thrown;
    return `${nameOfSpan(line, e.name)}${pick}${rank}${target && ` ${target}`}`;
  });
}

/** What is wrong with a proficiency list a row states over a line; empty for a sound one, and one with no entry is not sound. */
export const statedProfsProblems = (/** @type {{list?: unknown, profs?: ProfSpans[]|undefined}} */ row, /** @type {string} */ line) => (row.profs?.length ? listProblems(row, line, {}) : ["proficiencies: no entries"]);

/** The words a level may be set as, by `printKey`. */
const LEVEL_WORDS = byPrintKey({ fifth: 5 });

/**
 * The level a row's `level` span holds: one figure, or a word of `LEVEL_WORDS`; else null.
 * @param {unknown} line
 * @param {unknown} span
 * @returns {number|null}
 */
function levelOfSpan(line, span) {
  const [from, to] = /** @type {number[]} */ (span);
  const name = nameOfSpan(line, span);
  return wholeFigure(line, from, to) ?? (name === null ? null : LEVEL_WORDS.get(printKey(name)) ?? null);
}

/** What is wrong with a row's class and level against its line (see `personFactsProblems`). */
function classProblems(row, line) {
  const out = [];
  if (row.class === null || row.level === null) {
    if (row.class !== row.level) out.push("a class and a level are stated together or not at all");
    if (row.ref !== undefined) out.push("a class ref is stated for no class");
  } else {
    if (nameOfSpan(line, row.class) === null) out.push("class is not whole words");
    if (row.ref !== undefined && !(typeof row.ref === "string" && row.ref.length)) out.push("class ref is not an id");
    if (!Array.isArray(row.level) || levelOfSpan(line, row.level) === null) out.push("level is not one figure");
  }
  return out;
}

/** What is wrong with a row's save span. */
const saveProblems = (row, line) => (nameOfSpan(line, row.save) === null ? ["save is not whole words"] : []);

/** What is wrong with a row's proficiency list and entries; nothing for a row that states none. */
function listProblems(row, line, prove) {
  if (!row.profs?.length) return [];
  const list = profList(line, row.list, row.profs);
  return (list ? profCellProblems(list.entries, list.text, prove) : ["no range of the line"]).map((m) => `proficiencies: ${m}`);
}

/**
 * What is wrong with a row's counts of spells a day: each a count and its level, in the order the line prints the two.
 * @returns {string[]}
 */
function perDayProblems(row, line) {
  const out = [];
  let end = 0;
  const figure = (where, span) => {
    if (!Array.isArray(span) || wholeFigure(line, span[0], span[1]) === null) return void out.push(`${where} is not one figure`);
    if (span[0] < end) out.push(`${where} lies before the span above it ends`);
    end = Math.max(end, span[1]);
  };
  (row.perDay ?? []).forEach((day, i) => {
    const printed = [{ part: "count", span: day?.count }, { part: "level", span: day?.level }].sort((a, b) => (a.span?.[0] ?? 0) - (b.span?.[0] ?? 0));
    for (const { part, span } of printed) figure(`spells a day ${i} ${part}`, span);
  });
  return out;
}

/**
 * What is wrong with a row's repertoire: each level a figure and its names whole words, in line order.
 * @returns {string[]}
 */
function repertoireProblems(row, line) {
  const out = [];
  let end = 0;
  (row.repertoire ?? []).forEach((group, i) => {
    const at = group?.level;
    if (!Array.isArray(at) || wholeFigure(line, at[0], at[1]) === null) out.push(`repertoire ${i} level is not one figure`);
    else {
      if (at[0] < end) out.push(`repertoire ${i} level lies before the span above it ends`);
      end = Math.max(end, at[1]);
    }
    (group?.names ?? []).forEach((span, k) => {
      if (nameOfSpan(line, span) === null) out.push(`repertoire ${i} name ${k} is not whole words`);
      else if (span[0] < end) out.push(`repertoire ${i} name ${k} lies before the span above it ends`);
      else end = span[1];
    });
    if (!group?.names?.length) out.push(`repertoire ${i} states no name`);
  });
  return out;
}

/** @typedef {[number, number]} CharSpan */
/** @typedef {{perDay?: {count: CharSpan, level: CharSpan}[], repertoire?: {level: CharSpan, names: CharSpan[]}[]}} SpellSpans */

/**
 * What is wrong with the spells a row states over a line, `perDay` and `repertoire` as `personFactsProblems` takes them; empty for a sound row.
 * @type {(row: SpellSpans, line: string) => string[]}
 */
export const statedSpellsProblems = (row, line) => [...perDayProblems(row, line), ...repertoireProblems(row, line)];

/**
 * The spells a row states over a line that holds them: the counts a day summed by level, and the names by level.
 * @param {SpellSpans} row see `statedSpellsProblems`
 * @param {string} line
 * @returns {{perDay: Record<string, number>, repertoire: Array<{level: number, names: string[]}>}}
 */
export function readStatedSpells(row, line) {
  /** @type {(span: CharSpan) => number} */
  const figureAt = (span) => Number(wholeFigure(line, span[0], span[1]));
  /** @type {Record<string, number>} */
  const perDay = {};
  for (const { count, level } of row.perDay ?? []) perDay[figureAt(level)] = (perDay[figureAt(level)] ?? 0) + figureAt(count);
  return { perDay, repertoire: (row.repertoire ?? []).map(({ level, names }) => ({ level: figureAt(level), names: names.map((span) => String(nameOfSpan(line, span))) })) };
}

/**
 * What is wrong with a person's facts against its line, as messages naming the
 * fact, never a word. A row is `{class, level, save, list, profs, perDay, repertoire}`: `class` and `save` spans of whole
 * words, `level` a span of one figure or of a level word, `list` the range of the proficiency list and
 * `profs` its entries as `profCellProblems` takes them, so every word of the list is in
 * a span and none is dropped. A row that states no proficiencies has neither. `class` and `level`
 * are both null where the line prints no class to state. `ref` is the cookbook id of the library class the printed
 * class stands for where the library may not answer the printed words themselves. `perDay` is one `{count, level}` of two figure spans
 * for each count of spells a day the line prints, and `repertoire` one `{level, names}` for each level
 * of spells it lists, the level a figure span and every name a whole-words span; each lies after the one
 * before it. A row that states no spells has neither. Empty for a sound row.
 * @param {object} row
 * @param {object} sl the executed statline
 * @param {{resolve?: Function, exists?: Function}} [prove] as `profCellProblems` takes them
 * @returns {string[]}
 */
export function personFactsProblems(row, sl, prove = {}) {
  const line = printedText(sl);
  return [
    ...classProblems(row, line),
    ...saveProblems(row, line),
    ...listProblems(row, line, prove),
    ...perDayProblems(row, line),
    ...repertoireProblems(row, line),
  ];
}

/**
 * The facts a person's row states, read from its line by position: the class as printed with its level (null where
 * the row states none), the save as printed, the proficiencies in the shape `readProfCell` gives, the spells a day by
 * level and the repertoire's names by level. Each of the five facts reads on its own: one the proof of
 * `personFactsProblems` faults, or a proficiency list with a name the lookup does not answer, is blank whole
 * (null, "", an empty list or record) and named in `blank`.
 * @param {object} row see `personFactsProblems`
 * @param {object} sl the executed statline
 * @param {{resolve: Function, nameOf: Function}} lookup as `readProfCell` takes it
 * @returns {{class: {name: string, level: number, ref?: string}|null, save: string, proficiencies: Array<{ref: string, name: string, rank: number, selection: string}>, perDay: Record<string, number>, repertoire: Array<{level: number, names: string[]}>, blank: string[]}|null}
 *   null only without a row; `perDay` sums the counts of a level
 */
export function readPersonFacts(row, sl, lookup) {
  if (!row) return null;
  const line = printedText(sl);
  const blank = [];
  const fact = (name, problems, read, empty) => {
    if (!problems.length) {
      const value = read();
      if (value !== undefined) return value;
    }
    blank.push(name);
    return empty;
  };
  const printedClass = fact("class", classProblems(row, line), () => (row.class === null
    ? null
    : { name: nameOfSpan(line, row.class), level: levelOfSpan(line, row.level), ...(row.ref !== undefined ? { ref: row.ref } : {}) }), null);
  const save = fact("save", saveProblems(row, line), () => nameOfSpan(line, row.save), "");
  // The proof holds the list alone; a part welded to the line beyond the list's edge
  // does not read on the line, and `readProfCell` would give a default for it.
  const onLine = (e) => nameOfSpan(line, e.name) !== null
    && (e.selection === undefined || selectionOfSpan(line, e.selection, e.bare === true) !== null)
    && (e.throw === undefined || throwOfSpan(line, e.throw) !== null)
    && (e.rank === undefined || rankOfSpan(line, e.rank) !== null);
  const proficiencies = fact("proficiencies", listProblems(row, line, {}), () => {
    if (!(row.profs ?? []).every(onLine)) return undefined;
    const { abilities, skipped } = readProfCell(row.profs, line, lookup);
    return skipped ? undefined : abilities;
  }, []);
  /** @type {(part: "perDay"|"repertoire") => ReturnType<typeof readStatedSpells>} */
  const stated = (part) => readStatedSpells({ [part]: /** @type {SpellSpans} */ (row)[part] }, String(line));
  const perDay = fact("spells a day", perDayProblems(row, line), () => stated("perDay").perDay, {});
  const repertoire = fact("repertoire", repertoireProblems(row, line), () => stated("repertoire").repertoire, []);
  return { class: printedClass, save, proficiencies, perDay, repertoire, blank };
}

/** The staged stat-block cell each slot of a creature's `statCells` reads, as a key of `fields.stats`. */
export const STAT_CELLS = Object.freeze({
  treasureType: "treasureType",
  vision: "vision",
  supplyCost: "_raw.supplyCost",
  trainingPeriod: "_raw.trainingPeriod",
  trainingModifier: "_raw.trainingModifier",
  battleRating: "_raw.battleRating",
  reproduction: "_raw.reproduction",
  untrainedValue: "_raw.untrainedValue",
  trainedValue: "_raw.trainedValue",
  alignment: "alignment",
  hitPoints: "hitDice",
});

/** Every slot of `statCells`: the stat cells and the spellcasting sentence of the description. */
export const STAT_SLOTS = Object.freeze([...Object.keys(STAT_CELLS), "spellcasting"]);

/** The alignments a sheet offers, by `printKey` to the sheet's value. */
export const ALIGNMENT_WORDS = byPrintKey({ lawful: "Lawful", neutral: "Neutral", chaotic: "Chaotic" });

/** The words that say a cell holds nothing to read, by `printKey` to the marker. */
export const STAT_MARKERS = byPrintKey({ none: "none", untrainable: "untrainable" });

/** The marker word each slot's cell may be stated as (`{marker}`). */
const MARKER_OF = Object.freeze({
  treasureType: "none",
  supplyCost: "none",
  trainingPeriod: "untrainable",
  trainingModifier: "untrainable",
  reproduction: "none",
  trainedValue: "none",
});

/** The kinds of vision a vision cell names, by `printKey` to the vision key (`VISION_TYPES`), in the order a read lists them. */
export const VISION_WORDS = byPrintKey({ standard: "standard", night: "night", lightless: "lightless", acute: "acute", blind: "blind" });

/** What a battle rating's figure is the rating of, by `printKey` to the rating's key. */
export const BATTLE_WORDS = byPrintKey({ "individual": "individual", "ind": "individual", "monster": "individual", "swarm": "individual", "unit": "unit", "the hunt": "unit" });

/** The words a training modifier's cell rates a creature's mind by, by `printKey` to the intelligence key (`INTELLIGENCE`). */
export const MIND_WORDS = byPrintKey({ "sapient": "sapient", "sapience": "sapient", "semi-sapient": "semiSapient" });

/**
 * The words that name a reproduction cell's young, by `printKey` to the young type key (`YOUNG_TYPES`):
 * the words the importer's reading of the cell has always matched, and the inflected forms a printed cell
 * has been read through them as.
 */
export const YOUNG_WORDS = byPrintKey({
  egg: "egg", eggs: "egg", hatchling: "egg", clutch: "egg", litter: "litter", spawn: "spawn",
  foal: "live", calf: "live", pup: "live", pups: "live", puppies: "live", kit: "live", kits: "live", kittens: "live",
  cub: "live", cubs: "live", whelp: "live", whelps: "live", infant: "infant", baby: "infant", child: "infant", joey: "live",
  kid: "live", lamb: "live", piglet: "live", piglets: "live", fawn: "live", fawns: "live", live: "live", juvenile: "juvenile",
  snakelets: "live", scorplings: "live",
});

/** The time units of a reproduction interval, by `printKey` to the unit key (`INTERVAL_UNITS`), the plurals read as they have been. */
export const INTERVAL_WORDS = byPrintKey({ year: "year", years: "year", month: "month", months: "month", week: "week", day: "day", lifetime: "lifetime", century: "century" });

/** The words an interval's figure and unit follow, by `printKey`. */
const INTERVAL_LEAD = byPrintKey({ every: "every", per: "per" });

/** The age markers an untrained value is printed against, by `printKey` to the age category (`AGE_CATEGORIES`). */
export const AGE_MARKERS = byPrintKey({ A: "adult", J: "juvenile", C: "juvenile", B: "baby", P: "baby", e: "baby", egg: "baby" });

/** The age categories an untrained value is held for, in the order a cell prints them. */
const VALUE_AGES = Object.freeze(["adult", "juvenile", "baby"]);

/** The labels a trained value is printed against, by `printKey` to the role key (`TRAINED_ROLES`). */
export const ROLE_WORDS = byPrintKey({
  "war mount": "warMount", "work beast": "workbeast", "workbeast": "workbeast", "guard": "guard", "mount": "mount", "hunter": "hunter", "hunting": "hunter", "herald": "herald",
});

const isPoint = (ch) => ch === "." || ch === ",";

/**
 * The figure a slice is, else null: digits with thousands commas and at most one
 * decimal point, no separator at an end, and no digit, or separator that joins
 * more digits, beside it, so a span cannot hold half a figure. A figure with no
 * whole digit opens on its point, with no digit, point or word character before it.
 */
function decimalFigure(text, from, to) {
  const part = sliceOf(text, from, to);
  const bare = part !== null && part[0] === ".";
  if (part === null || !(bare || isDigit(part[0])) || !isDigit(part.at(-1))) return null;
  let points = 0;
  for (let i = 0; i < part.length; i++) {
    const ch = part[i];
    if (isDigit(ch)) continue;
    if (!isPoint(ch) || !(isDigit(part[i - 1]) || (bare && i === 0 && ch === ".")) || !isDigit(part[i + 1])) return null;
    if (ch === "." ? ++points > 1 : points > 0) return null;
  }
  const before = text[from - 1] ?? "";
  const after = text[to] ?? "";
  if (bare && (isDigit(before) || isPoint(before) || isWordChar(before))) return null;
  if (isDigit(before) || (isPoint(before) && isDigit(text[from - 2] ?? ""))) return null;
  if (isDigit(after) || (isPoint(after) && isDigit(text[to + 1] ?? ""))) return null;
  return Number(part.replaceAll(",", ""));
}

/** The figure a slice is as `decimalFigure` reads it, with a printed sign (`+` or `-`) directly before it allowed to open it. */
function signedFigure(text, from, to) {
  if (!isSign(text[from] ?? "")) return decimalFigure(text, from, to);
  if (from > 0 && isWordChar(text[from - 1])) return null;
  const body = decimalFigure(text, from + 1, to);
  return body === null ? null : text[from] === "-" ? -body : body;
}

/** The whole count a slice is (a figure with no decimal point), else null. */
function wholeCount(text, from, to) {
  const n = decimalFigure(text, from, to);
  return Number.isInteger(n) ? n : null;
}

/** The dice expression a slice is (digits, a `d`, digits, and optionally a signed modifier), as printed, else null. */
export function diceExpression(text, from, to) {
  const part = sliceOf(text, from, to);
  if (part === null) return null;
  const sides = digitsEnd(part, 0);
  if (sides === 0 || part[sides] !== "d") return null;
  let end = digitsEnd(part, sides + 1);
  if (end === sides + 1) return null;
  if (end < part.length) {
    if (!isSign(part[end])) return null;
    const mod = digitsEnd(part, end + 1);
    if (mod === end + 1 || mod !== part.length) return null;
    end = mod;
  }
  if (from > 0 && isWordChar(text[from - 1])) return null;
  const after = text[to] ?? "";
  if (isWordChar(after) || (isSign(after) && isDigit(text[to + 1] ?? ""))) return null;
  return part;
}

/**
 * The roll a printed count is, as Foundry reads it: dice alone, or dice and whole figures added, taken away or
 * multiplied (`3d4x7` is `3d4*7`), else null.
 * @type {(text: string, from: number, to: number) => string|null}
 */
export function countRoll(text, from, to) {
  const part = /** @type {string|null} */ (sliceOf(text, from, to));
  if (part === null || isWordChar(text[from - 1] ?? "") || isWordChar(text[to] ?? "")) return null;
  const roll = part.toLowerCase().replaceAll(/[x×]/gu, "*").replaceAll("−", "-").replaceAll(/[ ,]/gu, "");
  const terms = roll.split(/[*+-]/u);
  const dice = terms.filter((term) => diceExpression(term, 0, term.length) !== null);
  return dice.length > 0 && terms.every((term) => dice.includes(term) || wholeCount(term, 0, term.length) !== null) ? roll : null;
}

/** A count as a creature's reproduction cell states it: a dice expression as printed, else a whole figure as text. */
function countText(text, from, to) {
  const dice = diceExpression(text, from, to);
  if (dice !== null) return dice;
  const n = wholeCount(text, from, to);
  return n === null ? null : String(n);
}

/** The slice a span holds when every character in it is a letter and none touches it, else null. */
function lettersOf(text, span) {
  const part = nameOfSpan(text, span);
  return part !== null && Array.from(part).every(isLetter) ? part : null;
}

/**
 * The bracket label a span holds, as printed: characters with no bracket in them
 * and no space at either end, directly inside one pair of brackets, else null.
 */
function labelOfSpan(text, span) {
  const part = sliceOf(text, span[0], span[1]);
  if (part === null || part[0].trim() === "" || part.at(-1).trim() === "") return null;
  for (const ch of part) if (ch === "(" || ch === ")") return null;
  return text[span[0] - 1] === "(" && text[span[1]] === ")" ? part : null;
}

/** The word that stands before index `at` of `text`, with at least one space between, else null. */
function leadWord(text, at) {
  let end = at;
  while (end > 0 && text[end - 1].trim() === "") end--;
  if (end === at) return null;
  let start = end;
  while (start > 0 && isWordChar(text[start - 1])) start--;
  return start === end ? null : text.slice(start, end);
}

/** What each kind of stat span is, for a message. */
const SPAN_IS = Object.freeze({
  word: "no word of its table",
  figure: "no whole figure",
  count: "no whole count",
  signed: "no whole signed figure",
  reproduction: "no count",
  letters: "no whole word of letters",
  label: "no label directly inside brackets",
  words: "no words with whole ends",
  type: "no treasure type",
});

/**
 * The one letter from A to R a treasure type is, in capitals, with no letter or figure beside it; else null.
 * @returns {string|null}
 */
function treasureLetter(text, span) {
  const part = nameOfSpan(text, span);
  const letter = part?.length === 1 ? part.toUpperCase() : "";
  return letter >= "A" && letter <= "R" ? letter : null;
}

/** @type {(a: unknown, b: unknown) => boolean} Whether two characters side by side are of one word. */
const oneWord = (a, b) => isWordChar(a ?? "") && isWordChar(b ?? "");

/**
 * The words a slice is as printed, with no space at either end and no word cut at one, else null.
 * @returns {string|null}
 */
function wordsOfSpan(text, [from, to]) {
  /** @type {string|null} */
  const part = sliceOf(text, from, to);
  const words = part?.trim();
  if (!words || words !== part) return null;
  return oneWord(text[from - 1], words[0]) || oneWord(words.at(-1), text[to]) ? null : words;
}

/**
 * What a span holds as its kind reads it, null where it holds none: `word` the
 * table value of whole words, `figure` a decimal figure, `count` a whole figure,
 * `signed` a figure that may carry its sign, `reproduction` a dice expression or
 * whole figure as text, `letters` one word of letters as printed, `label` the
 * words inside a bracket as printed, `words` a run of whole words as printed,
 * `type` a treasure type's letter.
 * @returns {string|number|null}
 */
function readStatSpan(text, span, kind, table) {
  if (!Array.isArray(span) || span.length !== 2) return null;
  const [from, to] = span;
  switch (kind) {
    case "word": {
      const part = nameOfSpan(text, span);
      return part === null ? null : (table.get(printKey(part)) ?? null);
    }
    case "figure": return decimalFigure(text, from, to);
    case "count": return wholeCount(text, from, to);
    case "signed": return signedFigure(text, from, to);
    case "reproduction": return countText(text, from, to);
    case "letters": return lettersOf(text, span);
    case "label": return labelOfSpan(text, span);
    case "words": return wordsOfSpan(text, span);
    case "type": return treasureLetter(text, span);
    default: return null;
  }
}

/**
 * What the types of a treasure cell read as: the first one's letter as the
 * creature's treasure type, and its hoards, what they are counted for and the
 * words beside it as the extras' `treasure`, with the types after it in `others`.
 * No record is made for one plain letter.
 * @param {Array<{type: string, hoards: number|null, per: string, note: string}>} rows
 */
function treasureOf([{ type, ...first }, ...others]) {
  const plain = first.hoards === null && !first.per && !first.note && !others.length;
  return { treasure: type, ...(plain ? {} : { treasureHoards: { ...first, others } }) };
}

const isRecord = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * What is wrong with one slot's spans against its cell's text, and what they read
 * as: `{problems, out}`, `out` the slot's part of the read (null where there is a
 * problem). A message names the slot and the position, never a word.
 * @param {string} slot
 * @param {{[part: string]: [number, number]|undefined}} v
 * @param {string} text
 * @param {{classNamed?: (name: string) => ({name: string}|null|undefined)}|null} lookup
 * @returns {{problems: string[], out: {treasure?: string, secondary?: object, treasureHoards?: object, system?: object}|null}}
 */
function inspectSlot(slot, v, text, lookup) {
  const problems = [];
  const fault = (message) => void problems.push(`${slot} ${message}`);
  /** @type {{span: [number, number], group: string|undefined}[]} */
  const spans = [];
  /** @type {(where: string, span: [number, number], kind: string, table?: Map<string, string>, group?: string) => string|number|null} */
  const read = (where, span, kind, table, group) => {
    const value = readStatSpan(text, span, kind, table);
    if (value === null) fault(`${where} holds ${SPAN_IS[kind]}`);
    else spans.push({ span, group });
    return value;
  };
  const only = (keys) => {
    for (const k of Object.keys(v)) if (!keys.includes(k)) fault(`has a key that is no part of it`);
  };
  const marker = (span) => {
    const word = read("marker", span, "word", STAT_MARKERS);
    if (word !== null && word !== MARKER_OF[slot]) fault("marker is not the word its cell states");
    return word;
  };
  /** @type {(shape: string[]) => {[part: string]: [number, number]|undefined}[]|null} */
  const itemsOf = (shape) => {
    if (!Array.isArray(v) || !v.length) return void fault("is a non-empty list of entries");
    v.forEach((item, i) => {
      if (isRecord(item) && Object.keys(item).every((k) => shape.includes(k))) return;
      fault(`entry ${i} is no record of its parts`);
    });
    return v.every((item) => isRecord(item) && Object.keys(item).every((k) => shape.includes(k))) ? v : null;
  };
  let out = null;
  if (!isRecord(v) && !Array.isArray(v)) fault("is no record of spans");
  else if (slot === "treasureType") {
    if (isRecord(v)) {
      only(["marker"]);
      if (v.marker !== undefined && marker(v.marker) !== null) out = { treasure: "None" };
      else if (!problems.length) fault("states no marker");
    } else {
      const rows = (itemsOf(["type", "times", "over", "per", "note"]) ?? []).map((item, i) => {
        /** @type {(key: string, kind: string) => string|number|null} */
        const part = (key, kind) => (item[key] === undefined ? null : read(`entry ${i} ${key}`, item[key], kind, undefined, "items"));
        const type = read(`entry ${i} type`, item.type, "type", undefined, "items");
        const [times, over, per, note] = [part("times", "count"), part("over", "count"), part("per", "words"), part("note", "words")];
        if (over === 0) fault(`entry ${i} is divided by nothing`);
        return { type, hoards: over ? (times ?? 1) / over : times, per: per ?? "", note: note ?? "" };
      });
      if (!problems.length) out = treasureOf(rows);
    }
  } else if (slot === "supplyCost" || slot === "trainingPeriod" || slot === "trainingModifier") {
    const key = { supplyCost: "gp", trainingPeriod: "months", trainingModifier: "modifier" }[slot];
    const kind = slot === "trainingModifier" ? "signed" : "figure";
    if (!isRecord(v)) fault("is no record of spans");
    else {
      only(["marker", key, ...(slot === "trainingModifier" ? ["mind"] : [])]);
      const stated = ["marker", key].filter((k) => v[k] !== undefined);
      const secondary = {};
      if (stated.length > 1 || (!stated.length && v.mind === undefined)) fault("is stated one way: a marker or a figure");
      else if (stated[0] === "marker") {
        const word = marker(v.marker);
        if (word === "untrainable") secondary.untrainable = true;
        else if (slot === "supplyCost") secondary.supplyCost = 0;
      } else if (stated.length) secondary[{ gp: "supplyCost", months: "trainingMonths", modifier: "trainingModifier" }[key]] = read(key, v[key], kind);
      if (v.mind !== undefined) secondary.intelligence = read("mind", v.mind, "word", MIND_WORDS);
      if (!problems.length) out = { secondary };
    }
  } else if (slot === "vision") {
    only(["kinds", "lightless"]);
    const seen = new Map();
    if (!Array.isArray(v.kinds)) fault("kinds is a list of spans");
    else {
      v.kinds.forEach((span, i) => {
        const kind = read(`kind ${i}`, span, "word", VISION_WORDS, "kinds");
        if (kind === null) return;
        if (seen.has(kind)) fault(`kind ${i} repeats a kind`);
        else seen.set(kind, span);
      });
    }
    let range = null;
    if (v.lightless !== undefined) {
      const at = seen.get("lightless");
      if (!at) fault("states a range with no lightless word");
      else if (Array.isArray(v.lightless) && v.lightless[0] < at[1]) fault("lightless range lies before its word ends");
      range = read("lightless", v.lightless, "count");
    }
    if (!problems.length) {
      out = { vision: [...new Set(VISION_WORDS.values())].filter((k) => seen.has(k)), ...(range !== null ? { lightlessRange: range } : {}) };
    }
  } else if (slot === "battleRating") {
    const got = {};
    const items = itemsOf(["figure", "to", "as", "and"]);
    (items ?? []).forEach((item, i) => {
      const n = read(`entry ${i} figure`, item.figure, "figure", undefined, "items");
      const to = item.to === undefined ? null : read(`entry ${i} to`, item.to, "figure", undefined, "items");
      const kinds = [item.as, item.and].filter((span) => span !== undefined).map((span) => read(`entry ${i} as`, span, "word", BATTLE_WORDS, "items"));
      for (const as of kinds.length ? kinds : ["individual"]) {
        if (as === null) continue;
        if (got[as] !== undefined) fault(`entry ${i} rates one kind twice`);
        Object.assign(got, { [as]: n }, to === null ? {} : { [`${as}Max`]: to });
      }
    });
    if (items && !problems.length) out = { secondary: { battleRating: got } };
  } else if (slot === "reproduction") {
    if (!isRecord(v)) fault("is no record of spans");
    else if (v.marker !== undefined) {
      if (Object.keys(v).length > 1) fault("is stated one way: a marker or its parts");
      else marker(v.marker);
    } else {
      only(["count", "times", "young", "every", "unit"]);
      if (!Object.keys(v).length) fault("states nothing");
      const times = v.times === undefined ? null : read("times", v.times, "count");
      const base = v.count === undefined ? null : read("count", v.count, "reproduction");
      const count = times === null || base === null ? base : `${base} * ${times}`;
      const young = v.young === undefined ? null : read("young", v.young, "word", YOUNG_WORDS);
      const unit = v.unit === undefined ? null : read("unit", v.unit, "word", INTERVAL_WORDS);
      const every = v.every === undefined ? null : read("every", v.every, "figure");
      if (v.every !== undefined && v.unit === undefined) fault("states a figure for no unit");
      if (unit !== null && !problems.length) {
        const lead = leadWord(text, (v.every ?? v.unit)[0]);
        if (lead === null || !INTERVAL_LEAD.has(printKey(lead))) fault("unit does not follow the interval's word");
        else if (v.every !== undefined && text.slice(v.every[1], v.unit[0]).trim() !== "") fault("every is not directly before its unit");
      }
      if (!problems.length) {
        const reproduction = {
          ...(count !== null ? { count } : {}),
          ...(young !== null ? { youngType: young } : {}),
          ...(unit !== null ? { interval: every ?? 1, intervalUnit: unit } : {}),
        };
        out = { secondary: { ...(young === "egg" ? { oviparous: true } : {}), ...(Object.keys(reproduction).length ? { reproduction } : {}) } };
      }
    }
  } else if (slot === "untrainedValue") {
    const items = itemsOf(["gp", "age", "for"]);
    const got = {};
    (items ?? []).forEach((item, i) => {
      const gp = read(`entry ${i} gp`, item.gp, "figure", undefined, "items");
      // A cell that prints no marker, or the wrong one, has the age stated beside the figure.
      const stated = VALUE_AGES.find((age) => age === String(item.for)) ?? null;
      const age = item.age === undefined ? stated : read(`entry ${i} age`, item.age, "word", AGE_MARKERS, "items");
      if (age === null) fault(`entry ${i} is for no age`);
      else if (got[age] !== undefined) fault(`entry ${i} values one age twice`);
      if (gp !== null && age !== null) got[age] = gp;
    });
    if (items && !problems.length) out = { secondary: { untrainedValue: Object.fromEntries(VALUE_AGES.filter((k) => got[k] !== undefined).map((k) => [k, got[k]])) } };
  } else if (slot === "trainedValue") {
    if (isRecord(v)) {
      only(["marker"]);
      if (v.marker === undefined) fault("is a marker or a list of entries");
      else marker(v.marker);
    } else {
      const items = itemsOf(["gp", "role", "note", "more"]);
      const list = [];
      (items ?? []).forEach((item, i) => {
        const value = read(`entry ${i} gp`, item.gp, "figure", undefined, "items");
        if (item.role !== undefined && item.note !== undefined) fault(`entry ${i} states a role and a note`);
        const role = item.role === undefined ? null : read(`entry ${i} role`, item.role, "label", undefined, "items");
        if (item.note !== undefined && item.more !== undefined) fault(`entry ${i} states two notes`);
        const [words, kind] = item.more === undefined ? [item.note, "label"] : [item.more, "words"];
        const note = words === undefined ? null : read(`entry ${i} note`, words, kind, undefined, "items");
        const mapped = role === null ? null : (ROLE_WORDS.get(printKey(role)) ?? null);
        if (role !== null && mapped === null) fault(`entry ${i} role is no word of its table`);
        if (value !== null) list.push({ role: mapped ?? "other", value, ...(note !== null ? { note } : {}) });
      });
      if (items && !problems.length) out = { secondary: { trainedValue: list } };
    }
  } else if (slot === "alignment") {
    only(["word"]);
    const alignment = read("word", v.word, "word", ALIGNMENT_WORDS);
    if (!problems.length) out = { system: { details: { alignment } } };
  } else if (slot === "hitPoints") {
    only(["count"]);
    const formula = read("count", v.count, "reproduction");
    if (!problems.length) out = { system: { hp: hitPointsOf(String(formula)) } };
  } else if (slot === "spellcasting") {
    only(["class", "level"]);
    const name = read("class", v.class, "letters");
    const level = read("level", v.level, "count");
    if (!problems.length) out = { spellcasting: { class: lookup?.classNamed?.(name)?.name ?? capitalizeWord(name), level } };
  } else fault("is no slot of a stat block");
  const placed = spans.filter((s) => Array.isArray(s.span) && s.span.length === 2).sort((a, b) => a.span[0] - b.span[0]);
  const ends = {};
  for (const s of spans) {
    if (!s.group || !Array.isArray(s.span)) continue;
    if (s.span[0] < (ends[s.group] ?? 0)) fault("has spans out of printed order");
    ends[s.group] = Math.max(ends[s.group] ?? 0, s.span[1]);
  }
  placed.forEach((s, i) => i && s.span[0] < placed[i - 1].span[1] && fault("has two spans over the same characters"));
  return { problems: [...new Set(problems)], out: problems.length ? null : (out ?? {}) };
}

/** The hit points a dice expression or whole figure gives: its formula and its average, at least one. */
function hitPointsOf(/** @type {string} */ formula) {
  /** @type {number[]} */
  const [count = 0, die = 0] = formula.split("d").map(Number);
  const value = Math.max(1, die ? Math.floor((count * (die + 1)) / 2) : count);
  return { hd: formula, value, max: value };
}

const capitalizeWord = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** The text a slot's spans point into: the description for spellcasting, the staged cell otherwise, null where there is no cell. */
const cellOf = (slot, stats, text) => {
  if (slot === "spellcasting") return String(text ?? "");
  // A cell looked up in a table is staged as a record, its words as `text`.
  const cell = stats?.[STAT_CELLS[slot]]?.text ?? stats?.[STAT_CELLS[slot]];
  return typeof cell === "string" ? cell : null;
};

/**
 * The text a creature's description gives its `spellcasting` spans: the
 * paragraphs' texts joined by one space, as the binders join them.
 * @param {Array<{text?: string}>} paras the executed `fields.description`
 * @returns {string}
 */
export function descriptionText(paras) {
  return (Array.isArray(paras) ? paras : []).map((p) => p?.text ?? "").join(" ");
}

/**
 * What is wrong with a creature's `statCells` against its staged stat block, as
 * messages naming the slot and the position, never a word. A row is a record of
 * slots (`STAT_CELLS`' keys and `spellcasting`), each a record of `[from, to]`
 * spans into its cell (`spellcasting`: into the description text): a span is
 * whole words whose `printKey` is in the slot's table, or a figure read as a
 * figure, never a slice of a longer word or figure; the spans of a list lie in
 * printed order and no two share a character; a cell is stated as a marker word
 * or as readings, never both. Empty for a sound row.
 * @param {object} statCells the entry's `statCells`
 * @param {object} stats the executed `fields.stats`
 * @param {string} text `descriptionText` of the executed `fields.description`
 * @returns {string[]}
 */
export function statCellProblems(statCells, stats, text) {
  if (!isRecord(statCells)) return ["statCells is no record of slots"];
  const out = [];
  if (!Object.keys(statCells).length) out.push("statCells states no cell");
  for (const slot of Object.keys(statCells)) {
    const cell = cellOf(slot, stats, text);
    if (!STAT_SLOTS.includes(slot)) out.push("statCells has a slot that is no cell of a stat block");
    else if (cell === null) out.push(`${slot} has no cell in the staged stat block`);
    else out.push(...inspectSlot(slot, statCells[slot], cell, null).problems);
  }
  return out;
}

/**
 * What a creature's `statCells` read: the treasure type, vision with its
 * lightless range, the supply cost, training months and modifier, battle rating,
 * reproduction, untrained and trained values, the alignment of a cell that names
 * several, the hit points printed beside the Hit Dice and the class a creature casts as.
 * A slot that does not prove (`statCellProblems`) reads blank and is named in
 * `blank`; a cell the row does not state is not read, except the treasure type,
 * which is copied where the row states nothing for it, a lone letter in capitals
 * (a type is a code, never a word). No slot writes a word into a figure's place, and a
 * reproduction that reads nothing writes no record.
 * @param {object|undefined} statCells the entry's `statCells`
 * @param {object|undefined} stats the executed `fields.stats`
 * @param {string} text `descriptionText` of the executed `fields.description`
 * @param {{classNamed?: (name: string) => ({name: string}|null|undefined)}} [lookup] the world's class that a printed word names
 * @returns {{system: object, extras: object, blank: string[]}} `system` is the part of the actor they fill, `extras` the monster extras
 */
export function readStatCells(statCells, stats, text, lookup = {}) {
  const cells = isRecord(statCells) ? statCells : {};
  const extras = {};
  const secondary = {};
  const system = { details: {} };
  const blank = [];
  let treasure;
  for (const slot of STAT_SLOTS) {
    if (cells[slot] === undefined) continue;
    const cell = cellOf(slot, stats, text);
    const { problems, out } = cell === null ? { problems: ["no cell"], out: null } : inspectSlot(slot, cells[slot], cell, lookup);
    if (problems.length) {
      blank.push(slot);
      continue;
    }
    if (out.treasure) treasure = out.treasure;
    Object.assign(secondary, out.secondary);
    Object.assign(system.details, out.system?.details);
    if (out.system?.hp) system.hp = out.system.hp;
    const { treasure: _type, secondary: _second, system: _system, treasureHoards, ...rest } = out;
    Object.assign(extras, rest, treasureHoards ? { treasure: treasureHoards } : {});
  }
  /** @type {string|undefined} */
  const printed = stats?.treasureType;
  if (treasure === undefined && printed && !blank.includes("treasureType")) treasure = treasureLetter(printed, [0, printed.length]) ?? printed;
  if (Object.keys(secondary).length) extras.secondary = secondary;
  if (treasure !== undefined) system.details.treasure = { type: treasure };
  if (!Object.keys(system.details).length) delete system.details;
  return { system, extras, blank };
}

/** The silver coins to one gold, the ratio a price stated in silver is read into gold by. */
const SP_PER_GP = 10;

/**
 * Sixths of a stone, the unit the family weighs everything in. Written here
 * because the compiler runs under Node and cannot import the Foundry-bound
 * `importing/state.mjs`, which re-exports it.
 */
export const SIXTHS_PER_STONE = 6;

/** The weight a unit word names, in sixths of a stone, by `printKey`: the forms an equipment entry prints. */
export const WEIGHT_UNITS = byPrintKey({ stone: SIXTHS_PER_STONE, st: SIXTHS_PER_STONE });

/** The unit of liquid measure a vessel's unit word names, by `printKey`, to the one spelling the vessel's stamp carries. */
export const LIQUID_UNITS = byPrintKey({ ounces: "ounce", gallon: "gallon", gallons: "gallon" });

/** The figure at a price span, read by its characters (a decimal point included), straight before its unit letters and with no letter after them, else null. */
const priceOfSpan = (text, span, unit) => {
  const figure = Array.isArray(span) ? decimalFigure(text, span[0], span[1]) : null;
  if (figure === null || !COIN_UNITS.includes(unit) || text.slice(span[1], span[1] + unit.length) !== unit) return null;
  return isLetter(text[span[1] + unit.length] ?? "") ? null : figure;
};

/** A price record, `{gp: span}` or `{sp: span}`, in gold; null where it is not one unit or does not hold. */
function priceOfRecord(text, record) {
  const units = isRecord(record) ? Object.keys(record) : [];
  if (units.length !== 1) return null;
  const n = priceOfSpan(text, record[units[0]], units[0]);
  return n === null ? null : units[0] === "sp" ? n / SP_PER_GP : n;
}

/**
 * The share a slice states as a fraction (digits, a slash, digits, or the one-half sign), a whole figure and a space before it or not, else null.
 * @type {(text: string, from: number, to: number) => number|null}
 */
function ratioFigure(text, from, to) {
  const part = /** @type {string|null} */ (sliceOf(text, from, to));
  if (part === null) return null;
  if (part === "½") return 1 / 2;
  const gap = part.indexOf(" ");
  if (gap > 0) {
    const whole = wholeCount(part, 0, gap);
    const share = ratioFigure(part, gap + 1, part.length);
    return whole === null || share === null || share >= 1 ? null : whole + share;
  }
  const slash = part.indexOf("/");
  if (slash <= 0 || slash === part.length - 1) return null;
  const top = wholeCount(part, 0, slash);
  const bottom = wholeCount(part, slash + 1, part.length);
  return top === null || !bottom ? null : top / bottom;
}

/**
 * The amount an amount span holds: a figure, a fraction, or a count word; null where it holds none or holds nothing above nought.
 * @type {(text: string, span: number[]|undefined) => number|null}
 */
export function amountOf(text, span) {
  if (!Array.isArray(span) || span.length !== 2) return null;
  const [from, to] = span;
  const n = decimalFigure(text, from, to) ?? ratioFigure(text, from, to) ?? readStatSpan(text, span, "word", COUNT_WORDS) ?? readStatSpan(text, span, "word", SET_WORDS);
  return n > 0 ? n : null;
}

/** An `{at, unit}` record read through `table`: the amount and the unit's value, else null; the unit stands after the amount, straight after it or not. */
export function unitAmount(text, record, table) {
  if (!isRecord(record)) return null;
  const n = amountOf(text, record.at);
  if (n === null || !Array.isArray(record.unit)) return null;
  const end = record.at[1];
  const unit = readStatSpan(text.slice(end), record.unit.map((/** @type {number} */ at) => at - end), "word", table);
  return unit === null || !(record.unit[0] >= end) ? null : { n, unit };
}

/** A vessel's figures as `readStatedFigures` states them, null where its spans do not all prove (a row may leave out `perDay`, or the whole day's need where its page states none). */
function vesselOf(text, stated) {
  const holds = unitAmount(text, stated.holds, LIQUID_UNITS);
  if (holds && stated.daily === undefined) return { holds: { amount: holds.n, unit: holds.unit } };
  const daily = unitAmount(text, stated.daily, LIQUID_UNITS);
  if (!holds || !daily) return null;
  if (holds.unit !== daily.unit) return null;
  if (stated.perDay === undefined) return { holds: { amount: holds.n, unit: holds.unit }, daily: daily.n };
  const perDay = Array.isArray(stated.perDay) ? wholeCount(text, stated.perDay[0], stated.perDay[1]) : null;
  return perDay > 0 ? { holds: { amount: holds.n, unit: holds.unit }, daily: daily.n, perDay } : null;
}

/**
 * The texts an equipment entry's figures are read over: the price is the cell of the book's own grid where the entry
 * points at one (`priceCell`), else the description.
 * @param {unknown} fields the executed entry's fields
 * @returns {[string, string]} the description and the price
 */
export function figureTexts(fields) {
  const { description, priceCell } = /** @type {Record<string, {text?: string}[]|undefined>} */ (fields ?? {});
  const text = descriptionText(description ?? []);
  return [text, priceCell === undefined ? text : descriptionText(priceCell)];
}

/** The fields of an equipment entry `figureTexts` reads. */
export const FIGURE_FIELDS = ["description", "priceCell"];

/**
 * A cookbook of one entry holding only the instructions of the fields named.
 * @param {string} id
 * @param {unknown} entry the cookbook entry or register row
 * @param {unknown} fields its compiled instructions
 * @param {string[]} keys
 */
export function probeOf(id, entry, fields, keys) {
  const { kind, name, pages } = /** @type {Record<string, unknown>} */ (entry);
  const held = Object.entries(/** @type {Record<string, unknown>} */ (fields)).filter(([key]) => keys.includes(key));
  return { schema: "acks-cookbook/2", entries: { [id]: { kind, name, pages, fields: Object.fromEntries(held) } } };
}

/** @typedef {(text: string, span: CharSpan) => number|string|null} FigureRead */
/** @type {FigureRead} */
const plainFigure = (text, span) => wholeFigure(text, span[0], span[1]);

/**
 * How each figure of an arm or a charged thing is read at its span, beside its base damage: the two-handed die, the
 * bonus to attack and damage or to AC, the bonus to attacks alone, the AC it gives, its range in feet and its charges.
 * @type {Readonly<Record<string, FigureRead>>}
 */
const ARM_FIGURES = Object.freeze({
  alternate: (text, span) => diceExpression(text, span[0], span[1]),
  plus: plainFigure, hit: plainFigure, ac: plainFigure, range: plainFigure,
  charges: (text, span) => amountOf(text, span),
});

/**
 * The arm figures a record states, each as read; null where its span holds none.
 * @param {Record<string, unknown>} stated
 * @param {string} text
 * @returns {[string, number|string|null][]}
 */
const armFigures = (stated, text) => Object.entries(ARM_FIGURES).flatMap(([key, read]) => (stated[key] === undefined ? [] : [[key, read(text, /** @type {CharSpan} */ (stated[key]))]]));

/**
 * What is wrong with an equipment entry's `statedFigures` against its
 * description's text, as messages naming the figure, never a word: `cost` a
 * price record (`{gp: span}` or `{sp: span}`), `weight` an `{at, unit}` record
 * read through `WEIGHT_UNITS`, `damage` a span over a dice expression, and a
 * vessel's `holds` and `daily` `{at, unit}` records read through `LIQUID_UNITS`
 * (in one unit, `daily` left out where the page states none) with `perDay` a span over a whole count.
 * An item's `alternate` is a second dice span, its `plus`, `hit`, `ac` and `range` spans over whole figures, and its `charges` a span over a count.
 * Empty for a sound record.
 * @param {object} stated the entry's `statedFigures`
 * @param {string} text `descriptionText` of the executed description
 * @param {string} [price] the text the cost is stated over, where it is another (`figureTexts`)
 * @returns {string[]}
 */
export function statedFiguresProblems(stated, text, price = text) {
  if (!isRecord(stated) || !Object.keys(stated).length) return ["statedFigures states no figure"];
  const out = [];
  if (stated.cost !== undefined && priceOfRecord(price, stated.cost) === null) out.push("cost holds no figure straight before its coin");
  if (stated.weight !== undefined && unitAmount(text, stated.weight, WEIGHT_UNITS) === null) out.push("weight holds no amount before its unit word");
  if (stated.damage !== undefined && !(Array.isArray(stated.damage) && diceExpression(text, stated.damage[0], stated.damage[1]) !== null)) out.push("damage holds no dice expression");
  out.push(...armFigures(stated, text).filter(([, figure]) => figure === null).map(([key]) => `${key} holds no figure`));
  if (stated.holds !== undefined || stated.daily !== undefined || stated.perDay !== undefined) {
    if (stated.holds === undefined || (stated.daily === undefined && stated.perDay !== undefined)) out.push("a vessel states what it holds, and a day's need before a count of the day");
    else if (vesselOf(text, stated) === null) out.push("a vessel's figures hold no amount before a unit word of one unit, or no whole count of a day");
  }
  return out;
}

/**
 * The figures an equipment entry's `statedFigures` read over `text`: `cost` in
 * gold, `weight6` in sixths of a stone, `damage` as printed and `vessel`
 * (`{holds: {amount, unit}, daily, perDay?}`). Each figure is read on its own
 * proof and left out where its spans do not hold, so nothing is written that
 * the text does not state.
 * @param {object|undefined} stated the entry's `statedFigures`
 * @param {string} text `descriptionText` of the executed description
 * @param {string} [price] the text the cost is stated over, where it is another (`figureTexts`)
 * @returns {{cost?: number, weight6?: number, damage?: string, vessel?: object}}
 */
export function readStatedFigures(stated, text, price = text) {
  const out = {};
  if (!isRecord(stated)) return out;
  const cost = stated.cost === undefined ? null : priceOfRecord(price, stated.cost);
  if (cost !== null) out.cost = cost;
  const weight = stated.weight === undefined ? null : unitAmount(text, stated.weight, WEIGHT_UNITS);
  if (weight !== null) out.weight6 = weight.n * weight.unit;
  const damage = Array.isArray(stated.damage) ? diceExpression(text, stated.damage[0], stated.damage[1]) : null;
  if (damage !== null) out.damage = damage;
  for (const [key, figure] of armFigures(stated, text)) if (figure !== null) out[key] = figure;
  const vessel = stated.holds === undefined ? null : vesselOf(text, stated);
  if (vessel !== null) out.vessel = vessel;
  return out;
}

/** The text a vehicle table's crew cell is stated over: the cell as the press stages it, trimmed. */
export const crewCellText = (cell) => String(cell ?? "").trim();

/** The counts a crew record may state, sorted and joined: a driver, a driver and warriors, or passengers. */
const CREW_COUNTS = new Set(["driver", "driver,warriors", "passengers"]);

/**
 * What is wrong with a vehicle table's crew records against its rows' crew cell
 * texts, as messages naming the row and the count, never a word: one record per
 * row, each a driver, a driver and warriors (in that order of position), or
 * passengers, every count a span over a whole count of the cell.
 * Empty for sound records.
 * @param {object[]} records one `{driver}`, `{driver, warriors}` or `{passengers}` per row, in grid order
 * @param {string[]} texts `crewCellText` of each row's crew cell, in grid order
 * @returns {string[]}
 */
export function crewCellProblems(records, texts) {
  if (!Array.isArray(records) || records.length !== texts.length) return [`${Array.isArray(records) ? records.length : 0} crew record(s) for ${texts.length} row(s)`];
  const out = [];
  records.forEach((record, i) => {
    const shape = isRecord(record) ? Object.keys(record).sort().join() : "";
    if (!CREW_COUNTS.has(shape)) return void out.push(`row ${i} states neither a driver, a driver and warriors, nor passengers`);
    let end = 0;
    for (const count of shape.split(",")) {
      const span = record[count];
      if (!Array.isArray(span) || span.length !== 2 || wholeCount(texts[i], span[0], span[1]) === null) out.push(`row ${i} ${count} holds no whole count`);
      else if (span[0] < end) out.push(`row ${i} ${count} stands inside the span before it`);
      else end = span[1];
    }
  });
  return out;
}

/**
 * The counts one crew record states over its cell's text: `driver`, `warriors`
 * or `passengers`. Null where the record does not hold, so nothing is written
 * that the text does not state.
 * @param {object|undefined} record the row's crew record
 * @param {string} text `crewCellText` of the row's crew cell
 * @returns {{driver?: number, warriors?: number, passengers?: number}|null}
 */
export function readCrewCell(record, text) {
  if (crewCellProblems([record], [text]).length) return null;
  return Object.fromEntries(Object.entries(record).map(([count, span]) => [count, wholeCount(text, span[0], span[1])]));
}

/** The price columns a merchandise grid's row states, in the order the grid prints them. */
export const PRICE_COLUMNS = Object.freeze(["pricePerStone", "priceStep"]);

/** A merchandise row's price cells as the press stages them, trimmed: the texts its `priceCells` record is stated over. */
export const priceCellText = (cells) => Object.fromEntries(PRICE_COLUMNS.map((column) => [column, String(cells?.[column] ?? "").trim()]));

/**
 * What is wrong with one price column's coin list against its cell's text, as
 * messages naming the row, the column and the coin, never a word: a list of coin
 * records (`{gp: span}` or `{sp: span}`), each a span over a figure straight
 * before its coin letters and after the coin before it; or null for a cell that
 * holds no figure.
 */
function priceColumnProblems(coins, text, where) {
  if (coins === null) return [...text].some(isDigit) ? [`${where} states no price but its cell holds a figure`] : [];
  if (!Array.isArray(coins) || !coins.length) return [`${where} is a list of coin records, or null`];
  const out = [];
  let end = 0;
  coins.forEach((coin, k) => {
    const unit = isRecord(coin) && Object.keys(coin).length === 1 ? Object.keys(coin)[0] : null;
    if (priceOfRecord(text, coin) === null) out.push(`${where} coin ${k} holds no figure straight before its coin`);
    else if (coin[unit][0] < end) out.push(`${where} coin ${k} stands inside the span before it`);
    else end = coin[unit][1];
  });
  return out;
}

/**
 * What is wrong with a merchandise grid's price records against its rows' price
 * cell texts, as messages naming the row, the column and the coin, never a word:
 * one record per row, each stating `pricePerStone` and `priceStep` as a list of
 * coin records (several coins add) or null for a cell holding no figure.
 * Empty for sound records.
 * @param {object[]} records one `{pricePerStone, priceStep}` per row, in grid order
 * @param {object[]} texts `priceCellText` of each row's cells, in grid order
 * @returns {string[]}
 */
export function priceCellProblems(records, texts) {
  if (!Array.isArray(records) || records.length !== texts.length) return [`${Array.isArray(records) ? records.length : 0} price record(s) for ${texts.length} row(s)`];
  const out = [];
  records.forEach((record, i) => {
    if (!isRecord(record) || Object.keys(record).sort().join() !== [...PRICE_COLUMNS].sort().join()) return void out.push(`row ${i} states not exactly ${PRICE_COLUMNS.join(" and ")}`);
    for (const column of PRICE_COLUMNS) out.push(...priceColumnProblems(record[column], texts[i]?.[column] ?? "", `row ${i} ${column}`));
  });
  return out;
}

/**
 * The gold one price cell states, from its column's coin list over the cell's
 * text, the coins added. Null for a cell that states no figure and where the
 * list does not hold, so nothing is written that the text does not state.
 * @param {object[]|null|undefined} coins the row record's list for one column
 * @param {string} text the column's `priceCellText`
 * @returns {number|null}
 */
export function readPriceCell(coins, text) {
  if (!Array.isArray(coins) || priceColumnProblems(coins, text, "").length) return null;
  const total = coins.reduce((sum, coin) => sum + priceOfRecord(text, coin), 0);
  return Math.round(total * 1e6) / 1e6;
}
