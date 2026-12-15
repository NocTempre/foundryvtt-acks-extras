/**
 * Stage 2 transform: the stored cells of the followers pages (the Followers by
 * Class grid, the troop type pages and the companion level sentence;
 * `books/rr/table-extractions-followers.mjs`) to the facts they print. It reads
 * a cell's text and the spans the extraction map carries for it
 * (`table-extractions-followers-cells.mjs`), and nothing else: it opens no
 * book, matches no phrase and guesses no kind, level or die.
 *
 * A cell is cut into the tokens `hoardTokenRuns` cuts it into (a dice
 * expression, a whole figure or a word, every mark between them left out), and
 * a span is `[from, to)` over those tokens. Every token of a cell stands in
 * exactly one span, the ones a clause reads and the `cover` spans that name
 * what is printed and read by nothing, so a printing whose cell has one token
 * more or fewer than the map states leaves a token uncounted and the cell does
 * not read. Each cell kind has a prover (`...Problems`, a list of what does not
 * hold, empty when the cell reads) and a reader that returns null for a cell
 * with problems: nothing is taken from a misplaced span and no partial list
 * stands in.
 *
 * Figures are read by their characters. The words the transform knows are
 * structure the procedure names: the nouns that say a grant is troops or
 * apprentices (`GRANT_NOUNS`) and the words of the loyalty clause
 * (`LOYALTY_WORDS`), looked up by `printKey`. A companion's noun and a
 * heading's class name are References the map states (`sameAs: "label"`, a
 * class row ordinal): the transform proves their shape and `tools/importer`
 * proves their identity on a Judge's copy.
 */
import { byPrintKey } from "../text-spans.mjs";
import { printKey } from "../printed-name.mjs";
import { parseDice } from "../../treasure/hoard-logic.mjs";
import { hoardTokenRuns } from "./hoard-cells.mjs";

/** The books whose followers pages this transform reads: the ones the extraction map states by span (`table-extractions-followers-cells.mjs`). */
export const BOOKS = Object.freeze({ rr: true }); // silo-ok: the transform serves this book's pages; the book id guards it

/** The kind a grant's noun names, by the noun's `printKey`; a noun not here is read only where the map says it names the row's class. */
const GRANT_NOUNS = byPrintKey({ troops: "troops", mercs: "troops", apprentices: "apprentices" });

/** The words of a followers' loyalty-and-morale clause, by `printKey`; the one figure between them is its size. */
const LOYALTY_WORDS = byPrintKey({ followers: true, morale: true, and: true, loyalty: true });

/** The text with its spacing collapsed: the form the spans count tokens over. */
export const cellText = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

const runsOf = (text) => hoardTokenRuns(cellText(text));
const isSpan = (span, n) => Array.isArray(span) && span.length === 2 && Number.isInteger(span[0]) && Number.isInteger(span[1]) && span[0] >= 0 && span[0] < span[1] && span[1] <= n;
const isWhole = (token) => /^\d+(?:,\d{3})*$/.test(token);
const isDice = (token) => parseDice(token)?.sides != null;
const isWord = (token) => !/^\d/.test(token) && !isDice(token);
const allOf = (test, runs, span) => runs.slice(span[0], span[1]).every((run) => test(run.token));
const wholeOf = (token) => Number(token.replaceAll(",", ""));
const coverOf = (entry) => (Array.isArray(entry?.cover) ? entry.cover : null);

/** What is wrong with a set of spans standing over `n` tokens: a span that is none, a token in no span or in two. */
function coverProblems(n, spans) {
  const problems = [];
  const used = new Array(n).fill(0);
  for (const span of spans) {
    if (!isSpan(span, n)) {
      problems.push("a span is not over the cell's tokens");
      continue;
    }
    for (let i = span[0]; i < span[1]; i++) used[i]++;
  }
  used.forEach((count, i) => {
    if (count === 0) problems.push(`token ${i} is in no span`);
    if (count > 1) problems.push(`token ${i} is in ${count} spans`);
  });
  return problems;
}

