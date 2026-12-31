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
 * - `like` is the clause above it whose count it takes, where the page dropped its
 *   own by a misprint, and `errata` the entry of `ERRATA.md` that says so;
 * - `noun` is the words the clause names its kind by, read as the text between
 *   its first and last word (a bracket the span opened closes with it);
 * - `first` is 1 where the noun is printed before the count;
 * - `lists` is the item lists a noun of several names, by their ids, and `each`
 *   is 1 where the count is dealt from every one of them.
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
import { parseDice } from "../../lib/dice-parts.mjs";

/**
 * The books whose treasure-type grids this transform reads: the ones the
 * extraction map states cell by cell (`table-extractions-treasure-cells.mjs`).
 */
export const BOOKS = Object.freeze({ jj: true, tt: true }); // The transform serves these books' grids; the book ids guard it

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

const isFigure = (/** @type {string} */ token) => /^\d/.test(token);
/** @type {(span: unknown) => span is [number, number]} */
const isSpan = (span) => Array.isArray(span) && span.length === 2 && Number.isInteger(span[0]) && Number.isInteger(span[1]);

/**
 * The words a count span reads as: a dice or whole token as it stands, a number word or article as its figure.
 * @param {string} token
 * @returns {string | null}
 */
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
    if (count != null && take(count, `${at} count`) && (count[1] - count[0] !== 1 || countOf(runs[count[0]].token) == null)) problems.push(`${at} count: not one count`);
    if (noun != null && take(noun, `${at} noun`)) {
      for (let i = noun[0]; i < noun[1]; i++) if (isFigure(runs[i].token) || parseDice(runs[i].token)) problems.push(`${at} noun: a figure stands in it`);
    }
    if (noun != null && count != null && isSpan(noun) && isSpan(count)) {
      const first = clause.first === 1;
      if (first ? noun[1] !== count[0] : count[1] !== noun[0]) problems.push(`${at}: the noun and the count are not neighbours in the order stated`);
    }
    if (misliked(cell.read, clause, n)) problems.push(`${at}: likens its count to no clause above it, or names no erratum`);
    if (clause.lists != null && !(noun != null && Array.isArray(clause.lists) && clause.lists.length > 1 && clause.lists.every((id) => typeof id === "string" && id))) problems.push(`${at}: its lists are not two or more ids beside a noun`);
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

/** @typedef {{count?: number[], like?: number, errata?: string}} CountPlaces */

/** @type {(clauses: CountPlaces[], clause: CountPlaces) => number[] | undefined} The count of the clause this one is like. */
const likeCount = (clauses, { like }) => (like === undefined ? undefined : clauses[like]?.count);

/** @type {(clauses: CountPlaces[], clause: CountPlaces, n: number) => boolean} Whether clause `n` is likened to none above it, or without an erratum. */
const misliked = (clauses, clause, n) => clause.like !== undefined && (Boolean(clause.count) || !clause.errata || clause.like >= n || !likeCount(clauses, clause));

/** @type {(clauses: CountPlaces[], clause: CountPlaces, runs: {token: string}[]) => {count: string | null, errata?: string}} */
function countRead(clauses, clause, runs) {
  const at = (clause.count ?? likeCount(clauses, clause))?.[0];
  return { count: at === undefined ? null : countOf(runs[at]?.token ?? ""), ...(clause.errata ? { errata: clause.errata } : {}) };
}

/**
 * The text between the first and last token of a span, a bracket the span opened closing with it.
 * @param {string} text
 * @param {{token: string, from: number, to: number}[]} runs
 * @param {number[]} span
 * @returns {string}
 */
function nounText(text, runs, [from, to]) {
  let end = runs[to - 1].to;
  const opened = (text.slice(runs[from].from, end).match(/[([]/g) ?? []).length - (text.slice(runs[from].from, end).match(/[)\]]/g) ?? []).length;
  for (let k = 0; k < opened && /[)\]]/.test(text[end] ?? ""); k++) end++;
  return text.slice(runs[from].from, end);
}

/**
 * The terms a stored cell prints, each `{chance, count, noun}`: `chance` a
 * whole number or null (a clause without one is thrown for no chance), `count`
 * the dice or figure text or null where the page prints none, `noun` the
 * clause's words as printed or null where the column names it, and `nounFirst`
 * true where the noun is printed before its count. A noun of several lists
 * carries their ids as `lists`, and `each: true` where every one is dealt. `[]` for a cell with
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
    ...countRead(cell.read, clause, runs),
    noun: clause.noun ? nounText(String(text), runs, clause.noun) : null,
    ...(clause.first === 1 ? { nounFirst: true } : {}),
    ...(clause.lists ? { lists: [...clause.lists], ...(clause.each === 1 ? { each: true } : {}) } : {}),
  }));
}

/** The coins a special treasure's worth is printed in. */
const COINS = new Set(["cp", "sp", "ep", "gp", "pp"]);

/** Sixths of a stone, the unit a weight is kept in. */
const SIXTHS = 6;

