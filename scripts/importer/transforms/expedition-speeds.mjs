// @ts-check
/**
 * Stage 2 transform: the miles a day a creature's expedition speed cell prints,
 * and the mode of movement of each. An entry whose cell names modes states them
 * (`expeditionCells`): the characters of each figure and the modes it is for. A
 * cell stated nowhere prints one speed for no mode, its first whole figure.
 */
import { cellText } from "../cell-text.mjs";
import { MOVEMENT_TYPES } from "../../monsters/config.mjs";

/** @typedef {{miles: [number, number], modes: string[]}} Figure the characters of one figure, and the movement modes it is for */
/** @typedef {{overland: number|null, byMode: {[mode: string]: number}}} Expedition `overland` the figure for the land, or the first where none is for it */

/**
 * What a statement reads from its cell, and what is wrong with it: a message names the figure's place, never a word.
 * @param {Figure[]} statement
 * @param {unknown} cell
 * @returns {{expedition: Expedition, problems: string[]}}
 */
function readExpedition(statement, cell) {
  const text = cellText(cell);
  /** @type {string[]} */
  const problems = [];
  const figures = statement.flatMap(({ miles: [from, to], modes }, place) => {
    const whole = /^\d+$/u.test(text.slice(from, to)) && !/\d/u.test(text[from - 1] ?? "") && !/[\dd]/u.test(text[to] ?? "");
    if (!whole) problems.push(`figure ${place} is no whole figure of the cell`);
    if (!modes.length || modes.some((mode) => !Object.hasOwn(MOVEMENT_TYPES, mode))) problems.push(`figure ${place} names no mode of movement`);
    return modes.map((mode) => ({ mode, miles: Number(text.slice(from, to)) }));
  });
  const byMode = Object.fromEntries(figures.map(({ mode, miles }) => [mode, miles]));
  return { expedition: { overland: byMode["land"] ?? figures[0]?.miles ?? null, byMode }, problems };
}

/**
 * An entry's statement of its expedition cell, proven: throws what is wrong with it, where anything is.
 * @param {unknown} statement
 * @param {unknown} cell
 * @returns {Figure[]}
 */
export function proveExpedition(statement, cell) {
  const figures = /** @type {Figure[]} */ (statement);
  const { problems } = readExpedition(figures, cell);
  if (problems.length) throw new Error(`expeditionCells: ${problems.join("; ")}`);
  return figures;
}

/**
 * A creature's executed fields with its expedition cell read by the entry's statement (`stats.expedition`).
 * @template {{stats?: {[cell: string]: unknown}}} F
 * @param {F} fields
 * @param {Figure[]|undefined} statement
 * @returns {F}
 */
export function withStatedExpedition(fields, statement) {
  if (!statement || !fields.stats) return fields;
  return { ...fields, stats: { ...fields.stats, expedition: readExpedition(statement, fields.stats["_raw.expeditionSpeed"]).expedition } };
}

/**
 * The expedition speeds of a stat block's staged cells: what its entry's
 * statement read (`expedition`), else the first whole figure of the cell. A
 * figure that is dice is rolled each day and is no speed.
 * @param {unknown} cells
 * @returns {Expedition}
 */
export function expeditionOf(cells) {
  const stats = /** @type {{[cell: string]: unknown}|undefined} */ (cells);
  const read = /** @type {Expedition|undefined} */ (stats?.["expedition"]);
  if (read) return read;
  // ratchet-ok: the letter is the die of a roll, and the shape a figure that has none
  const figure = /(?<![\dd])\d+(?![\dd])/u.exec(cellText(stats?.["_raw.expeditionSpeed"]))?.[0];
  return { overland: figure === undefined ? null : Number(figure), byMode: {} };
}

/**
 * Each speed row with the miles printed for its mode; the land row takes the
 * figure a cell prints for no mode.
 * @template {{type: string}} T
 * @param {T[]} rows
 * @param {unknown} stats the staged cells
 * @returns {(T & {expedition?: number})[]}
 */
export function withExpedition(rows, stats) {
  const { overland, byMode } = expeditionOf(stats);
  const unnamed = Object.keys(byMode).length ? null : overland;
  return rows.map((row) => {
    const miles = byMode[row.type] ?? (row.type === "land" ? unnamed : null);
    return miles === null ? row : { ...row, expedition: miles };
  });
}
