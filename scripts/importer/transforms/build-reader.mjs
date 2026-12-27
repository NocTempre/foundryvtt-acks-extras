// @ts-check
/**
 * A spell build as a book prints it, read against that book's own charts. A
 * build is a run of clauses, each closed by its cost or factor in brackets
 * (JJ pp. 342-363): a clause names a row of the charts by its figure and by the
 * words the two share. The words known here are the names the charts themselves go
 * by: a type's, which a half opens with, and a part's, which only ever refuses a
 * row of another part. A clause that two rows could answer, or none, leaves the whole
 * build unread, and so does one whose rows do not come to its printed total. Pure.
 */
import { tokensOf } from "../arb/tokens.mjs";
import { BUILD_PARTS, priceBuild } from "../../magic/spell-cost.mjs";

/** @typedef {import("../../magic/spell-cost.mjs").BuildPart} BuildPart */
/** @typedef {{text: string, figure: number, times: boolean}} Clause */
/** @typedef {{clauses: Clause[], totals: number[]}} Half a build's one type, with the figures printed after it: its own total, then the build's */
/** @typedef {{id: string, label: string, figure: number | null, times: boolean, piece: string, names?: string[]}} Option a row of a chart (`magic/piece-library.mjs`), with the kinds of creature its piece is for */
/** @typedef {{part: BuildPart, id: string, label: string, figure: number, times: boolean, text: string}} Named a clause with the row it names; `id` is blank where it stands as its own words */
/** @typedef {(school: string, part: BuildPart) => Option[]} Charts */

/** The signs a factor is printed behind. */
const SIGNS = Object.freeze(["×", "x"]);
/** How far a printed total may stand from its product, since a page rounds each step: a share of it, and a little. */
const ROUNDED = Object.freeze({ share: 0.006, least: 0.06 });
/** The most figures that close a build: its last half's total, then its own. */
const CLOSING = 2;
/** How many words a clause shares with a row it does not hold whole, unless one of them is that row's alone in its chart. */
const SHARED = 2;
/** How many of a clause's first words may name the part it is of. */
const OPENING = 2;
/** The part of a clause's words a row has at least, where neither holds the other whole. */
const COVER = 0.4;
/** The letters two forms of one word share at least, and the endings a form is made with. */
const ROOT = 3;
const ENDINGS = Object.freeze(["", "e", "s", "es", "d", "ed", "ing", "y", "ies", "ied", "ness"]);

const isDigit = (/** @type {string} */ ch) => ch >= "0" && ch <= "9";

/**
 * A printed figure as a number, or null for a text that is anything else.
 * @param {string} printed
 */
function numberOf(printed) {
  const plain = printed.replaceAll(",", "").trim();
  return isDigit(plain.charAt(0)) && Number.isFinite(Number(plain)) ? Number(plain) : null;
}

/** The figures of a text that stand as words of their own, in order. */
const figuresIn = (/** @type {string} */ text) => text.split(" ").flatMap((word) => numberOf(word.replaceAll(/[.;,]+$/gu, "")) ?? []);

/**
 * The words of a text as they compare: case and marks dropped, a figure told from the word run into it.
 * @param {string} text
 * @returns {string[]}
 */