/**
 * What is wrong with the way a page's rows hold their stated places; empty
 * when they hold. Each row's `spans` says its ordinal (`row`) and how many rows
 * the page states (`of`), and a row says how many tokens its label has when the
 * page states that (`label`). A row dropped, added or moved breaks it.
 * @param {object[]} rows the stored rows, in page order
 * @param {{label?: boolean}} [options] `label`: each row's label token count is stated
 * @returns {string[]}
 */
export function sealProblems(rows, { label = false } = {}) {
  if (!Array.isArray(rows) || !rows.length) return ["no row is read"];
  const problems = [];
  rows.forEach((row, i) => {
    const s = row?.spans;
    if (!s || typeof s !== "object") problems.push(`row ${i + 1}: no spans are stated`);
    else if (s.row !== i + 1 || s.of !== rows.length) problems.push(`row ${i + 1}: stands as row ${s.row} of ${s.of}, the page reads ${rows.length}`);
    else if (label && s.label !== runsOf(row.label).length) problems.push(`row ${i + 1}: its label is not the stated ${s.label} token(s)`);
  });
  return problems;
}

/**
 * What is wrong with a stronghold cell's entry `{name, value, cover}`: the name
 * is words, the value one whole figure.
 * @param {string} text the stored cell
 * @param {object|null|undefined} entry
 * @returns {string[]}
 */
export function strongholdProblems(text, entry) {
  const cover = coverOf(entry);
  if (!entry || typeof entry !== "object" || !cover) return ["no spans are stated"];
  const runs = runsOf(text);
  const problems = coverProblems(runs.length, [entry.name, entry.value, ...cover]);
  if (problems.length) return problems;
  if (entry.value[1] - entry.value[0] !== 1 || !isWhole(runs[entry.value[0]].token)) problems.push("value: not one whole figure");
  if (!allOf(isWord, runs, entry.name)) problems.push("name: a figure stands in it");
  return problems;
}

/**
 * A stronghold cell as `{stronghold, value}`: the text between the name's first
 * and last token, and the figure. Null for a cell with problems.
 * @param {string} text the stored cell
 * @param {object|null|undefined} entry
 * @returns {{stronghold: string, value: number}|null}
 */
export function readStronghold(text, entry) {
  if (strongholdProblems(text, entry).length) return null;
  const runs = runsOf(text);
  return { stronghold: cellText(text).slice(runs[entry.name[0]].from, runs[entry.name[1] - 1].to), value: wholeOf(runs[entry.value[0]].token) };
}

/**
 * What is wrong with a Followers Gained cell's entry `{read, cover}`. Each
 * clause of `read` is `{dice, times?, level, noun, sameAs?}`, in print order: one
 * dice token, an optional one whole-figure multiplier, a level (one whole figure,
 * or two for a range) and a noun of one word. The noun names the kind through
 * `GRANT_NOUNS`; a clause that states `sameAs: "label"` names the row's own
 * class instead, and its noun must be no grant noun.
 * @param {string} text the stored cell
 * @param {object|null|undefined} entry
 * @returns {string[]}
 */
export function grantsProblems(text, entry) {
  const cover = coverOf(entry);
  if (!entry || typeof entry !== "object" || !Array.isArray(entry.read) || !cover) return ["no spans are stated"];
  const runs = runsOf(text);
  const spans = [...cover];
  for (const clause of entry.read) spans.push(clause?.dice, ...(clause?.times ? [clause.times] : []), clause?.level, clause?.noun);
  const problems = coverProblems(runs.length, spans);
  if (problems.length) return problems;
  let last = 0;
  entry.read.forEach((clause, n) => {
    const at = `clause ${n}`;
    if (clause.dice[1] - clause.dice[0] !== 1 || !isDice(runs[clause.dice[0]].token)) problems.push(`${at} dice: not one dice expression`);
    if (clause.times && (clause.times[1] - clause.times[0] !== 1 || !isWhole(runs[clause.times[0]].token))) problems.push(`${at} times: not one whole figure`);
    const width = clause.level[1] - clause.level[0];
    if ((width !== 1 && width !== 2) || !allOf(isWhole, runs, clause.level)) problems.push(`${at} level: not one figure or a range of two`);
    if (clause.noun[1] - clause.noun[0] !== 1 || !isWord(runs[clause.noun[0]].token)) problems.push(`${at} noun: not one word`);
    else {
      const named = GRANT_NOUNS.get(printKey(runs[clause.noun[0]].token));
      if (clause.sameAs != null && clause.sameAs !== "label") problems.push(`${at}: sameAs names no reference`);
      else if (clause.sameAs === "label" ? named : !named) problems.push(`${at} noun: ${clause.sameAs ? "names a grant" : "names no grant"}`);
    }
    const ordered = [clause.dice, clause.times, clause.level, clause.noun].filter(Boolean);
    if (ordered.some((span, i) => span[0] < (i ? ordered[i - 1][1] : last))) problems.push(`${at}: its spans are out of print order`);
    last = clause.noun[1];
  });
  return problems;
}

