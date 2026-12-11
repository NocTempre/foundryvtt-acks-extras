/**
 * Stage 2 transform: a stored cell of a treasure-type grid (the Judges Journal
 * and the Treasure Tome, `table-extractions-treasure.mjs`) to the typed terms
 * it prints. It reads the page's cell text and the spans the extraction map
 * carries for it, and nothing else: it opens no book, matches no phrase and
 * guesses no count.
 *
 * A cell's text is cut into tokens (`hoardTokenRuns`): a dice expression or a
 * whole figure (a percentage keeps its sign), or a word, with every mark
 * between them left out, so a span is the same tokens under any punctuation. A
 * span is `[from, to)` over those tokens. A cell is stated as `{read, cover}`:
 * `read` lists its clauses and each clause names the tokens its facts stand
 * at, `{chance, count, noun, first}`:
 *
 * - `chance` is one percentage token, 0 to 100;
 * - `count` is one dice or whole-figure token, or one number word or article
 *   (`COUNT_WORDS`, `ARTICLE_COUNTS`) that says one; a clause whose page prints
 *   no count states none, and its count stays blank until a Judge gives it;
 * - `noun` is the words the clause names its kind by, read as the text between
 *   its first and last word (a bracket the span opened closes with it);
 * - `first` is 1 where the noun is printed before the count.
 *
 * `cover` lists the spans a cell prints but no clause reads (a bracketed
 * average, the words of a clause that never fires). Every token stands in
 * exactly one span, so a span cut for another printing leaves a token
 * uncounted and the cell does not read.
 *
 * A cell whose spans do not read as their kinds has problems
 * (`hoardCellProblems`) and `hoardTerms` returns null for it: no count, chance
 * or noun is taken from a misplaced span, and no partial list stands in.
 * `tools/importer/check-treasure-tables.mjs` holds each printing to the same
 * proof, so a Judge's printing that differs falls to no terms at import and
 * never to a shifted figure.
 */
import { COUNT_WORDS, byPrintKey } from "../text-spans.mjs";
import { printKey } from "../printed-name.mjs";
import { parseDice } from "../../treasure/hoard-logic.mjs";

/** Dice, whole figures (with a percentage sign) and words; every mark between them is dropped. */
const TOKEN = /\d*d\d+(?:[+-]\d+)?|\d+(?:,\d{3})*(?:\.\d+)?%?|\p{L}[\p{L}’']*(?:-\p{L}+)*/gu;

/** The articles that say a clause names one, by `printKey` to the count text. */
const ARTICLE_COUNTS = byPrintKey({ a: "1", an: "1" });

/**
 * A cell's tokens, in order, each with where it stands in the text.
 * @param {string} text the stored cell
 * @returns {{token: string, from: number, to: number}[]}
 */
export function hoardTokenRuns(text) {
  return [...String(text ?? "").matchAll(TOKEN)].map((m) => ({ token: m[0], from: m.index, to: m.index + m[0].length }));
}

const isFigure = (token) => /^\d/.test(token);
const isSpan = (span) => Array.isArray(span) && span.length === 2 && Number.isInteger(span[0]) && Number.isInteger(span[1]);

/** The words a count span reads as: a dice or whole token as it stands, a number word or article as its figure. */
function countOf(token) {
  if (parseDice(token)) return token;
  const key = printKey(token);
  if (COUNT_WORDS.has(key)) return String(COUNT_WORDS.get(key));
  return ARTICLE_COUNTS.get(key) ?? null;
}

/**
 * What is wrong with a cell's stated spans, by position; empty when the cell
 * reads. A cell with no tokens needs no spans.
 * @param {string} text the stored cell
 * @param {{read?: object[], cover?: number[][]}|null|undefined} cell the cell's entry
 * @returns {string[]}
 */
export function hoardCellProblems(text, cell) {
  const runs = hoardTokenRuns(text);
  if (!runs.length) return cell && (cell.read?.length || cell.cover?.length) ? ["spans for a cell with no tokens"] : [];
  if (!cell || typeof cell !== "object" || !Array.isArray(cell.read) || !cell.read.length) return ["no clause is stated"];
  const problems = [];
  const used = new Array(runs.length).fill(0);
  const take = (span, what) => {
    if (!isSpan(span) || span[0] < 0 || span[1] > runs.length || span[0] >= span[1]) { problems.push(`${what}: not a span of the cell's ${runs.length} tokens`); return false; }
    for (let i = span[0]; i < span[1]; i++) used[i]++;
    return true;
  };
  let last = 0;
  cell.read.forEach((clause, n) => {
    const at = `clause ${n}`;
    if (!clause || typeof clause !== "object") { problems.push(`${at}: not a clause`); return; }
    const { chance, count, noun } = clause;
    if (chance == null && count == null && noun == null) problems.push(`${at}: states nothing`);
    if (chance != null && take(chance, `${at} chance`)) {
      const t = runs[chance[0]].token;
      if (chance[1] - chance[0] !== 1 || !/^\d{1,3}%$/.test(t) || Number.parseInt(t, 10) > 100) problems.push(`${at} chance: not one percentage`);
    }
    if (count != null && take(count, `${at} count`)) {
      if (count[1] - count[0] !== 1 || countOf(runs[count[0]].token) == null) problems.push(`${at} count: not one count`);
    }
    if (noun != null && take(noun, `${at} noun`)) {
      for (let i = noun[0]; i < noun[1]; i++) if (isFigure(runs[i].token) || parseDice(runs[i].token)) problems.push(`${at} noun: a figure stands in it`);
    }
    if (noun != null && count != null && isSpan(noun) && isSpan(count)) {
      const first = clause.first === 1;
      if (first ? noun[1] !== count[0] : count[1] !== noun[0]) problems.push(`${at}: the noun and the count are not neighbours in the order stated`);
    }
    const start = Math.min(...[chance, count, noun].filter(isSpan).map((s) => s[0]));
    if (Number.isFinite(start)) {
      if (start < last) problems.push(`${at}: stands before the clause above it`);
      last = Math.max(last, ...[chance, count, noun].filter(isSpan).map((s) => s[1]));
    }
  });
  for (const [n, span] of (cell.cover ?? []).entries()) take(span, `cover ${n}`);
  used.forEach((n, i) => {
    if (n === 0) problems.push(`token ${i} is in no span`);
    if (n > 1) problems.push(`token ${i} is in ${n} spans`);
  });
  return problems;
}

/** The text between the first and last token of a span, a bracket the span opened closing with it. */
function nounText(text, runs, [from, to]) {
  let end = runs[to - 1].to;
  const opened = (text.slice(runs[from].from, end).match(/[([]/g) ?? []).length - (text.slice(runs[from].from, end).match(/[)\]]/g) ?? []).length;
  for (let k = 0; k < opened && /[)\]]/.test(text[end] ?? ""); k++) end++;
  return text.slice(runs[from].from, end);
}

