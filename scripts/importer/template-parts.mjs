// @ts-check
/**
 * The special components of a creature template: which of its choices prints a
 * component, or only its worth or its name, by the characters of the description
 * the entry states. It reads the Judge's own copy and names no creature.
 */

import { cellText } from "./cell-text.mjs";
import { SPEECH_AXIS } from "./template-speech.mjs";
import { componentItem } from "../monsters/component-item.mjs";
import { SIXTHS_PER_STONE } from "../lib/figure-text.mjs";
import { placedValue } from "../lib/placed-values.mjs";

/** @typedef {[number, number]} Span */
/** @typedef {import("../lib/placed-values.mjs").Place} Place */
/** @typedef {import("../monsters/component-item.mjs").Component} Component */
/** @typedef {{cost: Span, stone?: Span|undefined, part?: Span|undefined}} Worth its price, and its weight's whole stone and fraction of one */
/** @typedef {{name: Span, effects: Span[]}} Named what a component is called and what it serves */
/** @typedef {{[key: string]: Named}} Names */
/**
 * @typedef {object} PartsStatement
 * @property {string} [section] the section of the description the spans count in
 * @property {{axis: string, parts: {[option: string]: (Named & Worth)[]}}} [own] components an option prints whole
 * @property {{axes: [string, string], worth: {[option: string]: Worth}, named: Names}} [joined] the first axis's option prints the worth, the second's the name
 * @property {{axis: string, worth: {[option: string]: Worth & {count?: Place|undefined}}, named: Names}} [rolled] an option prints the worth and how many, and each menu row's section the name
 * @property {{axis: string, grid: string, effects: Span[]}} [award] one component of any option, printed in a grid's row and worth the creature's award; `effects` its places in the row's cell
 */
/** @typedef {{key: string, merge: {details?: {xp?: number}}, items: Record<string, unknown>[], gives?: Record<string, unknown>[]}} Option */
/** @typedef {{by: string[], key: string, merge: {details?: {xp?: number}}, items: Record<string, unknown>[], flags?: Record<string, unknown>}} Cell */
/** @typedef {{key: string, options: Option[]}[]} Axes */
/** @typedef {{gives?: Record<string, unknown>[]}} Row a row of the ability menu */
/** @typedef {{parts?: PartsStatement, menu?: {rows?: {section: string}[]}}} Stated what the entry states of its template */
/** @typedef {{[grid: string]: {rows?: {cells: {[column: string]: unknown}}[]}}} Grids */
/** @typedef {{axes: Axes, cells: Cell[], rows: Row[], sectionText: Map<string, string>, grids: Grids|undefined}} Made */

/** @type {(as: string, span: Span|undefined, text: string) => unknown} */
const valueAt = (as, span, text) => (span ? placedValue({ as, at: span[0], to: span[1] }, text) : undefined);
/** @type {(as: string, span: Span|undefined, text: string) => number} A figure where one stands, else 0. */
const figureAt = (as, span, text) => Number(valueAt(as, span, text) ?? 0);
/** @type {(span: Span, text: string) => string} */
const wordsAt = ([from, to], text) => text.slice(from, to);

/** @type {(worth: Worth, text: string) => {cost: number, weight6: number}} */
const worthAt = ({ cost, stone, part }, text) => ({
  cost: figureAt("int", cost, text),
  weight6: Math.round((figureAt("int", stone, text) + figureAt("fraction", part, text)) * SIXTHS_PER_STONE),
});
/** @type {(named: Named, text: string) => {name: string, effects: string[]}} */
const namedAt = ({ name, effects }, text) => ({ name: wordsAt(name, text), effects: effects.map((span) => wordsAt(span, text)) });
/** @type {(worth: Worth, named: Named, text: string) => Component} */
const partAt = (worth, named, text) => ({ ...namedAt(named, text), ...worthAt(worth, text) });

/** @type {(span: Span, text: string) => boolean} Whether a span takes a whole phrase, or a whole figure whose unit may follow at once. */
const isWhole = ([from, to], text) => {
  const words = text.slice(from, to);
  return words !== "" && words === words.trim() && !/[();•]/u.test(words) && !/[\p{L}\d]/u.test(text.charAt(from - 1)) && !(/\d$/u.test(words) ? /\d/u : /[\p{L}\d]/u).test(text.charAt(to));
};

/**
 * What of a template's `parts` does not read in its description: a message names the option, never a word.
 * @param {PartsStatement} parts
 * @param {string} text the stated section
 * @returns {string[]}
 */
