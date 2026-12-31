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
 * line prints; a caster's `perDay` and `repertoire`, and the proficiencies, `list` and `profs`, as a person's row states
 * them (`person-facts.mjs`), with `classList` and `classProfs` where a write-up lists a class's apart, or `either`, the
 * range of a choice the line prints between lists, which is the Judge's to make. A proficiency no
 * row states is not read, and `unstatedProfs` names the line. A row states a figure only where the line's own reading misses
 * it, and the attacks where that reading makes one blow of several or none. A
 * figure no row states keeps the line's reading. The compiler proves every span
 * (`lineProblems`); at import a span that does not hold its shape is left as the
 * line reads and noted (`noteBlank`).
 */
import { noteBlank } from "../blank-reads.mjs";
import { ALIGNMENT_WORDS, readStatedProfs, readStatedSpells, statedProfsProblems, statedSpellsProblems } from "../text-spans.mjs";
import { printKey } from "../printed-name.mjs";
import { statesFacts } from "./person-facts.mjs";
import { wieldedNamed } from "../../lib/placed-values.mjs";

/** The letters an alignment is abbreviated to: the first of each alignment word. */
const ALIGNMENT_LETTERS = new Set([...ALIGNMENT_WORDS.values()].map((word) => word.at(0)));

/** The `lines` key of an entry's own stat line. */
export const LINE = "line";

/** The creatures and people of a book's cast whose own rows state their line: each is refused without it. */
const STATED = new Set([
  "ax1.npc1", "ax1.npc2", "ax1.npc3", "ax1.npc4", "ax1.npc5", "ax1.npc6", "ax1.npc7", "ax1.npc8", "ax1.npc9", "ax1.npc10", "ax1.npc17",
  "ax1.pc1", "ax1.pc2", "ax1.pc3", "ax1.pc4", "ax1.pc5", "ax1.pc6", "ax1.pc7", "ax1.pc8", "ax2.npc1", "ax2.npc2", "cat.npc1",
  "jj.pc1", "jj.pc2", "jj.pc3", "jj.pc4", "jj.pc5", "jj.pc6", "jj.pc7", "jj.pc8", "jj.pc9", "jj.pc10", "jj.pc11", "jj.pc12", "jj.pc13", "jj.pc14",
  "jj.pc15", "jj.pc16", "jj.pc17", "jj.pc18", "jj.pc19", "jj.pc20", "jj.pc21", "jj.pc22", "jj.pc23", "jj.pc24", "jj.pc25", "jj.pc26", "jj.pc27",
  "oys.npc1", "oys.npc3", "oys.npc5", "oys.npc9", "oys.npc10", "oys.npc13", "oys.npc21",
  "ax3.npc12", "ax3.npc111", "ax3.npc112", "ax3.npc113", "ax3.npc114", "ax3.npc115", "ax3.npc116", "ax3.npc117", "ax3.npc118", "ax3.npc119", "ax3.npc123",
  "ax4.npc8", "ax4.npc9", "ax4.npc10", "ax4.npc11", "ax4.npc12", "ax4.npc13", "ax4.npc14",
  "ax5.npc11", "ax5.npc12", "ax5.npc13", "ax5.npc14", "ax5.npc15", "ax5.npc16", "ax5.npc17", "ax5.npc18", "ax5.npc19", "ax5.npc20",
  "jj.scenario4-npc4", "jj.scenario5-npc3", "jj.scenario7-npc1", "jj.scenario9-npc1", "jj.scenario9-npc2",
  "ax5.npc21", "ax5.npc22", "ax5.npc23", "ax5.npc24", "ax5.npc25", "ax5.npc26", "ax5.npc27", "ax5.npc28", "ax5.npc29", "ax5.npc30"]);

/** The people a book describes and gives no stat line: nothing of theirs is read as one. */
const UNLINED = new Set(["oys.npc22", "oys.npc23", "oys.npc24", "oys.npc25", "oys.npc26", "oys.npc27", "oys.npc28", "oys.npc29", "oys.npc30", "oys.npc31", "oys.npc32",
  "oys.npc33", "oys.npc34", "oys.npc35", "oys.npc36", "oys.npc37", "oys.npc38", "oys.npc39", "oys.npc40", "oys.npc41", "oys.npc42", "oys.npc43"]);

