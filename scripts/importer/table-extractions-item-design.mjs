// @ts-check
/**
 * What the Revised Rulebook (RR 391-392) and the Treasure Tome (TT 18, 288-296)
 * print for pricing a magic item by its effects, as one set of table builders
 * for the `itemDesign` document. Geometry and anchors only: every cost,
 * multiplier, share and limit is read from the Judge's own copy at import, and
 * `transforms/item-design.mjs` lays them out.
 */

/**
 * One passage of running text.
 * @param {{printedPage: number, locate: string, colSplit?: number, values: object[]}} at
 */
export const passage = (at) => ({ shape: "proseValues", locateBare: true, ...at });

/** @type {(key: string, findRe: string, take: string) => object} One figure of a passage, held by its first group. */
export const figure = (key, findRe, take) => ({ key, findRe, group: 1, take });

/** The most rows a cost table prints. */
const MOST_ROWS = 24;

/**
 * The costs by effect type: a label, and a cell that prints its gold, what it is counted by and how many times.
 * @param {{printedPage: number, locate: string, column: {xMin: number, xMax: number, yMin: number, yMax: number}, labelMaxX: number, x: number, w: number}} at
 */
export const costGrid = ({ x, w, ...at }) => ({
  shape: "gridRows",
  locateBare: true,
  smallCaps: 2,
  labelGap: 1,
  joinGap: 1,
  ...at,
  rows: Array.from({ length: MOST_ROWS }, (_, i) => ({ key: `row${i + 1}`, labelRe: "\\w{3}", labelPattern: "labelText", optional: true })),
  cellColumns: [{ key: "cost", x, w, row: true, split: { at: "×", parts: [{ key: "gp", pattern: "int" }, { key: "per" }, { key: "times", pattern: "int" }] } }],
});

/** The shares each further effect of one power or one set of charges is paid at. */
export const SHARES = [
  figure("second", "plus (?:one-)?(half) the cost for the next", "fractionWord"),
  figure("third", "one-\\s*(quarter) the cost for the third", "fractionWord"),
  figure("rest", "one-\\s*(eighth) cost for each", "fractionWord"),
];

/**
 * An implement's charges and the caster levels it adds.
 * @param {string} kind
 */
const implement = (kind) => [
  figure(`${kind}Min`, `a ${kind} must have at least (\\d+)`, "int"),
  figure(`${kind}Max`, `a ${kind} must have at least \\d+ and no more than (\\d+)`, "int"),
  figure(`${kind}Level`, `effects? of a ${kind} are at minimum caster level (\\+\\d+)`, "signed"),
];

export const IMPLEMENTS = ["wand", "rod", "staff"].flatMap(implement);

/** A bonus that counts against one kind of foe alone, and how much ammunition is enchanted as one item. */
export const BONUS = [
  figure("foe", "extra bonus is (?:only )?(half)", "fractionWord"),
  figure("darts", "(\\d+) darts", "int"),
  figure("arrows", "darts,? or (\\d+) arrows", "int"),
];
