// @ts-check
/**
 * The Judges Journal's table extraction map for the `vagaries` document: what
 * befalls a ruler raising troops (JJ p. 111) and an army on campaign (JJ
 * p. 113). Geometry and anchors only: every roll, name and sentence is read
 * from the Judge's own copy at import (docs/importer/PIPELINE.md), and
 * `transforms/vagaries.mjs` lays them out. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */

/**
 * A d100 table of one line to an entry: the page's own rows fix how many are read.
 * @param {{printedPage: number, locate: string, yMin: number, yMax: number}} at
 */
const vagaryGrid = ({ printedPage, locate, yMin, yMax }) => ({
  shape: "gridRows",
  locateBare: true,
  smallCaps: 2,
  labelGap: 1,
  joinGap: 1,
  printedPage,
  locate,
  column: { xMin: 72, xMax: 592, yMin, yMax },
  labelMaxX: 112,
  rows: Array.from({ length: 32 }, (_, i) => ({ key: `entry${i + 1}`, labelRe: "^\\d", labelPattern: "labelText", optional: true })),
  cellColumns: [{ key: "words", x: 119, w: 440, pattern: "raw", row: true }],
});

/** One of the two entries that move a market's class (JJ p. 112): how many classes, and for how many months. */
const shift = (/** @type {string} */ key, /** @type {string} */ way) => [
  { key: `${key}Steps`, findRe: `treated\\s+as\\s+([a-z]+)\\s+market\\s+class\\s+${way}`, group: 1, take: "wordInt" },
  { key: `${key}Months`, findRe: `market\\s+class\\s+${way}\\s+for\\s+the\\s+next\\s+(\\d*d\\d+)`, group: 1, take: "printed" },
];

/** The Judges Journal's contribution for `vagaries`, `{docId: {pages, tables}}`. */
export const vagaryExtractions = {
  vagaries: {
    pages: "JJ 111-113",
    tables: {
      recruitmentGrid: vagaryGrid({ printedPage: 111, locate: "Vagary of Recruitment", yMin: 508, yMax: 740 }),
      commerceProse: { shape: "proseValues", locateBare: true, printedPage: 112, locate: "Vagaries of Recruitment Index", values: [...shift("smaller", "smaller"), ...shift("larger", "larger")] },
      warGrid: vagaryGrid({ printedPage: 113, locate: "Vagary of War", yMin: 436, yMax: 750 }),
    },
  },
};