function partsProblems({ own, joined, rolled }, text) {
  /** @type {string[]} */
  const out = [];
  const priced = (/** @type {string} */ key, /** @type {Worth & {count?: Place|undefined}} */ { cost, stone, part, count }) => {
    const spans = [cost, stone, part].filter((span) => span !== undefined);
    const { cost: gp, weight6 } = worthAt({ cost, stone, part }, text);
    if (!gp || !weight6 || spans.some((span) => !isWhole(span, text))) out.push(`${key} prints no worth`);
    if (count && typeof placedValue(count, text) !== "number") out.push(`${key} count is no figure`);
  };
  const called = (/** @type {string} */ key, /** @type {Named} */ { name, effects }) => {
    if (effects.length === 0 || [name, ...effects].some((span) => !isWhole(span, text))) out.push(`${key} names no component`);
  };
  for (const [key, parts] of Object.entries(own?.parts ?? {})) {
    for (const part of parts) {
      priced(key, part);
      called(key, part);
    }
  }
  for (const [key, worth] of Object.entries({ ...joined?.worth, ...rolled?.worth })) priced(key, worth);
  for (const [key, named] of Object.entries({ ...joined?.named, ...rolled?.named })) called(key, named);
  return out;
}

/**
 * Throws what is wrong with a template's `parts`, where anything is.
 * @param {unknown} parts a `PartsStatement`
 * @param {{section?: string, text: string}[]} description its paragraphs, each with the section it stands in
 */
export function proveParts(parts, description) {
  const stated = /** @type {PartsStatement} */ (parts);
  const problems = partsProblems(stated, description.filter(({ section }) => section === stated.section).map(({ text }) => text).join(" "));
  if (problems.length > 0) throw new Error(`parts: ${problems.join("; ")}`);
}

/** @type {(axes: Axes, axis: string) => Option[]} */
const optionsOf = (axes, axis) => axes.find(({ key }) => key === axis)?.options ?? [];

/**
 * A cell for every pair of the two axes, one with no component included: an option that
 * holds nothing of its own is offered only where a cell matches.
 * @param {NonNullable<PartsStatement["joined"]>} joined
 * @param {Axes} axes
 * @param {string} text
 * @returns {Cell[]}
 */
function joinedCells({ axes: by, worth, named }, axes, text) {
  const itemsAt = (/** @type {string} */ first, /** @type {string} */ second) => {
    const spans = worth[first];
    const name = named[second];
    return spans && name ? [componentItem(partAt(spans, name, text))] : [];
  };
  return optionsOf(axes, by[0]).flatMap(({ key }) => optionsOf(axes, by[1]).map((second) => ({ by: [...by], key: `${key}|${second.key}`, merge: {}, items: itemsAt(key, second.key), flags: {} })));
}

/**
 * Leave on each option the worth of an ability's component and how many it allows, and on each ability's
 * row its name: they meet when a creature is made (`applyAbilities`).
 * @param {NonNullable<PartsStatement["rolled"]>} rolled
 * @param {{options: Option[], rows: Row[], sections: string[], text: string}} made `sections` the section of each row
 */
function addRolled({ worth, named }, { options, rows, sections, text }) {
  for (const option of options) {
    const stated = worth[option.key];
    if (stated) option.gives = [...(option.gives ?? []), { field: "partWorth", ...worthAt(stated, text), choose: stated.count ? placedValue(stated.count, text) : 1 }];
  }
  for (const [i, row] of rows.entries()) {
    const part = named[sections[i] ?? ""];
    if (part) row.gives = [...(row.gives ?? []), { field: "part", ...namedAt(part, text) }];
  }
}

/**
 * Add the component worth the creature's award to each cell that settles the award. The page prints no weight for it.
 * @param {NonNullable<PartsStatement["award"]>} award
 * @param {{cells: Cell[], options: Option[], row: {[column: string]: unknown}|undefined}} made
 */
function addAwarded({ axis, effects }, { cells, options, row }) {
  const name = cellText(row?.["name"]);
  if (!name) return;
  for (const { key, merge, items } of cells.filter(({ by }) => by[0] === axis && by[1] === SPEECH_AXIS)) {
    const cost = merge.details?.xp ?? options.find((option) => key.startsWith(`${option.key}|`))?.merge.details?.xp;
    if (cost) items.push(componentItem({ name, cost, weight6: 0, effects: effects.map((span) => wordsAt(span, cellText(row?.["effects"]))) }));
  }
}

/**
 * Add to a template the components its choices print: on the option that prints
 * one whole, on the cell of the two that print it between them, and as `gives`
 * where only the abilities rolled for a creature settle which it has.
 * @param {Stated} stated
 * @param {Made} made
 */
export function addParts({ parts, menu }, { axes, cells, rows, sectionText, grids }) {
  if (!parts) return;
  const { own, joined, rolled, award } = parts;
  const text = sectionText.get(parts.section ?? "") ?? "";
  for (const { key, items } of own ? optionsOf(axes, own.axis) : []) items.push(...(own?.parts[key] ?? []).map((part) => componentItem(partAt(part, part, text))));
  if (joined) cells.push(...joinedCells(joined, axes, text));
  if (rolled) addRolled(rolled, { options: optionsOf(axes, rolled.axis), rows, sections: (menu?.rows ?? []).map(({ section }) => section), text });
  if (award) addAwarded(award, { cells, options: optionsOf(axes, award.axis), row: grids?.[award.grid]?.rows?.[0]?.cells });
}
