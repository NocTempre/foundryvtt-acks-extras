// @ts-check
/**
 * What a press on the Judge's screen works out before anything is rolled: the
 * dice, the bands they are read by, and the line a total lands on. Pure.
 */
import { isHeading } from "./blocks.mjs";
import { plain } from "./figures.mjs";

/** @typedef {import("./blocks.mjs").Block} Block */
/** @typedef {import("./blocks.mjs").Spot} Spot */
/** @typedef {import("./figures.mjs").Cell} Cell */
/** @typedef {ReadonlyArray<readonly Cell[]>} Lines A block's lines as printed, its headings first. */
/** @typedef {{at: number, min: number | null, max: number | null}} Band `at` is the line or column the band leads to; an open end is null */

/** Two dice of six, which a table open under 3 and over 11 is thrown on, and one whose lines run under one. */
const PAIR_DIE = "2d6";
const PAIR = Object.freeze({ low: 2, high: 12 });

/**
 * @param {unknown} value
 * @returns {number | null}
 */
const whole = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/**
 * A cell's band, or null where it prints none.
 * @param {Cell | undefined} cell
 * @param {number} at
 * @returns {Band | null}
 */
function bandOf(cell, at) {
  const min = whole(cell?.min);
  const max = whole(cell?.max);
  return min === null && max === null ? null : { at, min, max };
}

/**
 * @param {Band | null} band
 * @returns {band is Band}
 */
const isBand = (band) => band !== null;

/**
 * The bands down one column, under the headings.
 * @param {Block} block
 * @param {Lines} lines
 * @param {number} col
 * @returns {Band[]}
 */
const bandsDown = (block, lines, col) => lines.map((cells, row) => (row < block.head ? null : bandOf(cells[col], row))).filter(isBand);

/**
 * The bands across one line, its first column left out.
 * @param {Lines} lines
 * @param {number} row
 * @returns {Band[]}
 */
const bandsAcross = (lines, row) => (lines[row] ?? []).map((cell, col) => (col === 0 ? null : bandOf(cell, col))).filter(isBand);

/**
 * The dice a set of bands is thrown on, or null where the bands do not say.
 * @param {Band[]} bands
 * @returns {string | null}
 */
function dieOf(bands) {
  const lows = bands.map(({ min }) => min);
  const highs = bands.map(({ max }) => max);
  const shut = [...lows, ...highs].filter((n) => n !== null);
  if (shut.length === 0) return null;
  const top = Math.max(...shut);
  const bottom = Math.min(...shut);
  if (bottom < 1) return PAIR_DIE;
  if (lows.includes(null) && highs.includes(null)) return bottom >= PAIR.low && top <= PAIR.high ? PAIR_DIE : null;
  if (lows.includes(null) || highs.includes(null)) return `1d${top}`;
  return bottom === 1 ? `1d${top}` : null;
}

/**
 * Where a total lands: its band, or the nearest one for a total a modifier took past the ends.
 * @param {Band[]} bands
 * @param {number} total
 * @returns {number | null} the line or column
 */
export function landOn(bands, total) {
  const hit = bands.find(({ min, max }) => total >= (min ?? -Infinity) && total <= (max ?? Infinity));
  if (hit) return hit.at;
  const [first, ...rest] = bands.toSorted((a, b) => (a.min ?? -Infinity) - (b.min ?? -Infinity));
  if (!first) return null;
  return total < (first.min ?? -Infinity) ? first.at : (rest.at(-1) ?? first).at;
}

/**
 * The dice printed in a block's headings, or null. A `×` in them scales a figure this throw does not use.
 * @param {Block} block
 * @param {Lines} lines
 * @returns {string | null}
 */
function headDice(block, lines) {
  const found = lines.slice(0, block.head).flat().find((cell) => cell.dice)?.dice;
  return found?.split(/[,*]/u, 1)[0]?.trim() ?? null;
}

/**
 * The words over a column.
 * @param {Block} block
 * @param {Lines} lines
 * @param {number} col
 * @returns {string}
 */
export const headOf = (block, lines, col) => lines.slice(0, block.head).map((cells) => cells[col]?.text ?? "").filter(Boolean).join(" ");

/**
 * A line as sentences: each cell under its heading, blanks left out.
 * @param {Block} block
 * @param {Lines} lines
 * @param {number} row
 * @param {number | null} [only] the one column to read
 * @returns {string[]}
 */
export function wordsOf(block, lines, row, only = null) {
  const cells = lines[row] ?? [];
  return cells.flatMap(({ text }, col) => {
    if (!text || (only !== null && col !== only)) return [];
    const head = cells.length > 1 ? headOf(block, lines, col) : "";
    return [head && head !== text ? `${head}: ${text}` : text];
  });
}