/**
 * A Followers Gained cell as grants `{kind, formula, level | levelDie}`: the
 * formula is the dice, bracketed where a multiplier follows; a range of two
 * level tokens sets `levelDie`, one sets `level`. Null for a cell with problems.
 * @param {string} text the stored cell
 * @param {object|null|undefined} entry
 * @returns {Array<{kind: string, formula: string, level?: number, levelDie?: boolean}>|null}
 */
export function readGained(text, entry) {
  if (grantsProblems(text, entry).length) return null;
  const runs = runsOf(text);
  return entry.read.map((clause) => {
    const dice = runs[clause.dice[0]].token;
    const kind = clause.sameAs === "label" ? "companions" : GRANT_NOUNS.get(printKey(runs[clause.noun[0]].token));
    const grant = { kind, formula: clause.times ? `(${dice})*${runs[clause.times[0]].token}` : dice };
    if (clause.level[1] - clause.level[0] === 2) grant.levelDie = true;
    else grant.level = wholeOf(runs[clause.level[0]].token);
    return grant;
  });
}

/**
 * What is wrong with a special rules cell's entry `{loyalty?, cover}`. A stated
 * `loyalty` span holds exactly one whole figure and otherwise only the words of
 * the followers' loyalty-and-morale clause (`LOYALTY_WORDS`).
 * @param {string} text the stored cell
 * @param {object|null|undefined} entry
 * @returns {string[]}
 */
export function loyaltyProblems(text, entry) {
  const cover = coverOf(entry);
  if (!entry || typeof entry !== "object" || !cover) return ["no spans are stated"];
  const runs = runsOf(text);
  const problems = coverProblems(runs.length, [...(entry.loyalty ? [entry.loyalty] : []), ...cover]);
  if (problems.length || !entry.loyalty) return problems;
  let figures = 0;
  for (const { token } of runs.slice(entry.loyalty[0], entry.loyalty[1])) {
    if (isWhole(token)) figures++;
    else if (!LOYALTY_WORDS.has(printKey(token))) problems.push("loyalty: a token is neither the figure nor a word of the clause");
  }
  if (figures !== 1) problems.push("loyalty: not exactly one figure");
  return problems;
}

/**
 * Whether a special rules cell carries the followers' loyalty-and-morale clause:
 * true where the entry states it, false where it states none, null for a cell
 * with problems.
 * @param {string} text the stored cell
 * @param {object|null|undefined} entry
 * @returns {boolean|null}
 */
export function readLoyaltyMark(text, entry) {
  return loyaltyProblems(text, entry).length ? null : Boolean(entry.loyalty);
}

/**
 * What is wrong with a band label's entry `{min, max?}`: each a span of one
 * whole figure, and together every token of the label.
 * @param {string} label the stored label
 * @param {object|null|undefined} entry
 * @returns {string[]}
 */
export function bandProblems(label, entry) {
  if (!entry || typeof entry !== "object") return ["no spans are stated"];
  const runs = runsOf(label);
  const spans = [entry.min, ...(entry.max ? [entry.max] : [])];
  const problems = coverProblems(runs.length, spans);
  if (!problems.length && spans.some((span) => span[1] - span[0] !== 1 || !/^\d+$/.test(runs[span[0]].token))) problems.push("a band edge is not one whole figure");
  return problems;
}

