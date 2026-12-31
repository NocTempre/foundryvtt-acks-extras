// @ts-check
/**
 * The heights and weights printed for each size.
 */
import { citeOf, getDoc, hasDoc, isMissingRow } from "./tables.mjs";
import { SIZES } from "./sizes.mjs";

/** The registry document the frontage cells are read from. */
export const SIZE_DOC = "monsters";

/** The table of `SIZE_DOC` holding the weight and the length or height cells. */
export const BANDS_TABLE = "sizeBands";

/** The row of the bands table holding the weight cells, in stone. */
export const WEIGHT_ROW = "weight";

/** The row of the bands table holding the length or height cells, in feet. */
export const HEIGHT_ROW = "height";

const BAND_FIGURE = "(\\d+(?:\\.\\d+)?)";

const BAND_RANGE = new RegExp(`${BAND_FIGURE}[^\\d\\w]*(?:\\bto\\b|[-–—])\\s*${BAND_FIGURE}`, "i");

const BAND_OR_LESS = new RegExp(`${BAND_FIGURE}[^\\d]*?\\bor\\s+(?:less|fewer)\\b`, "i");

const BAND_OR_MORE = new RegExp(`${BAND_FIGURE}[^\\d]*?\\bor\\s+more\\b`, "i");

const BAND_LESS_THAN = new RegExp(`\\b(?:less|fewer)\\s+than\\s+${BAND_FIGURE}`, "i");

const BAND_MORE_THAN = new RegExp(`\\bmore\\s+than\\s+${BAND_FIGURE}`, "i");

/**
 * One printed band cell (a weight in stone or a length or height in feet) as
 * `{min, max, minExclusive, maxExclusive}`, or null for a cell that names no
 * band. A range gives both ends inclusive. "N or less" and "N or more" give
 * one inclusive end; "less than N" and "more than N" give one exclusive end;
 * the end a cell does not state is null, open.
 * @param {*} cell
 */
export function parseBand(cell) {
  const text = String(cell ?? "");
  const band = (/** @type {*} */ min, /** @type {*} */ max, minExclusive = false, maxExclusive = false) => ({ min, max, minExclusive, maxExclusive });
  let m = BAND_RANGE.exec(text);
  if (m) return Number(m[1]) <= Number(m[2]) ? band(Number(m[1]), Number(m[2])) : null;
  if ((m = BAND_OR_LESS.exec(text))) return band(null, Number(m[1]));
  if ((m = BAND_OR_MORE.exec(text))) return band(Number(m[1]), null);
  if ((m = BAND_LESS_THAN.exec(text))) return band(null, Number(m[1]), false, true);
  if ((m = BAND_MORE_THAN.exec(text))) return band(Number(m[1]), null, true, false);
  return null;
}

/**
 * One row of the bands table as stored, or null where nothing is imported or the row was not read.
 * @param {*} rowKey
 */
function bandsRow(rowKey) {
  if (!hasDoc(SIZE_DOC)) return null;
  const row = /** @type {*} */ (getDoc(SIZE_DOC)?.tables)?.[BANDS_TABLE]?.[rowKey];
  return row && typeof row === "object" && !isMissingRow(row) ? row : null;
}

/**
 * A size category's band on one row of the bands table, or null where none is imported or its cell names no band.
 * @param {*} rowKey
 * @param {*} sizeKey
 */
function bandOf(rowKey, sizeKey) {
  const row = bandsRow(rowKey);
  return row && sizeKey && Object.hasOwn(row, sizeKey) ? parseBand(row[sizeKey]) : null;
}

/** The weight band of a size category in stone, `{min, max, minExclusive, maxExclusive}` (see `parseBand`), or null. */
export const sizeWeightBand = (/** @type {*} */ sizeKey) => bandOf(WEIGHT_ROW, sizeKey);

/** The length or height band of a size category in feet, `{min, max, minExclusive, maxExclusive}` (see `parseBand`), or null. */
export const sizeHeightBand = (/** @type {*} */ sizeKey) => bandOf(HEIGHT_ROW, sizeKey);

/**
 * The weight ladder: `[{key, band}]` for every size category from smallest to
 * largest, or null unless every category's cell names a band, the smallest is
 * open below and each larger category's lower edge is stated and rises past the
 * one before it.
 */
function weightLadder() {
  /** @type {*} */
  const ladder = [];
  for (const key of Object.keys(SIZES)) {
    const band = sizeWeightBand(key);
    if (!band) return null;
    ladder.push({ key, band });
  }
  const sound = ladder.every((/** @type {*} */ { band }, /** @type {*} */ i) => (i === 0 ? band.min === null : band.min !== null && band.min > ladder[i - 1].band.min));
  return sound ? ladder : null;
}

/**
 * The size category a body of `stone` weighs in, or null where the weight bands
 * are not imported, do not form a rising ladder, or `stone` is no weight above
 * nothing. A weight belongs to the largest category whose lower edge it clears
 * (at or above an inclusive edge, past an exclusive one), so a weight that
 * falls between one band's printed upper limit and the next band's lower limit
 * stays in the lower category and the figure that sits on a stated exclusive
 * edge stays below it. Upper limits are not read.
 * @param {*} stone
 */
export function sizeOfWeight(stone) {
  const weight = Number(stone);
  if (stone === null || stone === undefined || stone === "" || !Number.isFinite(weight) || weight <= 0) return null;
  /** @type {*} */
  const ladder = weightLadder();
  if (!ladder) return null;
  const clears = (/** @type {*} */ { min, minExclusive }) => min === null || (minExclusive ? weight > min : weight >= min);
  for (let i = ladder.length - 1; i >= 0; i--) if (clears(ladder[i].band)) return ladder[i].key;
  return null;
}

/**
 * Whether `stone` lies outside the weight band of `sizeKey`: true or false by
 * `sizeOfWeight`'s edges, or null where nothing is imported, the key is no size
 * category or the weight is no figure above nothing.
 * @param {*} sizeKey
 * @param {*} stone
 */
export function weightOutsideBand(sizeKey, stone) {
  if (!Object.hasOwn(SIZES, sizeKey)) return null;
  const held = sizeOfWeight(stone);
  return held === null ? null : held !== sizeKey;
}

/** The page the size bands were read from, or null where they were not read from one. */
export function sizeBandsCite() {
  return hasDoc(SIZE_DOC) ? citeOf(SIZE_DOC, BANDS_TABLE) : null;
}