/**
 * @typedef {{at: number, by?: number, plus?: AmountPlaces}} AmountPlaces a figure, what it is multiplied by, and a further amount
 * @typedef {{n: number, count: AmountPlaces, noun?: {from: number, to: number}, kind?: string, worth?: AmountPlaces, coin?: number,
 *   weight?: {whole?: number, part?: number, over?: number}, items?: boolean, per?: number, perGp?: number, limp?: boolean,
 *   or?: {count: AmountPlaces, kind: string}, cover?: {from: number, to: number}}} SpecialPlaces one special result's places (`table-extractions-treasure-special.mjs`)
 * @typedef {import("../../treasure/hoard-logic.mjs").SpecialTerms} SpecialTerms
 */

const isAmount = (/** @type {string} */ token) => isFigure(token) || parseDice(token) !== null;

/** @type {(amount: AmountPlaces | undefined) => (number | undefined)[]} */
const placesOf = (amount) => (amount ? [amount.at, amount.by, ...placesOf(amount.plus)] : []);

/**
 * What is wrong with the places stated for one special-treasure result; empty
 * when it reads. Every figure in it is stated or covered, so places cut for
 * another printing never read a shifted figure.
 * @param {string} text the stored result
 * @param {SpecialPlaces | null | undefined} stated its entry
 * @returns {string[]}
 */
export function specialProblems(text, stated) {
  const tokens = hoardTokenRuns(text).map((run) => run.token);
  if (!stated || typeof stated !== "object") return ["no place is stated"];
  if (stated.n !== tokens.length) return [`${tokens.length} tokens, not ${stated.n}`];
  const { count, worth, weight, noun, kind, coin, per, perGp, cover, or } = stated;
  const figures = new Set([...placesOf(count), ...placesOf(or?.count), ...placesOf(worth), weight?.whole, weight?.part, weight?.over, per, perGp].filter((i) => i !== undefined));
  const covered = (/** @type {number} */ i) => cover !== undefined && i >= cover.from && i < cover.to;
  return [
    ...(Boolean(kind) === Boolean(noun) ? ["not one of a noun and a kind"] : []),
    ...[...figures].filter((i) => !isAmount(tokens[i] ?? "")).map((i) => `token ${i} is not an amount`),
    ...(coin === undefined || COINS.has(tokens[coin] ?? "") ? [] : [`token ${coin} is not a coin`]),
    ...(noun && !(noun.from < noun.to && noun.to <= tokens.length) ? ["the noun is not a span"] : []),
    ...tokens.flatMap((token, i) => (!isAmount(token) || figures.has(i) || covered(i) ? [] : [`token ${i} is a figure nothing reads`])),
  ];
}

/**
 * The amount stated, as the text `throwAmount` reads.
 * @param {string[]} tokens
 * @param {AmountPlaces} amount
 * @returns {string}
 */
function amountText(tokens, { at, by, plus }) {
  const bracketed = (/** @type {number} */ i) => (/[+-]/u.test(tokens[i] ?? "") ? `(${tokens[i]})` : tokens[i] ?? "");
  const product = by === undefined ? tokens[at] ?? "" : `${bracketed(at)} × ${bracketed(by)}`;
  return plus ? `${product} + ${amountText(tokens, plus)}` : product;
}

/**
 * A weight in sixths of a stone, or its bare figure where it counts items.
 * @param {string[]} tokens
 * @param {{whole?: number, part?: number, over?: number}} weight
 * @param {boolean} [items]
 * @returns {number}
 */
function weightOf(tokens, { whole, part, over }, items) {
  const read = (/** @type {number | undefined} */ i, /** @type {number} */ none) => (i === undefined ? none : Number((tokens[i] ?? "").replaceAll(",", "")));
  return items ? read(whole, 0) : read(whole, 0) * SIXTHS + (read(part, 0) * SIXTHS) / read(over, 1);
}

/**
 * The terms of one special-treasure result (`hoard-logic.mjs`, special bands);
 * null where its places do not read.
 * @param {string} text the stored result
 * @param {SpecialPlaces | null | undefined} stated its entry
 * @returns {SpecialTerms | null}
 */
export function specialTerms(text, stated) {
  if (!stated || specialProblems(text, stated).length > 0) return null;
  const runs = hoardTokenRuns(text);
  const tokens = runs.map((run) => run.token);
  const { kind, noun, worth, coin, weight, items, per, perGp, limp } = stated;
  const count = amountText(tokens, stated.count);
  if (kind || !noun) return { count, kind, ...(stated.or ? { or: { count: amountText(tokens, stated.or.count), kind: stated.or.kind } } : {}) };
  return {
    count,
    noun: nounText(text, runs, [noun.from, noun.to]),
    ...(worth ? { worth: amountText(tokens, worth) } : {}),
    ...(coin === undefined ? {} : { coin: tokens[coin] }),
    ...(weight ? { weight6: weightOf(tokens, weight, items) } : {}),
    ...(per === undefined ? {} : { per: tokens[per] }),
    ...(perGp === undefined ? {} : { perGp: tokens[perGp] }),
    ...(limp ? { limp: true } : {}),
  };
}