/** @type {(id: string) => boolean} */
export const unlined = (id) => UNLINED.has(id);

/** @type {(id: string, entry: {lines?: object}) => boolean} */
export const lineOwed = (id, { lines }) => STATED.has(id) && !lines;

/** @typedef {[number, number]} Span */
/** @typedef {{name?: Span, throw?: Span, dmg?: Span, both?: Span, weapon?: true, mod?: Span}} AttackSpans `both` a weapon's damage in both hands, `weapon` an attack that deals whatever is wielded, `mod` the figure it adds */
/** @typedef {import("../text-spans.mjs").SpellSpans} SpellSpans */
/** @typedef {{perDay: Record<string, number>, repertoire: Array<{level: number, names: string[]}>}} Spells */
/** @typedef {import("../text-spans.mjs").ProfSpans} ProfSpans */
/** @typedef {SpellSpans & {attacks?: AttackSpans[], list?: Span, profs?: ProfSpans[], classList?: Span, classProfs?: ProfSpans[], either?: Span, [figure: string]: Span|object[]|undefined}} LineSpans */
/** @typedef {{text: string, throw: number|null, dmg: string, both?: string, mod?: number}} Routine */
/** @typedef {{text?: string, atk?: {count?: string, text?: string, throw?: number}, atks?: Routine[], casts?: Spells, proficiencies?: string[], classProficiencies?: string[], [figure: string]: unknown}} Statline */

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
  al: (text) => ALIGNMENT_WORDS.get(printKey(text))?.at(0) ?? (ALIGNMENT_LETTERS.has(text) ? text : null),
  // Movement keeps its print, the gaits and all; it opens on a figure.
  mv: (text) => (/^\d[^;]*$/u.test(text) ? text : null),
  ac: figure,
  ml: figure,
  xp: figure,
  hp: figure,
  hpList: (text) => (/^\d+(?:, \d+)+$/u.test(text) ? text.split(", ").map(Number) : null),
};

/** The parts of a record that are no single figure. */
const PARTS = new Set(["attacks", "perDay", "repertoire", "list", "profs", "classList", "classProfs", "either"]);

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
  const own = spans.weapon ? wieldedNamed("weapon") : "";
  const dmg = spans.dmg ? damage(sliceOf(line, spans.dmg) ?? "") : own;
  const mod = spans.mod ? figure(sliceOf(line, spans.mod) ?? "") : 0;
  const both = spans.both ? damage(sliceOf(line, spans.both) ?? "") : "";
  if (name === null || dmg === null || both === null || mod === null || (spans.throw && (target === null || !/^ ?\+/u.test(line.slice(spans.throw[1]))))) return null;
  return { text: name, throw: target, dmg, ...(both ? { both } : {}), ...(mod ? { mod } : {}) };
}

/** Whether a record that states a choice holds one: words of the line, and no list beside them. */
const isChoice = (/** @type {string} */ line, /** @type {LineSpans} */ spans) => !profLists(spans).length && Boolean(sliceOf(line, spans.either)?.trim());

/** @type {(attack: AttackSpans, line: string) => boolean} Whether an attack holds what it states: a name or a damage, one kind of damage, both hands' beside one's, a figure only on a weapon's. */
const holds = (attack, line) => Boolean(attack.name ?? attack.dmg) && !(attack.dmg && attack.weapon) && !(attack.both && !attack.dmg) && !(attack.mod && !attack.weapon) && routineAt(line, attack) !== null;

/** @type {(attacks: AttackSpans[], line: string) => string[]} What is wrong with a record's attacks. */
const attackProblems = (attacks, line) => (Array.isArray(attacks) && attacks.length
  ? attacks.flatMap((attack, i) => (holds(attack, line) ? [] : [`attack ${i} does not hold its parts`]))
  : ["attacks is not a list"]);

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
  if (spans.attacks !== undefined) out.push(...attackProblems(spans.attacks, line));
  out.push(...statedSpellsProblems(spans, line));
  for (const list of profLists(spans)) out.push(...statedProfsProblems(list, line));
  if (spans.either && !isChoice(line, spans)) out.push("either does not hold a choice");
  if (!Object.keys(spans).length) out.push("the record states nothing");
  return out;
}