export function wordsIn(text) {
  const plain = text.normalize("NFKD").toLowerCase().replaceAll(/(?<=\d),(?=\d)|['’]/gu, "");
  return [...new Set(tokensOf(plain).flatMap((token) => token.text.match(/\d+d\d*|\d+|\p{L}+/gu) ?? []))];
}

/** Whether two words are one in two forms: a root they share, and an ending on either. */
function alike(/** @type {string} */ one, /** @type {string} */ other) {
  if (one === other) return true;
  if (isDigit(one.charAt(0)) || isDigit(other.charAt(0))) return false;
  let root = 0;
  while (root < one.length && one[root] === other[root]) root++;
  return root >= ROOT && ENDINGS.includes(one.slice(root)) && ENDINGS.includes(other.slice(root));
}

/** Whether a word stands among others, in any form of it. */
export const has = (/** @type {string[]} */ words, /** @type {string} */ word) => words.some((one) => alike(one, word));
const within = (/** @type {string[]} */ some, /** @type {string[]} */ all) => some.length > 0 && some.every((word) => has(all, word));

/** Whether two names are one, whatever order each puts its words in. */
export const sameName = (/** @type {string} */ one, /** @type {string} */ other) => {
  const [words, others] = [wordsIn(one), wordsIn(other)];
  return words.length === others.length && within(words, others) && within(others, words);
};

/**
 * What a paragraph opens with, a name and its level in brackets before a colon; null on one that runs on from the last.
 * @param {string} paragraph
 * @returns {{name: string, text: string} | null}
 */
function headed(paragraph) {
  const [head = "", ...rest] = paragraph.split(":");
  const [name = "", level = "", ...more] = head.split("(");
  if (rest.length === 0 || more.length > 0 || !level.trim().endsWith(")") || numberOf(level.replace(")", "")) === null) return null;
  return { name: name.trim(), text: rest.join(":").trim() };
}

/**
 * Each build of a run of paragraphs, by the name it is printed under.
 * @param {string[]} paragraphs in print order
 * @returns {{name: string, text: string}[]}
 */
export function buildsIn(paragraphs) {
  /** @type {{name: string, text: string}[]} */
  const builds = [];
  for (const paragraph of paragraphs) {
    const opened = headed(paragraph);
    const last = builds.at(-1);
    if (opened) builds.push(opened);
    else if (last) last.text += ` ${paragraph}`;
  }
  return builds;
}

/**
 * The next bracket of a text that holds a figure alone, after a multiplication sign where it is a factor.
 * @param {string} text
 * @param {number} from
 * @returns {{at: number, end: number, figure: number, times: boolean} | null}
 */
function closedAt(text, from) {
  for (let at = text.indexOf("(", from); at !== -1; at = text.indexOf("(", at + 1)) {
    const end = text.indexOf(")", at);
    // A bracket that opens inside another leaves the first one open, and nothing after it can be told apart.
    if (end === -1 || text.slice(at + 1, end).includes("(")) return { at, end: text.length, figure: Number.NaN, times: false };
    const inner = text.slice(at + 1, end).trim();
    const signed = SIGNS.includes(inner.charAt(0));
    const figure = numberOf(signed ? inner.slice(1) : inner);
    // A figure under one is a factor, sign or none.
    if (figure !== null) return { at, end: end + 1, figure, times: signed || figure < 1 };
  }
  return null;
}

/**
 * The total of the half before that a clause opens with, as far as a semicolon.
 * @param {string} text
 * @returns {{total: number, rest: string} | null}
 */
function carriedBy(text) {
  const said = text.slice(text.startsWith(";") ? 1 : 0).trim();
  const [head = "", ...rest] = said.split(";");
  const [total, ...more] = figuresIn(head);
  return rest.length === 0 || total === undefined || more.length > 0 || numberOf(head.split(" ").at(-1) ?? "") !== total ? null : { total, rest: rest.join(";").trim() };
}

/**
 * A build's clauses, a half for each total printed.
 * @param {string} text
 * @returns {Half[]}
 */
export function halvesOf(text) {
  /** @type {Half} */
  let half = { clauses: [], totals: [] };
  const halves = [half];
  let from = 0;
  for (let closed = closedAt(text, from); closed; closed = closedAt(text, from)) {
    const said = text.slice(from, closed.at).trim();
    from = closed.end;
    const carried = half.clauses.length > 0 ? carriedBy(said) : null;
    if (carried) {
      half.totals = [carried.total];
      half = { clauses: [], totals: [] };
      halves.push(half);
    }
    half.clauses.push({ text: (carried?.rest ?? said).replace(/^[\s,;]+/u, ""), figure: closed.figure, times: closed.times });
  }
  const [closing = ""] = text.slice(from).split(". ", 1);
  half.totals = figuresIn(closing).slice(0, CLOSING);
  return halves;
}

const PARTS = /** @type {BuildPart[]} */ (Object.keys(BUILD_PARTS));
const near = (/** @type {number} */ one, /** @type {number} */ other) => Math.abs(one - other) <= ROUNDED.least + other * ROUNDED.share;
const digitsOf = (/** @type {string[]} */ words) => words.filter((word) => isDigit(word.charAt(0)));
/** Whether the figures in two texts could be of one thing: either names none, or they share one. */
const agree = (/** @type {string[]} */ one, /** @type {string[]} */ other) => digitsOf(one).length === 0 || digitsOf(other).length === 0 || digitsOf(one).some((figure) => other.includes(figure));

/** Whether a word tells one thing from another: a figure, or more than a joining word. */
const telling = (/** @type {string} */ word) => word.length > ROOT || isDigit(word.charAt(0));

/** @typedef {{part: BuildPart, id: string, option: Option, words: string[], ways: string[][]}} Row a row of a chart, by its words and by those of each way it is put */

/**
 * The rows a clause could name, of those with its figure: those whose words it holds whole, the fullest where one lies
 * within another; else those that hold all of its own; else those whose piece is for a kind it names; else the one that has enough of its words and all another has.
 * @param {string[]} said
 * @param {Row[]} candidates
 * @param {Row[]} chart every row of the type
 * @returns {Row[]}
 */
function namedBy(said, candidates, chart) {
  const held = candidates.filter(({ ways }) => ways.some((words) => within(words, said)));
  const fullest = held.filter((one) => held.every((other) => other === one || !within(one.words, other.words) || other.words.length <= one.words.length));
  if (fullest.length > 0) return fullest;
  const holding = candidates.filter(({ words }) => within(said, words));
  if (holding.length > 0) return holding;
  const kind = candidates.filter(({ option }) => said.some((word) => (option.names ?? []).some((name) => alike(name, word))));
  if (kind.length > 0) return kind;
  const rare = (/** @type {Row} */ { part, id }, /** @type {string} */ word) => chart.every((other) => other.part !== part || other.id === id || !has(other.words, word));
  const shared = candidates.map((row) => ({ row, words: said.filter((word) => telling(word) && has(row.words, word)) })).filter(({ row, words }) => words.length >= SHARED || words.some((word) => rare(row, word)));
  return shared.filter((one) => agree(one.row.words, said) && said.filter((word) => has(one.row.words, word)).length >= said.length * COVER && shared.every((other) => other === one || (within(other.words, one.words) && !within(one.words, other.words)))).map(({ row }) => row);
}

/**
 * The row a clause names.
 * @param {Clause} clause
 * @param {Row[]} chart every row of its type
 * @returns {Named | null}
 */
function rowOf({ text, figure, times }, chart) {
  const said = wordsIn(text);
  const candidates = chart.filter(({ option }) => option.figure === figure && option.times === times);
  // A factor that names a part of a spell in its first words is of that part and no other.
  const part = times ? PARTS.find((one) => one !== "effect" && said.slice(0, OPENING).some((word) => alike(word, one))) : undefined;
  const found = namedBy(said, candidates, chart);
  if (part !== undefined && found.some((row) => row.part !== part)) return null;
  const [only, ...more] = found;
  if (only && more.length === 0) return { part: only.part, id: only.option.id, label: only.option.label, figure, times, text };
  // A factor of one that shares no word with a row prices nothing, and one the clause opens with is a count of its own: both stand as the page words them.
  const counted = text.startsWith("×") && numberOf(text.slice(1).trim().split(" ", 1)[0] ?? "") === figure;
  const shares = candidates.some(({ words }) => words.some((word) => telling(word) && has(said, word)));
  return found.length === 0 && times && ((figure === 1 && !shares) || counted) ? { part: part ?? "target", id: "", label: text, figure, times, text } : null;
}

/** @typedef {{school: string, rows: (Named & {key: string, to: string})[]}} ReadHalf `to` the one effect a factor works on, blank for all of them */

/**
 * The rows of a half, keyed in print order, as they come to a total printed after it: an effect's
 * factor works on every effect of the half or, where only that comes to it, on the one it is printed behind.
 * @param {Named[]} rows
 * @param {(points: number) => boolean} isTotal
 * @returns {{rows: ReadHalf["rows"], comes: number}} a cost of NaN where neither does
 */
function pricedAs(rows, isTotal) {
  for (const alone of [false, true]) {
    let effect = "";
    const keyed = rows.map((row, i) => {
      const key = `${row.part}${i + 1}`;
      if (row.part === "effect" && !row.times) effect = key;
      return { ...row, key, to: alone && row.part === "effect" && row.times ? effect : "" };
    });
    const { effectCost, factors } = priceBuild({ school: "", bonus: null, rows: keyed.map((row) => ({ ...row, piece: "", numbers: "", kind: "" })) }, null);
    const comes = factors.reduce((product, { factor }) => product * factor, effectCost ?? 0);
    if (effectCost !== null && isTotal(comes)) return { rows: keyed, comes };
  }
  return { rows: [], comes: Number.NaN };
}

/** Every row of a type's charts, one for all the choices it offers. */
function chartOf(/** @type {string} */ school, /** @type {Charts} */ charts) {
  const rows = PARTS.flatMap((part) => charts(school, part).map((option) => ({ part, id: option.id.split(".", 1)[0] ?? "", option, words: wordsIn(option.label), ways: option.label.split(" / ").map(wordsIn) })));
  return rows.filter((row, i) => rows.findIndex(({ part, id }) => part === row.part && id === row.id) === i);
}

/**
 * The type a half opens with, before its first comma, and the rest of its first clause; the whole of it where it opens with anything else.
 * @param {string} text
 * @param {readonly string[]} schools
 * @param {boolean} later whether a half stands before it, so a joining word may lead
 */
function typedBy(text, schools, later) {
  const [opening = "", ...rest] = text.split(",");
  const words = wordsIn(opening.split("(", 1)[0] ?? "");
  const school = rest.length > 0 && words.length <= (later ? 2 : 1) ? schools.find((one) => words.at(-1) === one) : undefined;
  return { school, text: school ? rest.join(",").trim() : text };
}

/**
 * A build with the row each clause names.
 * @param {string} text
 * @param {string} school the type whose charts it is printed after
 * @param {{charts: Charts, schools: readonly string[]}} from every type, since a half may name another
 * @returns {{halves: ReadHalf[]} | {unread: string}} or the first clause no one row answers, or the total its rows do not come to
 */
export function readBuild(text, school, { charts, schools }) {
  /** @type {ReadHalf[]} */
  const halves = [];
  let sum = 0;
  for (const { clauses, totals } of halvesOf(text)) {
    const [first, ...others] = clauses;
    if (!first) return { unread: text };
    const typed = typedBy(first.text, schools, halves.length > 0);
    const of = typed.school ?? school;
    const chart = chartOf(of, charts);
    /** @type {Named[]} */
    const rows = [];
    for (const clause of [{ ...first, text: typed.text }, ...others]) {
      const row = rowOf(clause, chart);
      // A clause printed twice in a half is a page read twice.
      if (!row || rows.some((other) => other.text === row.text && other.figure === row.figure)) return { unread: `${clause.text} (${clause.figure})` };
      rows.push(row);
    }
    const before = sum;
    const priced = pricedAs(rows, (points) => totals.length > 0 && totals.every((total, i) => near(i > 0 ? before + points : points, total) || (totals.length === 1 && near(before + points, total))));
    if (Number.isNaN(priced.comes)) return { unread: totals.join(", ") };
    sum += priced.comes;
    halves.push({ school: of, rows: priced.rows });
  }
  return { halves };
}
