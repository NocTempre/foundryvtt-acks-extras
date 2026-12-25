// @ts-check
/**
 * The Judges Journal's table extraction map for the `power` document: what a
 * place of power does at each of its ranks, one page for places of evil (JJ
 * p. 88), one for places of good (JJ p. 89) and one for the elements (JJ p. 91).
 * Geometry only: a line of the page is known by its height, and every figure is
 * read from the Judge's own copy at import (docs/importer/PIPELINE.md);
 * `transforms/power-places.mjs` lays them out. A file here never imports another
 * book's folder or `table-extractions.mjs`.
 */

/** @typedef {{key: string, pattern?: string}} Part */
/** @typedef {{printedPage: number, locate: string, columns: Array<{key: string, x: number, w: number}>, labelMaxX: number, xMax: number}} Page */

/** How far above and below its own height a line's letters may stand. */
const HALF_LINE = 5;

/**
 * One line of a page's table, a cell for each rank, cut into its parts.
 * @param {Page} page
 * @param {{at: string, parts: Part[]}} cut
 * @param {{y: number}} stands the line's height on the page
 */
const line = ({ printedPage, locate, columns, labelMaxX, xMax }, cut, { y }) => ({
  shape: "gridRows",
  book: "jj",
  printedPage,
  locate,
  locateBare: true,
  smallCaps: 2,
  labelGap: 1,
  joinGap: 1,
  column: { xMin: 60, xMax, yMin: y - HALF_LINE, yMax: y + HALF_LINE },
  labelMaxX,
  rows: [{ key: "line", labelRe: ".", labelPattern: "labelText" }],
  cellColumns: columns.map(({ key, x, w }) => ({
    key, x, w, row: true,
    split: { at: cut.at, parts: cut.parts.map((part) => ({ ...part, key: `${key}_${part.key}` })) },
  })),
});

/** A chance, how long it takes, and what follows, each after a slash. */
const CHANCE = { at: "\\s*/\\s*", parts: [{ key: "pct", pattern: "int" }, { key: "every" }, { key: "stays" }] };

/** Where a signed figure ends and what it counts begins. */
const AFTER_FIGURE = "(?<=^[-+]\\d+)\\s+";

/** A signed figure and what it counts. */
const SIGNED = { at: AFTER_FIGURE, parts: [{ key: "figure", pattern: "signedList" }] };

/** A signed figure and what it counts, then a second figure after a comma. */
const PAIR = { at: `${AFTER_FIGURE}|\\s*,\\s*`, parts: [{ key: "figure", pattern: "signedList" }, { key: "counts" }, { key: "second", pattern: "int" }] };

/** The words of a cell as they stand. */
const WORDS = { at: "$^", parts: [{ key: "words" }] };

/** @type {Page} */
const EVIL = { printedPage: 88, locate: "Sinkholes of Evil", columns: [{ key: "minor", x: 234, w: 85 }, { key: "major", x: 324, w: 68 }, { key: "supreme", x: 395, w: 150 }], labelMaxX: 233, xMax: 560 };
/** @type {Page} */
const GOOD = { printedPage: 89, locate: "Pinnacles of Good", columns: [{ key: "minor", x: 263, w: 85 }, { key: "major", x: 353, w: 68 }, { key: "supreme", x: 423, w: 150 }], labelMaxX: 262, xMax: 580 };
/** @type {Page} */
const ELEMENTS = { printedPage: 91, locate: "Places of Elemental Power", columns: [{ key: "minor", x: 221, w: 104 }, { key: "major", x: 327, w: 102 }, { key: "supreme", x: 430, w: 150 }], labelMaxX: 220, xMax: 580 };

/** The Judges Journal's contribution for `power`, `{docId: {pages, tables}}`. */
export const powerExtractions = {
  power: {
    pages: "JJ 88-91",
    tables: {
      evilCorruption: line(EVIL, WORDS, { y: 644.5 }),
      evilRises: line(EVIL, CHANCE, { y: 656 }),
      evilDeath: line(EVIL, SIGNED, { y: 667.5 }),
      evilHealing: line(EVIL, SIGNED, { y: 678.5 }),
      evilTurning: line(EVIL, WORDS, { y: 690 }),
      evilResearch: line(EVIL, SIGNED, { y: 701.5 }),
      evilCreatures: line(EVIL, SIGNED, { y: 712.5 }),
      evilRaised: line(EVIL, PAIR, { y: 724 }),
      goodCorruption: line(GOOD, WORDS, { y: 644.5 }),
      goodHealing: line(GOOD, SIGNED, { y: 656 }),
      goodDeath: line(GOOD, SIGNED, { y: 667.5 }),
      goodTurning: line(GOOD, WORDS, { y: 678.5 }),
      goodResearch: line(GOOD, SIGNED, { y: 690 }),
      goodRest: line(GOOD, SIGNED, { y: 701.5 }),
      goodEnervation: line(GOOD, SIGNED, { y: 713 }),
      elementComes: line(ELEMENTS, CHANCE, { y: 115.5 }),
      elementOwn: line(ELEMENTS, SIGNED, { y: 126.5 }),
      elementOther: line(ELEMENTS, SIGNED, { y: 138 }),
      elementResearch: line(ELEMENTS, SIGNED, { y: 149.5 }),
      elementCreatures: line(ELEMENTS, SIGNED, { y: 160.5 }),
      elementRaised: line(ELEMENTS, PAIR, { y: 172 }),
    },
  },
};