/**
 * The proficiency lists a record states, each under the line's own name for it.
 * @type {(spans: LineSpans) => {as: "proficiencies"|"classProficiencies", list?: Span|undefined, profs?: ProfSpans[]|undefined}[]}
 */
const profLists = ({ list, profs, classList, classProfs }) => [
  ...(list || profs ? [{ as: /** @type {const} */ ("proficiencies"), list, profs }] : []),
  ...(classList || classProfs ? [{ as: /** @type {const} */ ("classProficiencies"), list: classList, profs: classProfs }] : []),
];

/**
 * What an entry states of one of its lines, empty where it states nothing.
 * @type {(entry: unknown, key: string|number) => LineSpans}
 */
const recordOf = (entry, key) => /** @type {{lines?: Record<string, LineSpans>}|undefined} */ (entry)?.lines?.[key] ?? {};

/** Whether a line prints proficiencies. */
const printsProfs = (/** @type {Statline} */ sl) => [...(sl.proficiencies ?? []), ...(sl.classProficiencies ?? [])].length > 0;

/**
 * The keys of an entry's stat lines that print proficiencies no row states: an import leaves each one's out.
 * @param {string} id
 * @param {{lines?: Record<string, LineSpans>, facts?: unknown}} entry
 * @param {{statline?: Statline|null, occupants?: Record<string, unknown>}} fields the entry's executed fields
 * @returns {string[]}
 */
export function unstatedProfs(id, entry, { statline, occupants = {} }) {
  const own = statline && !statesFacts(id, entry.facts) ? [{ key: LINE, sl: statline }] : [];
  const held = Object.entries(occupants).filter(([part]) => part.endsWith(".stats")).map(([part, sl]) => ({ key: part.replace(/\.stats$/u, ""), sl: /** @type {Statline|null} */ (sl) }));
  return [...own, ...held].flatMap(({ key, sl }) => {
    const spans = recordOf(entry, key);
    return sl && printsProfs(sl) && !profLists(spans).length && !spans.either ? [key] : [];
  });
}

/**
 * The proficiencies of a line, from its record alone: a list that does not hold, or that no row states, is blank and noted.
 * @param {Statline} read
 * @param {LineSpans} spans
 * @param {string} id
 * @param {boolean} elsewhere whether the person's facts state them
 * @returns {{proficiencies?: string[], classProficiencies?: string[]}}
 */
function statedProfs(read, spans, id, elsewhere) {
  /** @type {{proficiencies?: string[], classProficiencies?: string[]}} */
  const out = {};
  const lists = profLists(spans);
  for (const { as, ...row } of lists) out[as] = readStatedProfs(row, read.text ?? "") ?? [];
  if (!elsewhere && printsProfs(read) && (!lists.length || lists.some(({ as }) => !out[as]?.length))) noteBlank(id, spans.either ? "the line prints a choice of proficiencies, left to its text" : "the line's proficiencies are not read at their stated positions, left to its text");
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
  const spans = recordOf(entry, key);
  const read = /** @type {Statline} */ (sl ?? {});
  const line = read.text ?? "";
  const { proficiencies: _general, classProficiencies: _class, ...rest } = read;
  /** @type {Statline} */
  const out = { ...rest, ...statedProfs(read, spans, String(id), key === LINE && statesFacts(id, /** @type {{facts?: unknown}|undefined} */ (entry)?.facts)) };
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

/**
 * The line a creature is made from (`statedLine`). One whose damage lists several attacks its entry does not state is noted: only the first is made.
 * @type {typeof statedLine}
 */
export function creatureLine(entry, key, sl, id) {
  const out = statedLine(entry, key, sl, id);
  const { atks, dmg } = out;
  if (!atks && typeof dmg === "string" && /\d *\/ *\d/u.test(dmg)) noteBlank(String(id), "the line lists several attacks and states none by position, only the first is made");
  return out;
}