/**
 * How a table is thrown.
 * @typedef {{die: string | null, bands: Band[]}} Throw
 */

/**
 * The throw a press makes on a table read by bands: down its first column, down
 * the pressed column, or one line at random where no band is printed.
 * @param {Spot} spot
 * @param {Lines} lines
 * @returns {Throw}
 */
export function throwOf({ block, col }, lines) {
  if (block.mode === "cols") {
    const picked = bandsDown(block, lines, Math.max(1, col));
    return { die: headDice(block, lines) ?? dieOf(picked), bands: picked };
  }
  const bands = block.mode === "any" ? [] : bandsDown(block, lines, 0);
  if (bands.length > 0) return { die: headDice(block, lines) ?? dieOf(bands), bands };
  const filled = lines.flatMap((cells, row) => (row >= block.head && cells[Math.min(col, cells.length - 1)]?.text ? [row] : []));
  return { die: filled.length > 0 ? `1d${filled.length}` : null, bands: filled.map((at, i) => ({ at, min: i + 1, max: i + 1 })) };
}

/**
 * The two throws of a table read by a line and a column.
 * @param {Block} block
 * @param {Lines} lines
 * @returns {{down: Throw, across: Throw}}
 */
export function crossOf(block, lines) {
  const down = bandsDown(block, lines, 0);
  const across = bandsAcross(lines, block.head - 1);
  return { down: { die: dieOf(down), bands: down }, across: { die: dieOf(across), bands: across } };
}

/**
 * The modifier a press picks, or null where the line prints none.
 * @param {Spot} spot
 * @param {Lines} lines
 * @returns {{figure: number, either: boolean, name: string} | null}
 */
export function modifierOf(spot, lines) {
  const { block, row, col } = spot;
  const cells = lines[row] ?? [];
  const from = block.figures === "head" ? lines[block.head - 1]?.[col] : cells.findLast((cell) => whole(cell.figure) !== null);
  const figure = whole(from?.figure);
  if (figure === null || isHeading(spot)) return null;
  const name = block.figures === "head" ? [cells[0]?.text, headOf(block, lines, col)].filter(Boolean).join(", ") : cells.find((cell) => cell.text && cell !== from)?.text ?? from?.text ?? "";
  return { figure, either: from?.either === true, name };
}

/** @typedef {{target: number, die: string} | {targets: number[], die: string} | {dice: string[]}} CellThrow */

/** A die of twenty: what a printed throw is made on where the page names no other. */
const THROW_DIE = "1d20";

/**
 * What a cell holds to throw: a target with its die, several to pick from, a list of dice, or nothing.
 * @param {Cell | undefined} cell
 * @param {string} [byHead] the die its column names, for a cell that names none
 * @returns {CellThrow | null}
 */
export function cellThrow(cell, byHead = THROW_DIE) {
  if (!cell) return null;
  const targets = (cell.targets ?? "").split(",").filter((one) => one.trim()).map(Number).filter(Number.isFinite);
  if (targets.length > 1) return { targets, die: byHead };
  const target = whole(cell.min);
  const dice = cell.dice ? cell.dice.split(",").map((one) => one.trim()).filter(Boolean) : [];
  if (target !== null && whole(cell.max) === null) return { target, die: dice[0] ?? byHead };
  return dice.length > 0 ? { dice } : null;
}

/**
 * The cell a press on a line throws: the pressed one, else the line's only one. A
 * first column names its line and is no throw, a lone dash is none either, and a
 * column throws for those beside it only where it is the one that throws on most lines.
 * @param {Spot} spot
 * @param {Lines} lines
 * @returns {{at: number, printed: CellThrow} | null}
 */
export function pressedThrow({ block, row, col }, lines) {
  const named = block.xs.length > 2 ? 1 : 0;
  /**
   * @param {number} line
   * @returns {{at: number, printed: CellThrow}[]}
   */
  const throwsOn = (line) => (lines[line] ?? []).flatMap((cell, at) => {
    const die = lines.slice(0, block.head).map((cells) => cells[at]?.dice).find(Boolean) ?? undefined;
    const printed = at < named ? null : cellThrow(cell, die);
    return printed ? [{ at, printed }] : [];
  });
  const here = throwsOn(row);
  const own = here.find(({ at }) => at === col);
  if (own) return own;
  const [only] = here;
  if (!only || here.length > 1 || plain(lines[row]?.[col]?.text ?? "") === "-") return null;
  const body = lines.flatMap((_, line) => (line < block.head ? [] : [throwsOn(line)]));
  const isAlone = body.flat().every(({ at }) => at === only.at) && body.flat().length * 2 > body.length;
  return col < named || isAlone ? only : null;
}
