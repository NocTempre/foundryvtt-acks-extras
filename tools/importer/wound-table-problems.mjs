// @ts-check
/** The check that a stored wound table is whole, before its cells are read. Pure. */
import { WOUND_FACES, woundBand, woundCellProblems } from "../../scripts/lib/wound-cells.mjs";

/** @typedef {{__missing?: boolean, label?: string|null, cells?: Record<string, unknown>, spans?: Record<string, unknown>}} WoundRow */
/** @typedef {Record<string, WoundRow|undefined>} WoundTable */
/** @typedef {{min: number|null, max: number|null}|null} Range */

/** How many bands a table has, and how many of them, the first, a character dies in. */
const BANDS = 8;
const DEATHS = 2;

/**
 * Whether a stored cell's parts hold a part of `kind`.
 * @param {unknown[]} parts
 * @param {string} kind
 */
const holds = (parts, kind) => parts.some((p) => Array.isArray(p) && p[0] === kind);

/**
 * What is wrong with one cell's references.
 * @param {unknown} spans the cell's parts
 * @param {(tableId: string|undefined) => WoundTable|undefined} tableOf
 * @returns {string[]}
 */
function referenceProblems(spans, tableOf) {
  const refs = Array.isArray(spans) ? spans.filter((/** @type {unknown} */ part) => Array.isArray(part) && part[0] === "ref") : [];
  return refs.flatMap((/** @type {[string, {table?: string, band?: number, d6?: number, scar?: number}?]} */ [, { table, band, d6, scar } = {}]) => {
    const target = tableOf(table)?.[`band${band}`]?.spans?.[`d${d6}`];
    if (!Array.isArray(target)) return ["a reference names no cell"];
    if (holds(target, "ref")) return ["a reference names a cell that holds a reference"];
    return holds(target, "scar") && scar !== 0 && scar !== 1 ? ["a reference does not say whether it takes its target's scar"] : [];
  });
}

/**
 * What is wrong with one band's six cells.
 * @param {WoundRow} row
 * @param {boolean} dies whether a character dies in the band
 * @param {(tableId: string|undefined) => WoundTable|undefined} tableOf
 * @returns {string[]}
 */
function cellProblems(row, dies, tableOf) {
  return WOUND_FACES.flatMap((face) => {
    const text = row.cells?.[face];
    const spans = row.spans?.[face];
    if (typeof text !== "string" || !text.trim()) return [` ${face}: empty`];
    const wrong = (spans === "death") === dies ? [] : [dies ? "a death band without its sentinel" : "a death sentinel outside the first two bands"];
    return [...wrong, ...woundCellProblems(text, spans), ...referenceProblems(spans, tableOf)].map((problem) => ` ${face}: ${problem}`);
  });
}

/**
 * What is wrong with the run of the bands' ranges: open below, contiguous, open above.
 * @param {(Range|undefined)[]} bands
 * @returns {string[]}
 */
function rangeProblems(bands) {
  return bands.flatMap((b, i) => {
    if (!b) return [];
    const prev = bands[i - 1];
    return [
      ...(i === 0 && b.min !== null ? ["band1: not open below"] : []),
      ...(i === bands.length - 1 && b.max !== null ? [`band${i + 1}: not open above`] : []),
      ...(prev && (prev.max === null || b.min !== prev.max + 1) ? [`band${i + 1}: does not follow band${i}`] : []),
    ];
  });
}

/**
 * Everything wrong with a stored wound table, as sentences that name a band,
 * face or position and never a word; empty for a sound table. A table is
 * sound when: its header row stores each face's own digit under that face's
 * key; it has eight bands whose labels read as d20 ranges (`woundBand`),
 * ascending and contiguous, the first open below and the last open above; each
 * band has a condition cell and six face cells; the first two bands are the
 * ones a character dies in and no other is; every other cell's parts read
 * (`woundCellProblems`); and every reference names a cell that exists, holds no
 * reference of its own, and where it carries a scar, says whether the reference
 * takes it.
 * @param {WoundTable|null|undefined} table the stored table (`head`, `band1`..`band8`)
 * @param {(tableId: string) => WoundTable|undefined} [other] the stored table another table id names, for a cross-table reference
 * @returns {string[]}
 */
export function woundTableProblems(table, other = () => undefined) {
  const out = WOUND_FACES.filter((face) => table?.["head"]?.cells?.[face] !== face.slice(1)).map((face) => `head: ${face} is not under its own digit`);
  /** @type {(Range|undefined)[]} */
  const bands = [];
  /** @type {(tableId: string|undefined) => WoundTable|undefined} */
  const tableOf = (id) => (id ? other(id) : table ?? undefined);
  for (let i = 1; i <= BANDS; i++) {
    const row = table?.[`band${i}`];
    const range = row && !row.__missing ? woundBand(row.label, { first: i === 1, last: i === BANDS }) : undefined;
    bands.push(range);
    if (!row || row.__missing) {
      out.push(`band${i}: missing`);
      continue;
    }
    if (!range) out.push(`band${i}: the label does not read as a d20 range`);
    const cond = row.cells?.["cond"];
    if (typeof cond !== "string" || !cond.trim()) out.push(`band${i}: no condition cell`);
    out.push(...cellProblems(row, i <= DEATHS, tableOf).map((problem) => `band${i}${problem}`));
  }
  return [...out, ...rangeProblems(bands)];
}