/**
 * A raw treasure-type grid split into its cells and the spans it carries: the
 * grid with each row's `spans` taken off, and those spans by letter.
 * @param {object|null|undefined} raw the raw grid, by letter
 * @returns {{cells: object, stated: object}}
 */
export function splitStated(raw) {
  const cells = {};
  const stated = {};
  for (const [letter, row] of Object.entries(raw ?? {})) {
    if (!row || typeof row !== "object") continue;
    const { spans, ...rest } = row;
    cells[letter] = rest;
    if (spans) stated[letter] = spans;
  }
  return { cells, stated };
}

/**
 * An assembled treasure-type table with each row's `terms`: by column, the
 * clauses the row's text prints (`hoardTerms`) through the spans stated for
 * its letter, a column whose cell those spans do not read left out.
 * @param {object} table the assembled rows, by letter
 * @param {object} stated the spans by letter (`splitStated`)
 */
export function withTerms(table, stated) {
  return Object.fromEntries(Object.entries(table).map(([letter, row]) => {
    const terms = {};
    for (const [column, text] of Object.entries(row)) {
      if (column === "category" || column === "avgValue") continue;
      const read = hoardTerms(text ?? "", stated?.[letter]?.[column]);
      if (read) terms[column] = read;
    }
    return [letter, { ...row, terms }];
  }));
}

/**
 * The terms a stored cell prints, each `{chance, count, noun}`: `chance` a
 * whole number or null (a clause without one is thrown for no chance), `count`
 * the dice or figure text or null where the page prints none, `noun` the
 * clause's words as printed or null where the column names it, and `nounFirst`
 * true where the noun is printed before its count. `[]` for a cell with
 * nothing in it. Null for a cell whose spans do not read.
 * @param {string} text the stored cell
 * @param {{read?: object[], cover?: number[][]}|null|undefined} cell the cell's entry
 * @returns {object[]|null}
 */
export function hoardTerms(text, cell) {
  if (hoardCellProblems(text, cell).length) return null;
  const runs = hoardTokenRuns(text);
  if (!runs.length) return [];
  return cell.read.map((clause) => ({
    chance: clause.chance ? Number.parseInt(runs[clause.chance[0]].token, 10) : null,
    count: clause.count ? countOf(runs[clause.count[0]].token) : null,
    noun: clause.noun ? nounText(String(text), runs, clause.noun) : null,
    ...(clause.first === 1 ? { nounFirst: true } : {}),
  }));
}
