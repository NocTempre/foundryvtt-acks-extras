// @ts-check
/**
 * Stage 2 transform: who each row of an encounter table brings, from the row's
 * executed text and what its entry states by position (`brings`, by the row's
 * section). A row states its people as a place's prose does (`textOccupants`),
 * and beside them a die the page throws for who else it is, with the
 * people of each of its outcomes. It opens no book and matches no word.
 */
import { formulaBounds } from "../../lib/dice-bounds.mjs";
import { joinContinuation } from "../executor.mjs";
import { amountOf, countRoll, spanText } from "../text-spans.mjs";
import { textOccupants } from "./place-occupants.mjs";

/** @typedef {[number, number]} Span */
/** @typedef {import("./place-occupants.mjs").TextOccupantRow & {times?: Span, uncounted?: true, counted?: true}} BroughtRow `times`: the count is so many to each of these; `uncounted`: the page gives no number; `counted`: it stands in the row's own column of numbers */
/** @typedef {import("./place-occupants.mjs").TextOccupant} Brought */
/** @typedef {{on: Span, who: BroughtRow[]}} OutcomeRow */
/** @typedef {{who?: BroughtRow[], die?: Span, outcomes?: OutcomeRow[]}} RowPeople */
/** @typedef {{from: number, to: number, people: Brought[]}} Outcome */
/** @typedef {{people: Brought[], formula: string, outcomes: Outcome[], problems: string[]}} RowBrings `formula` is "" for a row that throws no die */

/**
 * The people of a stated list, a count to each of so many multiplied out.
 * @param {BroughtRow[]} rows
 * @param {string} text
 * @param {string} cell the row's cell in the column of numbers
 * @returns {{people: Brought[], problems: string[]}}
 */
function peopleOf(rows, text, cell) {
  const { occupants, problems } = textOccupants(rows, text);
  if (problems.length > 0) return { people: occupants, problems };
  const people = occupants.map((one, i) => {
    const { times, uncounted, counted } = rows[i] ?? {};
    if (uncounted) return { ...one, quantity: null };
    if (counted) {
      if (!cell) problems.push(`occupant ${i} has no number in its column`);
      return { ...one, quantity: null, formula: cell };
    }
    if (!times) return one;
    const each = countRoll(text, times[0], times[1]) ?? amountOf(text, times);
    if (!each) problems.push(`occupant ${i} holds no count it is multiplied by`);
    return { ...one, quantity: null, formula: `(${each})*${one.formula || one.quantity}` };
  });
  return { people, problems };
}

/**
 * A table's rows as HTML by section: the paragraphs of a row that wrapped columns joined in
 * order, and a detail (the row's explanation printed elsewhere on the page) as a paragraph under it.
 * @param {{section?: string, detail?: boolean, text: string}[]} rows
 * @returns {Map<string, string>}
 */
export function rowTexts(rows) {
  /** @type {Map<string, string>} */
  const texts = new Map();
  for (const { section = "", detail = false, text } of rows) {
    const prev = texts.get(section);
    if (detail) texts.set(section, `${prev ?? ""}<p>${text}</p>`);
    else texts.set(section, prev === undefined ? text : joinContinuation(prev, text));
  }
  return texts;
}

/**
 * The faces an outcome is printed for ("4-6", "10").
 * @param {string} text
 * @param {Span} at
 * @returns {{from: number, to: number}|null}
 */
function facesAt(text, at) {
  const printed = spanText(text, at) ?? "";
  const dash = Array.from(printed).findIndex((mark) => mark === "-" || mark === "–");
  const from = amountOf(text, dash === -1 ? at : [at[0], at[0] + dash]);
  const to = dash === -1 ? from : amountOf(text, [at[0] + dash + 1, at[1]]);
  return from && to && Number.isInteger(from) && Number.isInteger(to) && from <= to ? { from, to } : null;
}

/**
 * The faces of a throw no outcome claims, as outcomes that bring nobody: a table with no row for a face is thrown on again.
 * @param {string} formula
 * @param {Outcome[]} outcomes in the order of their faces
 * @returns {Outcome[]}
 */
function wholeThrow(formula, outcomes) {
  const faces = formulaBounds(formula);
  if (!faces) return outcomes;
  /** @type {Outcome[]} */
  const whole = [];
  let next = faces.min;
  for (const outcome of [...outcomes, { from: faces.max + 1, to: 0, people: null }]) {
    if (outcome.from > next) whole.push({ from: next, to: outcome.from - 1, people: [] });
    if (outcome.people) whole.push(outcome);
    next = outcome.to + 1;
  }
  return whole;
}

/**
 * Who a row brings. An outcome whose faces overlap the one before starts after it, so a throw always names one.
 * @param {RowPeople} stated
 * @param {string} text the row's text
 * @param {string} [cell] what the table's column of numbers holds for the row
 * @returns {RowBrings}
 */
export function rowBrings({ who = [], die, outcomes = [] }, text, cell = "") {
  const { people, problems } = peopleOf(who, text, cell);
  const formula = (die ? countRoll(text, die[0], die[1]) : null) ?? "";
  if (outcomes.length > 0 && !formula) problems.push("its outcomes stand on no die");
  /** @type {Outcome[]} */
  const read = [];
  for (const [i, outcome] of outcomes.entries()) {
    const faces = facesAt(text, outcome.on);
    const from = Math.max(faces?.from ?? 0, (read.at(-1)?.to ?? 0) + 1);
    const one = peopleOf(outcome.who, text, cell);
    problems.push(...one.problems.map((problem) => `outcome ${i}: ${problem}`));
    if (faces && from <= faces.to) read.push({ from, to: faces.to, people: one.people });
    else problems.push(`outcome ${i} holds no faces`);
  }
  return { people, formula, outcomes: read.length > 0 ? wholeThrow(formula, read) : [], problems };
}

/**
 * What is wrong with what a table's entry states of its rows, against the text each reads.
 * @param {Record<string, RowPeople>} brings
 * @param {Map<string, string>} texts each row's text, by section
 * @param {Record<string, string>} [counts] each row's cell in the column of numbers, by section
 * @returns {string[]}
 */
export const bringsProblems = (brings, texts, counts = {}) => Object.entries(brings).flatMap(([section, stated]) => {
  const text = texts.get(section);
  return text === undefined ? [`${section} is no row`] : rowBrings(stated, text, counts[section]).problems.map((problem) => `${section}: ${problem}`);
});
