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
 * proper name (a tongue the class speaks, read as the page prints it).
 * A template's Proficiencies cell is stated the same way (`profCellProblems`,
 * `readProfCell`): per entry a span for the name, one for a printed selection and
 * one for a rank, over the cell's folded text (`profCellText`).
 * A person's weapons are stated the same way over the two texts of its quick-stat
 * line that name them (`attackTexts`, `weaponSpanProblems`, `readWeapons`): one
 * span per printed weapon.
 * A person's equipment is stated over the line's whole printed text
 * (`equipmentSpanProblems`, `readEquipment`): one span per piece of the list, so
 * a clause that sets a condition and a joining word stand in no span.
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
 * Foundry-free, no pattern matching, no book: the compiler runs it under Node
 * and the transform in the browser.
 */
import { hash36, printKey } from "./printed-name.mjs";

/** The four texts a span can point into, in the order a class node holds them. */
const SPAN_TEXTS = Object.freeze(["body", "race", "keyAttribute", "requirements"]);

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

/** A table of generic words by `printKey`, from `{word: value}`. */
export const byPrintKey = (rows) => new Map(Object.entries(rows).map(([word, value]) => [printKey(word), value]));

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
 * @returns {{figure: (span: Array) => number|null, token: (span: Array, table: Map) => *, name: (span: Array) => string|null}}
 *   `figure` the whole figure a span holds, `token` the table value of the word it holds, `name` the proper name it
 *   holds as printed, each null where the span names no text of `SPAN_TEXTS` or does not hold what is asked
 */
