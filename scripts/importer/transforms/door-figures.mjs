// @ts-check
/**
 * Stage 2 transform: the figures of a kind of door a book describes, read at the
 * positions its row states (`statedDoor`) over its description's text. `force`
 * spans the penalty to force it, `single` and `double` how many may help at one
 * leaf and at two, `open` the chance in a hundred that it stands open. `alone`
 * says nobody may help, `adds` that each helper adds their own Strength, and
 * `grid` names the row of the door grid (RR p. 266) whose battering it takes.
 */
import { amountOf } from "../text-spans.mjs";

/** @typedef {[number, number]} Span */
/** @typedef {{force?: Span, single?: Span, double?: Span, open?: Span, alone?: true, adds?: true, grid?: number}} StatedDoor */
/** @typedef {{count: number, unit: string, tool: string}|null} Batter */

const SPANS = Object.freeze(/** @type {const} */ (["force", "single", "double", "open"]));
const KEYS = Object.freeze([...SPANS, "alone", "adds", "grid"]);

/**
 * A whole figure at a span, or null.
 * @param {string} text
 * @param {Span|undefined} span
 */
function wholeAt(text, span) {
  const n = /** @type {number|null} */ (span ? amountOf(text, span) : null);
  return Number.isInteger(n) ? n : null;
}

/**
 * What is wrong with a row's `statedDoor` over its text, naming the figure and never a word.
 * @param {StatedDoor} stated
 * @param {string} text
 * @returns {string[]}
 */
export function doorFiguresProblems(stated, text) {
  return [
    ...Object.keys(stated).filter((key) => !KEYS.includes(key)).map((key) => `unknown key "${key}"`),
    ...SPANS.filter((key) => stated[key] && wholeAt(text, stated[key]) === null).map((key) => `${key} holds no whole figure`),
    ...(stated.alone && (stated.single || stated.double) ? ["alone goes with no helpers"] : []),
  ];
}

/**
 * The figures a door item takes; one that does not read is left blank.
 * @param {StatedDoor} stated
 * @param {string} text
 * @param {(ordinal: number) => Batter} batterOfRow
 * @returns {object}
 */
export function doorFigures(stated, text, batterOfRow) {
  const { force, single, double, open, alone, adds, grid } = stated;
  return {
    forceMod: -(wholeAt(text, force) ?? 0) || 0,
    helpers: { single: alone ? 0 : wholeAt(text, single), double: alone ? 0 : wholeAt(text, double) },
    helpersAdd: adds === true,
    openChance: wholeAt(text, open),
    ...(grid && { batter: batterOfRow(grid) ?? undefined }),
  };
}
