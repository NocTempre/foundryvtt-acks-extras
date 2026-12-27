// @ts-check
/**
 * Stage 2 transform: the figures and attacks of a creature's quick-stat line
 * that its row states by position, laid over the reading of the line. It reads
 * the executed statline and the entry's `lines` only: it opens no book, matches
 * no word and guesses no name.
 *
 * `lines` maps an occupant's printed index in its place, or `LINE` for an entry
 * whose own line it is, to a record of `[from, to)` spans over the line's whole
 * printed text: `mv`, `hd`, `save`, `al`, `ac`, `ml`, `xp`, `hp`, `hpList` where it prints one for each, and `attacks`, one
 * `{name, throw, dmg}` per printed attack in printed order with each part the
 * line prints; and a caster's `perDay` and `repertoire`, as a person's row states
 * them (`person-facts.mjs`). A row states a figure only where the line's own reading misses
 * it, and the attacks where that reading makes one blow of several or none. A
 * figure no row states keeps the line's reading. The compiler proves every span
 * (`lineProblems`); at import a span that does not hold its shape is left as the
 * line reads and noted (`noteBlank`).
 */
import { noteBlank } from "../blank-reads.mjs";
import { ALIGNMENT_WORDS, readStatedSpells, statedSpellsProblems } from "../text-spans.mjs";
import { printKey } from "../printed-name.mjs";

/** The letters an alignment is abbreviated to: the first of each alignment word. */
const ALIGNMENT_LETTERS = new Set([...ALIGNMENT_WORDS.values()].map((word) => String(word).at(0)));

/** The `lines` key of an entry's own stat line. */
export const LINE = "line";

/** The creatures of a book's cast whose own rows state their line: each is refused without it. */
const STATED = new Set(["oys.npc1", "oys.npc3", "oys.npc5", "oys.npc9", "oys.npc10", "oys.npc13", "oys.npc21",
  "ax3.npc111", "ax3.npc112", "ax3.npc113", "ax3.npc114",
  "ax4.npc8", "ax4.npc9", "ax4.npc10", "ax4.npc11", "ax4.npc12", "ax4.npc13", "ax4.npc14",
  "ax5.npc11", "ax5.npc12", "ax5.npc13", "ax5.npc14", "ax5.npc15", "ax5.npc16", "ax5.npc17", "ax5.npc18", "ax5.npc19", "ax5.npc20",
  "ax5.npc21", "ax5.npc22", "ax5.npc23", "ax5.npc24", "ax5.npc25", "ax5.npc26", "ax5.npc27", "ax5.npc28", "ax5.npc29", "ax5.npc30"]);

/** The people a book describes and gives no stat line: nothing of theirs is read as one. */
const UNLINED = new Set(["oys.npc22", "oys.npc23", "oys.npc24", "oys.npc25", "oys.npc26", "oys.npc27", "oys.npc28", "oys.npc29", "oys.npc30", "oys.npc31", "oys.npc32",
  "oys.npc33", "oys.npc34", "oys.npc35", "oys.npc36", "oys.npc37", "oys.npc38", "oys.npc39", "oys.npc40", "oys.npc41", "oys.npc42", "oys.npc43"]);

/** @type {(id: string) => boolean} */
export const unlined = (id) => UNLINED.has(id);

/** @type {(id: string, entry: {lines?: object}) => boolean} */
export const lineOwed = (id, { lines }) => STATED.has(id) && !lines;

/** @typedef {[number, number]} Span */
/** @typedef {{name?: Span, throw?: Span, dmg?: Span}} AttackSpans */
/** @typedef {import("../text-spans.mjs").SpellSpans} SpellSpans */
/** @typedef {{perDay: Record<string, number>, repertoire: Array<{level: number, names: string[]}>}} Spells */
/** @typedef {SpellSpans & {attacks?: AttackSpans[], [figure: string]: Span|object[]|undefined}} LineSpans */
/** @typedef {{text: string, throw: number|null, dmg: string}} Routine */
/** @typedef {{text?: string, atk?: {count?: string, text?: string, throw?: number}, atks?: Routine[], casts?: Spells, [figure: string]: unknown}} Statline */

/**
 * A printed minus or dash as a hyphen.
 * @type {(text: string) => string}
 */
const plain = (text) => text.replaceAll(/[−–]/gu, "-");
/**
 * A signed whole figure, its sign set apart or not, else null.
 * @type {(text: string) => number|null}
 */
const figure = (text) => (/^(?:[+-] ?)?\d[\d,]*$/u.test(plain(text)) ? Number(plain(text).replaceAll(/[, ]/gu, "")) : null);

/**
 * What each figure's characters stand for in a parsed line, null where they are not that figure.
 * @type {Record<string, (text: string) => unknown>}
 */
const FIGURES = {
  hd: (text) => (/^(?:[½¼¾⅓⅛]|\d+(?:\/\d+)?(?:d\d+)?)(?:[+-]\d+)?\**$/u.test(plain(text)) ? plain(text) : null),
  // A save printed as a bare zero, or a zero and one letter, is a 0th-level person's.
  save: (text) => {
    if (/^0[A-Z]?$/u.test(text)) return { class: "NH", level: 0 };
    return /^[A-Z]{1,2}\d+$/u.test(text) ? { class: text.replaceAll(/\d/gu, ""), level: Number(text.replaceAll(/\D/gu, "")) } : null;
  },
  // An alignment is printed as its word or as its letter.
  al: (text) => String(ALIGNMENT_WORDS.get(printKey(text)) ?? "").at(0) ?? (ALIGNMENT_LETTERS.has(text) ? text : null),
  // Movement keeps its print, the gaits and all; it opens on a figure.
  mv: (text) => (/^\d[^;]*$/u.test(text) ? text : null),
  ac: figure,
  ml: figure,
  xp: figure,
  hp: figure,
  hpList: (text) => (/^\d+(?:, \d+)+$/u.test(text) ? text.split(", ").map(Number) : null),
};