export function spanReader(texts) {
  const at = (span, read) => (Array.isArray(span) && SPAN_TEXTS.includes(span[0]) ? read(String(texts?.[span[0]] ?? ""), span[1], span[2]) : null);
  return {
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
  const read = spanReader(texts);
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
 * shape the class binder awards from) and the tongues it speaks. A fact one of
 * whose spans does not read is blank, never a partial list.
 * @param {object} reads the cookbook entry's `reads`
 * @param {{body?: string, race?: string, keyAttribute?: string, requirements?: string}} texts from `classTexts`
 * @returns {{keyAttributes: string[], requirements: Array<{attr: string, min: number}>, cleaves: object,
 *   gains: object|null, tongues: string[], blank: string[]}} `blank` names the facts a span of which did not read
 */
export function classFacts(reads, texts) {
  const reader = spanReader(texts);
  const blank = new Set();
  const whole = (fact, items) => {
    if (!items.includes(null)) return items;
    blank.add(fact);
    return [];
  };
  const keyAttributes = whole("keyAttributes", (reads?.attributes ?? []).map((span) => reader.token(span, ATTRIBUTE_TOKENS)));
  const requirements = whole("requirements", (reads?.requirements ?? []).map((row) => {
    const attr = reader.token(row?.attr, ATTRIBUTE_TOKENS);
    const min = reader.figure(row?.min);
    return attr && min !== null ? { attr, min } : null;
  }));
  const cleave = reads?.cleave ? reader.token(reads.cleave, CLEAVE_PHRASES) : {};
  if (cleave === null) blank.add("cleaves");
  const cleaves = { ...cleave };
  const cells = {};
  const gain = (level, kind) => {
    const tag = GAIN_TAGS[kind];
    if (!tag || !Number.isInteger(level) || level < 1) return void blank.add("gains");
    const key = `l${level}`;
    if (!String(cells[key] ?? "").includes(tag)) cells[key] = cells[key] ? `${cells[key]}+${tag}` : tag;
  };
  for (const span of reads?.gains?.start ?? []) gain(1, reader.token(span, GAIN_KINDS));
  for (const row of reads?.gains?.later ?? []) {
    const kind = reader.token(row?.kind, GAIN_KINDS);
    for (const span of row?.at ?? []) gain(reader.figure(span), kind);
  }
  const tongues = [...new Set(whole("tongues", (reads?.tongues ?? []).map((span) => reader.name(span))))];
  const gains = !blank.has("gains") && Object.keys(cells).length ? cells : null;
  return { keyAttributes, requirements, cleaves, gains, tongues, blank: [...blank] };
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
  if (part === null || !isWordChar(part[0]) || !isWordChar(part[part.length - 1])) return null;
  if ((span[0] > 0 && isWordChar(text[span[0] - 1])) || (span[1] < text.length && isWordChar(text[span[1]]))) return null;
  return part;
}

/** The slice a name span holds: whole words with no bracket in them, else null. */
const nameOfSpan = (text, span) => {
  const part = wholeWords(text, span);
  return part !== null && !part.includes("(") && !part.includes(")") ? part : null;
};

/**
 * The slice a selection span holds: whole words standing directly inside one pair of brackets, else null. With `bare`
 * the opening bracket is the one a text layer dropped: a space stands before the words and the closing bracket after.
 */
const selectionOfSpan = (text, span, bare = false) => {
  const part = wholeWords(text, span);
  if (part === null || part.includes("(") || part.includes(")")) return null;
  return text[span[0] - 1] === (bare ? " " : "(") && text[span[1]] === ")" ? part : null;
};

/** The figure a throw span holds: one figure directly inside the brackets of a throw ("(" before it, "+)" after it), else null. */
const throwOfSpan = (text, span) => {
  const figure = Array.isArray(span) ? wholeFigure(text, span[0], span[1]) : null;
  return figure !== null && text[span[0] - 1] === "(" && text[span[1]] === "+" && text[span[1] + 1] === ")" ? figure : null;
};

/** The digit a rank span holds (one figure), else null. */
const rankOfSpan = (text, span) => {
  const part = wholeWords(text, span);
  return part !== null && part.length === 1 && isDigit(part[0]) ? Number(part) : null;
};

/**
 * What is wrong with one Proficiencies cell's entries against the cell's text, as
 * messages naming the entry and the position, never a word. An entry is
 * `{name: [from, to], selection?: [from, to], bare?: true, throw?: [from, to], rank?: [from, to], ref?}`: the name
 * is whole words, the selection sits directly inside its brackets (`bare`: the
 * opening bracket is the one a text layer dropped, and a space stands where it was),
 * the throw is one figure inside a throw's brackets, the rank is one
 * figure; the spans lie in text order and do not overlap, and every letter or digit
 * of the cell is inside one, so nothing of the cell is dropped unread. A name
 * answers by its own print through `resolve` (a library surface) and carries no
 * `ref`; a name that is not a library surface carries a `ref` that `exists`. Where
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
    if (e.throw !== undefined) {
      if (throwOfSpan(text, e.throw) === null) out.push(`${where} throw is not one figure directly inside a throw's brackets`);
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
    if (e.ref === undefined) {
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
  if (!opens || !isWordChar(part[part.length - 1]) || touches) return void why("is not whole words");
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
 * opens on a letter or digit, closes on anything but a space or a list
 * separator, touches no word character outside, and holds no list separator
 * (a comma or a semicolon) outside its brackets, so one span is one piece of
 * the list. `why` receives what failed, as a position-free reason.
 */
function equipmentSlice(line, span, why = () => {}) {
  const part = Array.isArray(span) && span.length === 2 ? sliceOf(line, span[0], span[1]) : null;
  if (part === null) return void why("is not a range inside the line");
  const last = part[part.length - 1];
  if (!isWordChar(part[0]) || last === " " || last === "," || last === ";") return void why("does not open on a word or close on a piece's end");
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

/**
 * What is wrong with a line's equipment spans against its printed text, as
 * messages naming the piece's position, never a word: a span that is no range
 * of the line, is not whole words, holds a list separator outside a bracket,
 * leaves a bracket unbalanced, or overlaps or stands before the span above it.
 * Empty for a sound list.
 * @param {Array<[number, number]>} spans `[from, to]` each, over the line's `text`
 * @param {string} line the executed statline's whole printed `text`
 * @returns {string[]}
 */
export function equipmentSpanProblems(spans, line) {
  if (!Array.isArray(spans) || !spans.length) return ["equipment is not a list of spans"];
  const out = [];
  let end = 0;
  spans.forEach((span, i) => {
    const where = `piece ${i}`;
    if (equipmentSlice(String(line ?? ""), span, (reason) => out.push(`${where} ${reason}`)) === undefined) return;
    if (span[0] < end) out.push(`${where} ${i && span[0] < spans[i - 1][0] ? "stands before" : "overlaps"} piece ${i - 1}`);
    end = span[1];
  });
  return out;
}

/**
 * The equipment pieces a line's `equipment` state, in order, each as printed,
 * read by position. A list `equipmentSpanProblems` faults stands for no list.
 * @param {{spans: Array<[number, number]>}} map the cookbook entry's `equipment`
 * @param {object} sl the executed statline
 * @returns {string[]|null} null where there is no list or it does not read
 */
export function readEquipment(map, sl) {
  const line = printedText(sl);
  if (!map || equipmentSpanProblems(map.spans, line).length) return null;
  return map.spans.map((span) => equipmentSlice(line, span));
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

/** What is wrong with a row's class and level against its line (see `personFactsProblems`). */
function classProblems(row, line) {
  const out = [];
  if (row.class === null || row.level === null) {
    if (row.class !== row.level) out.push("a class and a level are stated together or not at all");
    if (row.ref !== undefined) out.push("a class ref is stated for no class");
  } else {
    if (nameOfSpan(line, row.class) === null) out.push("class is not whole words");
    if (row.ref !== undefined && !(typeof row.ref === "string" && row.ref.length)) out.push("class ref is not an id");
    if (!Array.isArray(row.level) || wholeFigure(line, row.level[0], row.level[1]) === null) out.push("level is not one figure");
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

/** What is wrong with a row's counts of spells a day: each a figure after the one before it. */
function perDayProblems(row, line) {
  const out = [];
  let end = 0;
  const figure = (where, span) => {
    if (!Array.isArray(span) || wholeFigure(line, span[0], span[1]) === null) return void out.push(`${where} is not one figure`);
    if (span[0] < end) out.push(`${where} lies before the span above it ends`);
    end = Math.max(end, span[1]);
  };
  (row.perDay ?? []).forEach((day, i) => {
    figure(`spells a day ${i} count`, day?.count);
    figure(`spells a day ${i} level`, day?.level);
  });
  return out;
}

/** What is wrong with a row's repertoire: each level a figure and its names whole words, in line order. */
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

/**
 * What is wrong with a person's facts against its line, as messages naming the
 * fact, never a word. A row is `{class, level, save, list, profs, perDay, repertoire}`: `class` and `save` spans of whole
 * words, `level` a span of one figure, `list` the range of the proficiency list and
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
  const figureAt = (span) => wholeFigure(line, span[0], span[1]);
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
    : { name: nameOfSpan(line, row.class), level: figureAt(row.level), ...(row.ref !== undefined ? { ref: row.ref } : {}) }), null);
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
  const perDay = fact("spells a day", perDayProblems(row, line), () => {
    const sums = {};
    for (const day of row.perDay ?? []) sums[figureAt(day.level)] = (sums[figureAt(day.level)] ?? 0) + figureAt(day.count);
    return sums;
  }, {});
  const repertoire = fact("repertoire", repertoireProblems(row, line), () => (row.repertoire ?? [])
    .map((group) => ({ level: figureAt(group.level), names: group.names.map((span) => nameOfSpan(line, span)) })), []);
  return { class: printedClass, save, proficiencies, perDay, repertoire, blank };
}
