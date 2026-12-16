/**
 * What a monster size category occupies on a battle grid, as the Judge's own
 * Monstrous Manual prints it (Monster Size, MM p. 11, the frontage in
 * battle-grid squares). The figures are imported into the `monsters` registry
 * document's `sizeFrontage` table, one printed cell per category, and read
 * here; nothing in source states one. What one of those squares is worth in
 * feet is the unit the frontage is counted in: it is stated in
 * `lib/distance-units.mjs` as `SQUARE_FEET`, re-exported here, and
 * `sizeSquareFeet` answers it unless the world's `sizeSquare` table, left by an
 * import made while the figure was imported, stands in for it. Foundry-free.
 *
 * The three tables are rules tables of the rules compendium, loaded on demand.
 * Every reader here reads what is held and starts no load, so a table not yet
 * loaded answers as an absent one. The battle map's updates and consoles load
 * the document as the `sizing` set (`battlemap/rule-sets.mjs`); a reader that
 * is not one awaits `ensureSizeTables`.
 *
 * A cell is the page's own text. It prints a pair of squares, the first
 * arrangement being the one read, or a single figure for a body that fills at
 * most one square. A body never occupies less than one token square, so every
 * figure is held to one at the least.
 *
 * The same module owns the size table's other half, the weight and the length
 * or height of each category (RR p. 20, Size & Weight), imported into the
 * `monsters` document's `sizeBands` table as a weight row (stone) and a height
 * row (feet), one printed cell per category. A band cell prints a closed range,
 * a lower or an upper limit with its connective words, or a bound the figure
 * stays inside or beyond; `parseBand` reads each as `{min, max}` with an open
 * end null. The weight bands answer which category a body of a given weight
 * falls in (`sizeOfWeight`) and whether a stated weight sits outside the
 * category stated beside it (`weightOutsideBand`). With nothing imported, every
 * answer is null and no figure stands in.
 */
import { SQUARE_FEET } from "../lib/distance-units.mjs";
import { citeOf, ensure, expectTables, getDoc, hasDoc, isMissingRow } from "../lib/tables.mjs";
import { positiveFigure } from "../lib/util.mjs";
import { SIZES } from "./config.mjs";

/** The registry document the frontage cells are read from. */
export const SIZE_DOC = "monsters";

/** The table of `SIZE_DOC` holding the frontage cells. */
export const SIZE_TABLE = "sizeFrontage";

/** The row of the frontage and square tables the cells sit on. */
export const SIZE_ROW = "squares";

/** What one battle-grid square is worth in feet (MM p. 11): the constant lives in `lib/distance-units.mjs`, and this module keeps exporting it for its readers. */
export { SQUARE_FEET };

/** The table of `SIZE_DOC` a world may hold the square's feet in, on the `SIZE_ROW` row, as `feet`. */
export const SQUARE_TABLE = "sizeSquare";

// Declared where it is read, so the import names the table as outstanding
// whichever feature loads first. The id is SIZE_TABLE, written as a literal
// because the producers gate reads this call from source.
expectTables(SIZE_DOC, ["sizeFrontage", "sizeBands"]);

/** The table of `SIZE_DOC` holding the weight and the length or height cells. */
export const BANDS_TABLE = "sizeBands";

/** The row of the bands table holding the weight cells, in stone. */
export const WEIGHT_ROW = "weight";

/** The row of the bands table holding the length or height cells, in feet. */
export const HEIGHT_ROW = "height";

/** The tables a token's size reads: the frontage cells and the square's worth in feet. */
export const SIZING_TABLES = Object.freeze([SIZE_TABLE, SQUARE_TABLE]);

/**
 * Load tables of `SIZE_DOC` before a read that must not see them missing:
 * the two a token's size reads, or the ones named (the bands' reader names
 * `BANDS_TABLE`). Never rejects.
 * @param {string[]} [tableIds]
 * @returns {Promise<void>}
 */
export const ensureSizeTables = (tableIds = SIZING_TABLES) => ensure(SIZE_DOC, tableIds);

const PAIR = /(\d+(?:\.\d+)?)\s*[×x]\s*(\d+(?:\.\d+)?)/i;
const FRACTION = /(\d+)\s*\/\s*(\d+)/;
const FIGURE = /\d+(?:\.\d+)?/;

/**
 * One printed frontage cell as `{w, h}` in squares, each held to one at the
 * least, or null for a cell holding no figure.
 */
export function parseFrontage(cell) {
  const text = String(cell ?? "");
  const floor = (n) => Math.max(1, n);
  const pair = PAIR.exec(text);
  if (pair) return { w: floor(Number(pair[1])), h: floor(Number(pair[2])) };
  const fraction = FRACTION.exec(text);
  if (fraction && Number(fraction[2]) > 0) {
    const v = floor(Number(fraction[1]) / Number(fraction[2]));
    return { w: v, h: v };
  }
  const figure = FIGURE.exec(text);
  if (figure) {
    const v = floor(Number(figure[0]));
    return { w: v, h: v };
  }
  return null;
}

/**
 * The squares a size category occupies, `{w, h}`, or null where the world
 * holds no frontage table, the table's row was not read, or the category's
 * cell holds no figure.
 */
