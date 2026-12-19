/**
 * The Judges Journal's table extraction map for the `formation`, `weather`,
 * `chargen` and `acks.classBuilder` documents that the shared extractions do
 * not hold. Anchors only: every figure is read from the Judge's own copy at import (docs/importer/PIPELINE.md),
 * and `formation-binding.mjs`, `weather-binding.mjs` and the classes feature's
 * `chargen-values.mjs` assemble them. A file here never imports another book's
 * folder or `table-extractions.mjs`.
 */

/**
 * The Judges Journal's one-pool options (JJ 387), in the order the page lists
 * them. Each is a row of two values, `nameN` (the heading's own word) and
 * `poolN` (the pool it rolls for every attribute); the extraction names neither the
 * options nor how many the page offers beyond the slots read here, and the
 * consumer's keys are the ordinals (`chargen-values.mjs`).
 */
const VARIANT_ANCHOR = "generating ([a-z ]+?) characters the players roll";
const variantRow = (n) => [
  { key: `name${n}`, findRe: VARIANT_ANCHOR, group: 1, take: "printed", occurrence: n },
  { key: `pool${n}`, findRe: `${VARIANT_ANCHOR} (\\d+d\\d+)`, group: 2, take: "dice", occurrence: n },
];
const VARIANT_POOLS = Object.freeze({
  shape: "proseValues",
  printedPage: 387,
  locate: "attribute generation methods",
  values: [1, 2, 3].flatMap(variantRow),
});

/** The Judges Journal's contribution for the documents, `{docId: {pages?, tables}}`. */
export const tableExtractions = {
  "magicItems": {
    pages: "JJ 131",
    tables: {
      // The smallest market a spellcaster who makes magic items is found in.
      commissionProse: {
        shape: "proseValues",
        printedPage: 131,
        locate: "Commissioning Magic Items",
        values: [{ key: "smallestClass", find: "can generally only be found in Class I and", take: "roman", span: 16 }],
      },
    },
  },
  "formation": {
    pages: "JJ 238",
    tables: {
      // JJ ch. 8 Crude Traps (JJ 238): what a crude trap is worth to a finder, a
      // remover, an attack it makes and a save it grants. Finding and removing
      // share one figure in one clause, so one window answers for both.
      crudeTrapProse: {
        shape: "proseValues",
        printedPage: 238,
        locate: "Crude Traps",
        column: { xMin: 40, xMax: 592 },
        values: [
          { key: "findRemove", find: "characters gain a", take: "window", span: 14 },
          { key: "attack", find: "it attacks with a", take: "window", span: 14 },
          { key: "save", find: "target saves with a", take: "window", span: 14 },
        ],
      },
    },
  },
  "weather": {
    tables: {
      // The optional weather-fronts rule (JJ 39): one window opened on its
      // label, from which the binding reads how far a day's result drifts and
      // which unmodified results it leaves alone.
      frontsProse: {
        shape: "proseValues",
        printedPage: 39,
        locate: "Weather Fronts",
        values: [
          { key: "rule", find: "weather fronts:", take: "window", span: 200 },
        ],
      },
    },
  },
  "chargen": {
    pages: "JJ 387",
    tables: { variants: VARIANT_POOLS },
  },
  // The class builder's racial ladder the shared extractions leave out, read as
  // the elf's and the dwarf's are (JJ 302).
  "acks.classBuilder": {
    tables: {
      halflingRaw: {
        shape: "gridRows",
        printedPage: 302,
        locate: "Halfling Value",
        column: { xMin: 40, xMax: 295 },
        labelMaxX: 100,
        rowTol: 4,
        minCells: 2,
        cellColumns: [
          { key: "label", x: 130, w: 100, row: true, pattern: "raw" },
          { key: "cost", x: 235, w: 45, row: true, pattern: "int" },
        ],
        rows: ["4", "3", "2", "1", "0"].map((n) => ({ key: n, labelRe: `^${n}$` })),
      },
    },
  },
};
