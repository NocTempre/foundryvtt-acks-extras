// @ts-check
/**
 * The type vocabulary of a table extraction: what each cell pattern and each
 * prose take reads, and the one place a cell's pattern is resolved. It holds
 * names and types and reads no page and no source, so a derivation reads it
 * and `table-extract.mjs` (the reader) shares it.
 */
import { getPath } from "../lib/dotted-path.mjs";

/**
 * What a value an extraction reads is: a scalar, a record of named fields
 * (`{min: "integer"}`), `"pair"` (a low and a high figure read as `[low, high]`,
 * stored as two integer columns), or a list of one item type (`["string"]`, or
 * a list of records `[{min: "integer"}]`; an item holds no list).
 * @typedef {ItemScalar | "pair" | ListType | {[field: string]: ValueType}} ValueType
 */

/** @typedef {"string" | "integer" | "number" | "boolean"} ItemScalar */

/** @typedef {[ItemScalar | {[field: string]: ItemScalar}]} ListType a list of one item type */

/** The type each cell pattern (`applyCellPattern`) reads, by name; a pattern not named here has no declared type. */
export const PATTERN_TYPES = Object.freeze(/** @type {Record<string, ValueType>} */ ({
  raw: "string", rawCapital: "string", tidyNames: "string", dashNull: "string", wagePeriod: "string", diceFormula: "string", hdCell: "string",
  int: "integer", intDash: "integer", dashZero: "integer", agePlus: "integer", romanClass: "integer", num: "number",
  rollBand: { min: "integer", max: "integer" },
  rollBandNested: { min: "integer", max: "integer", parent: "integer", sub: { min: "integer", max: "integer" } },
  spreadBand: { min: "integer", max: "integer" }, milesBand: { min: "integer", max: "integer" }, countBand: { min: "integer", max: "integer" }, familiesBand: { min: "integer", max: "integer" },
  costBand: { minCost: "integer", maxCost: "integer" },
  labelText: { label: "string" }, labelInt: { label: "integer" }, parenthetical: { note: "string" },
  gpRate: { min: "number", max: "number", per: "string" }, gpPerUnit: { wage: "number", wageUnit: "string" },
  leaderStats: { ac: "integer", armour: "string", hd: "string", hp: "integer", die: "string", dmg: "integer" },
  refListLower: ["string"], wordList: ["string"], signedList: ["integer"], ageBand: "pair",
}));

/** The type each `proseValues` take (`takeProse`, `rowTake`) reads, by name; a take not named here has no declared type. */
export const TAKE_TYPES = Object.freeze(/** @type {Record<string, ValueType>} */ ({
  int: "integer", signedInt: "integer", signed: "integer", pct: "integer", gp: "integer", sp: "integer", wordInt: "integer", times: "integer", roman: "integer", ordinalWord: "integer",
  num: "number", fractionWord: "number",
  window: "string", phrase: "string", text: "string", printed: "string", anchor: "string", passage: "string", dice: "string", rollFormula: "string", wagePeriod: "string",
  rarityTier: "string", sexWord: "string", alignmentWord: "string", roundWord: "string", cite: "string",
  gpRange: { min: "integer", max: "integer" }, patronym: { male: "string", female: "string" },
  // quantity-shape-ok: the take named quantity reads a figure off a page into its own record, and is no item's system.quantity
  quantity: { value: "integer", atLeast: "boolean", per: "string" },
  band: "pair", pct2: ["integer"], ratio: ["integer"],
  bandEdges: [{ min: "integer", max: "integer" }], runins: [{ label: "string", text: "string" }],
  nounList: ["string"], commaList: ["string"], colorList: ["string"], sizeList: ["string"],
}));

/**
 * The cell pattern one grid cell is read by: the row's own, the column's, then
 * a point column's extraction default (`intDash`) or a windowed column's `raw`.
 * Each argument is plain extraction data, read by field; a pattern that is not text throws.
 * @param {unknown} spec the row spec
 * @param {unknown} column the cell column
 * @param {unknown} extraction
 * @returns {string}
 */
export function cellPatternOf(spec, column, extraction) {
  const windowed = getPath(column, "w") != null;
  const named = [getPath(spec, "cellPattern"), getPath(column, "pattern"), windowed ? undefined : getPath(extraction, "cellPattern")].find((name) => name != null);
  if (named == null) return windowed ? "raw" : "intDash";
  if (typeof named !== "string") throw new TypeError("a cell pattern is read as text");
  return named;
}