export function sizeSquares(sizeKey) {
  if (!sizeKey || !hasDoc(SIZE_DOC)) return null;
  const row = getDoc(SIZE_DOC)?.tables?.[SIZE_TABLE]?.[SIZE_ROW];
  if (!row || typeof row !== "object" || isMissingRow(row)) return null;
  return Object.hasOwn(row, sizeKey) ? parseFrontage(row[sizeKey]) : null;
}

/**
 * What one battle-grid square is worth in feet, and never null: the `feet` of
 * the world's `sizeSquare` table where it holds one with a positive figure,
 * else `SQUARE_FEET`. The table is not declared with `expectTables`: nothing
 * produces it, so a world holds one only from an earlier import.
 */
export function sizeSquareFeet() {
  if (!hasDoc(SIZE_DOC)) return SQUARE_FEET;
  const row = getDoc(SIZE_DOC)?.tables?.[SQUARE_TABLE]?.[SIZE_ROW];
  if (!row || typeof row !== "object" || isMissingRow(row)) return SQUARE_FEET;
  return positiveFigure(row.feet) ?? SQUARE_FEET;
}

/** The page the frontage table was read from, or null where it was not read from one. */
export function sizeCite() {
  return hasDoc(SIZE_DOC) ? citeOf(SIZE_DOC, SIZE_TABLE) : null;
}

/**
 * What the size tables say of one category, as a token at rest stores it:
 * `{sizeKey, squares, squareFeet, cite}`, the category's frontage in squares
 * (null where its cell is not read), what a square is worth in feet and the
 * page the frontage came from. Null where nothing is imported for the
 * document, so nothing stands in for a table that is not there.
 * @param {string|null} sizeKey
 * @returns {{sizeKey: string|null, squares: {w:number,h:number}|null, squareFeet: number, cite: string|null}|null}
 */
export function frontageOf(sizeKey) {
  if (!hasDoc(SIZE_DOC)) return null;
  return { sizeKey: sizeKey ?? null, squares: sizeSquares(sizeKey), squareFeet: sizeSquareFeet(), cite: sizeCite() };
}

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
 */
export function parseBand(cell) {
  const text = String(cell ?? "");
  const band = (min, max, minExclusive = false, maxExclusive = false) => ({ min, max, minExclusive, maxExclusive });
  let m = BAND_RANGE.exec(text);
  if (m) return Number(m[1]) <= Number(m[2]) ? band(Number(m[1]), Number(m[2])) : null;
  if ((m = BAND_OR_LESS.exec(text))) return band(null, Number(m[1]));
  if ((m = BAND_OR_MORE.exec(text))) return band(Number(m[1]), null);
  if ((m = BAND_LESS_THAN.exec(text))) return band(null, Number(m[1]), false, true);
  if ((m = BAND_MORE_THAN.exec(text))) return band(Number(m[1]), null, true, false);
  return null;
}

/** One row of the bands table as stored, or null where nothing is imported or the row was not read. */
function bandsRow(rowKey) {
  if (!hasDoc(SIZE_DOC)) return null;
  const row = getDoc(SIZE_DOC)?.tables?.[BANDS_TABLE]?.[rowKey];
  return row && typeof row === "object" && !isMissingRow(row) ? row : null;
}

/** A size category's band on one row of the bands table, or null where none is imported or its cell names no band. */
function bandOf(rowKey, sizeKey) {
  const row = bandsRow(rowKey);
  return row && sizeKey && Object.hasOwn(row, sizeKey) ? parseBand(row[sizeKey]) : null;
}

/** The weight band of a size category in stone, `{min, max, minExclusive, maxExclusive}` (see `parseBand`), or null. */
export const sizeWeightBand = (sizeKey) => bandOf(WEIGHT_ROW, sizeKey);

/** The length or height band of a size category in feet, `{min, max, minExclusive, maxExclusive}` (see `parseBand`), or null. */
export const sizeHeightBand = (sizeKey) => bandOf(HEIGHT_ROW, sizeKey);

/**
 * The weight ladder: `[{key, band}]` for every size category from smallest to
 * largest, or null unless every category's cell names a band, the smallest is
 * open below and each larger category's lower edge is stated and rises past the
 * one before it.
 */
function weightLadder() {
  const ladder = [];
  for (const key of Object.keys(SIZES)) {
    const band = sizeWeightBand(key);
    if (!band) return null;
    ladder.push({ key, band });
  }
  const sound = ladder.every(({ band }, i) => (i === 0 ? band.min === null : band.min !== null && band.min > ladder[i - 1].band.min));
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
 */
export function sizeOfWeight(stone) {
  const weight = Number(stone);
  if (stone === null || stone === undefined || stone === "" || !Number.isFinite(weight) || weight <= 0) return null;
  const ladder = weightLadder();
  if (!ladder) return null;
  const clears = ({ min, minExclusive }) => min === null || (minExclusive ? weight > min : weight >= min);
  for (let i = ladder.length - 1; i >= 0; i--) if (clears(ladder[i].band)) return ladder[i].key;
  return null;
}

/**
 * Whether `stone` lies outside the weight band of `sizeKey`: true or false by
 * `sizeOfWeight`'s edges, or null where nothing is imported, the key is no size
 * category or the weight is no figure above nothing.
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