/** The parts of a record that are no single figure. */
const PARTS = new Set(["attacks", "perDay", "repertoire"]);

/**
 * A damage roll: dice with a bonus, or a flat figure. A range from one ("1-6") is the die it is the range of.
 * @type {(text: string) => string|null}
 */
function damage(text) {
  const t = plain(text).replaceAll(/\s+/gu, "").toLowerCase();
  if (/^1-\d+$/u.test(t)) return `1d${t.replace("1-", "")}`;
  return /^(?:\d*d\d+(?:[+-]\d+)?|\d+)$/u.test(t) ? t : null;
}

/**
 * The characters a span holds, else null.
 * @type {(line: string, span: unknown) => string|null}
 */
function sliceOf(line, span) {
  if (!Array.isArray(span) || span.length !== 2 || !span.every(Number.isInteger)) return null;
  const from = Number(span[0]);
  const to = Number(span[1]);
  return from >= 0 && from < to && to <= line.length ? line.slice(from, to) : null;
}

/**
 * A name: whole words, bounded by no letter or figure outside.
 * @type {(line: string, span: Span) => string|null}
 */
function nameAt(line, span) {
  const part = sliceOf(line, span);
  if (part === null) return null;
  if (part !== part.trim() || !/\p{L}/u.test(part) || /[();]/u.test(part)) return null;
  return /[\p{L}\p{N}]/u.test(`${line[span[0] - 1] ?? " "}${line[span[1]] ?? " "}`) ? null : part;
}

/**
 * One attack read at its spans, or null where a part does not hold.
 * @type {(line: string, spans: AttackSpans) => Routine|null}
 */
function routineAt(line, spans) {
  const name = spans.name ? nameAt(line, spans.name) : "";
  const target = spans.throw ? figure(sliceOf(line, spans.throw) ?? "") : null;
  const dmg = spans.dmg ? damage(sliceOf(line, spans.dmg) ?? "") : "";
  if (name === null || dmg === null || (spans.throw && (target === null || !/^ ?\+/u.test(line.slice(spans.throw[1]))))) return null;
  return { text: name, throw: target, dmg };
}

/**
 * What is wrong with an entry line's spans against its printed text, naming the
 * figure and never a word; empty for a sound record.
 * @param {LineSpans} spans
 * @param {string} line the executed line's printed text
 * @returns {string[]}
 */
export function lineProblems(spans, line) {
  const out = [];
  for (const [key, span] of Object.entries(spans)) {
    if (PARTS.has(key)) continue;
    const text = FIGURES[key] ? sliceOf(line, span) : null;
    if (!FIGURES[key]) out.push(`${key} is no figure a line states`);
    else if (text === null || FIGURES[key](text) === null) out.push(`${key} does not hold its figure`);
  }
  if (spans.attacks !== undefined && (!Array.isArray(spans.attacks) || !spans.attacks.length)) out.push("attacks is not a list");
  else for (const [i, attack] of (spans.attacks ?? []).entries()) if (!(attack.name || attack.dmg) || !routineAt(line, attack)) out.push(`attack ${i} does not hold its parts`);
  out.push(...statedSpellsProblems(spans, line));
  if (!Object.keys(spans).length) out.push("the record states nothing");
  return out;
}

/**
 * A parsed line with what its entry states by position laid over it.
 * @param {unknown} entry the cookbook entry
 * @param {string|number} key an occupant's index, or `LINE`
 * @param {unknown} sl the executed statline
 * @param {unknown} id the entry's cookbook id, for its blank note
 * @returns {Statline}
 */
export function statedLine(entry, key, sl, id) {
  const spans = /** @type {{lines?: Record<string, LineSpans>}|undefined} */ (entry)?.lines?.[key];
  const read = /** @type {Statline} */ (sl ?? {});
  if (!spans) return read;
  const line = read.text ?? "";
  const out = { ...read };
  for (const [name, span] of Object.entries(spans)) {
    if (PARTS.has(name)) continue;
    const text = sliceOf(line, span);
    const value = text === null ? null : (FIGURES[name]?.(text) ?? null);
    if (value === null) noteBlank(String(id), `the line's ${name} is not read at its stated position, kept as the line reads`);
    else out[name] = value;
  }
  if (spans.perDay || spans.repertoire) {
    if (statedSpellsProblems(spans, line).length) noteBlank(String(id), "the line's spells are not read at their stated positions, left to its text");
    else out.casts = readStatedSpells(spans, line);
  }
  const routines = (spans.attacks ?? []).map((attack) => routineAt(line, attack));
  if (routines.includes(null)) noteBlank(String(id), "the line's attacks are not read at their stated positions, kept as the line reads");
  else if (routines.length) {
    const first = routines.find((r) => r?.throw != null)?.throw;
    out.atks = /** @type {Routine[]} */ (routines);
    out.atk = { ...read.atk, ...(first == null ? {} : { throw: first }) };
  }
  return out;
}
