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
 * is not one has its own document in hand.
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
import { citeOf, expectTables, getDoc, hasDoc, isMissingRow } from "../lib/tables.mjs";
import { positiveFigure } from "../lib/util.mjs";
import { SIZE_DOC } from "../lib/size-bands.mjs";

export { BANDS_TABLE, HEIGHT_ROW, parseBand, SIZE_DOC, sizeBandsCite, sizeHeightBand, sizeOfWeight, sizeWeightBand, WEIGHT_ROW, weightOutsideBand } from "../lib/size-bands.mjs";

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

/** The tables a token's size reads: the frontage cells and the square's worth in feet. */
export const SIZING_TABLES = Object.freeze([SIZE_TABLE, SQUARE_TABLE]);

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