/**
 * A band label as `{min, max}`; a lone figure is a one-wide band and a top
 * below its bottom is that many past a hundred. Null for a label with problems.
 * @param {string} label the stored label
 * @param {object|null|undefined} entry
 * @returns {{min: number, max: number}|null}
 */
export function readBand(label, entry) {
  if (bandProblems(label, entry).length) return null;
  const runs = runsOf(label);
  const min = Number(runs[entry.min[0]].token);
  const top = entry.max ? Number(runs[entry.max[0]].token) : min;
  return { min, max: top < min ? top + 100 : top };
}

/**
 * What is wrong with a group heading's entry `{group, names, cover}`: the
 * stated group ordinal, and each name `{at, row}` a span of words standing for
 * the class row of that ordinal.
 * @param {string} text the heading, its label and type cells rejoined
 * @param {object|null|undefined} entry
 * @returns {string[]}
 */
export function headingProblems(text, entry) {
  const cover = coverOf(entry);
  if (!entry || typeof entry !== "object" || !cover || !Array.isArray(entry.names)) return ["no spans are stated"];
  const runs = runsOf(text);
  const problems = coverProblems(runs.length, [...entry.names.map((name) => name?.at), ...cover]);
  if (problems.length) return problems;
  if (!Number.isInteger(entry.group) || entry.group < 1) problems.push("group: not a positive ordinal");
  for (const name of entry.names) {
    if (!allOf(isWord, runs, name.at)) problems.push("a name: a figure stands in it");
    if (!Number.isInteger(name.row) || name.row < 1) problems.push("a name: not a class row ordinal");
  }
  return problems;
}

/**
 * A group heading as `{group, rows}`: the stated ordinal and the class rows its
 * names stand for. Null for a heading with problems.
 * @param {string} text the heading, its label and type cells rejoined
 * @param {object|null|undefined} entry
 * @returns {{group: number, rows: number[]}|null}
 */
export function readHeading(text, entry) {
  return headingProblems(text, entry).length ? null : { group: entry.group, rows: entry.names.map((name) => name.row) };
}

/**
 * What is wrong with the companion window's entry `{bands, cover}`: each band
 * `{min, max?, level}` three whole figures (two where it is one wide), and the
 * bands tile from 1 without a gap.
 * @param {string} text the stored window
 * @param {object|null|undefined} entry
 * @returns {string[]}
 */
export function companionProblems(text, entry) {
  const cover = coverOf(entry);
  if (!entry || typeof entry !== "object" || !cover || !Array.isArray(entry.bands) || !entry.bands.length) return ["no spans are stated"];
  const runs = runsOf(text);
  const figures = entry.bands.flatMap((band) => [band?.min, ...(band?.max ? [band.max] : []), band?.level]);
  const problems = coverProblems(runs.length, [...figures, ...cover]);
  if (problems.length) return problems;
  if (figures.some((span) => span[1] - span[0] !== 1 || !/^\d+$/.test(runs[span[0]].token))) return ["a band figure is not one whole figure"];
  let next = 1;
  for (const band of entry.bands) {
    const min = Number(runs[band.min[0]].token);
    const max = band.max ? Number(runs[band.max[0]].token) : min;
    if (min !== next || max < min) return ["the bands do not run on from 1 without a gap"];
    next = max + 1;
  }
  return problems;
}

/**
 * The companion level bands as `{min, max, level}` rows. Null for a window with
 * problems.
 * @param {string} text the stored window
 * @param {object|null|undefined} entry
 * @returns {Array<{min: number, max: number, level: number}>|null}
 */
export function readCompanionBands(text, entry) {
  if (companionProblems(text, entry).length) return null;
  const runs = runsOf(text);
  return entry.bands.map((band) => {
    const min = Number(runs[band.min[0]].token);
    return { min, max: band.max ? Number(runs[band.max[0]].token) : min, level: Number(runs[band.level[0]].token) };
  });
}
