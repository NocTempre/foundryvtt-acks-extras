/**
 * The Monstrous Manual's table extraction map for the `harvest` document: the chapter-level
 * figures of its special-component rules (MM pp. 371-372) and the identify line of
 * its mundane-parts rules (MM p. 366), which `harvest-binding.mjs` assembles and
 * `lib/harvest.mjs` reads. Two grids (what ruins a kind of component, what a
 * monster type's harvester needs) and four prose reads (identifying, valuing,
 * harvesting time, storing). Geometry and anchors only; every row, label and
 * figure is read from the Judge's own copy at import (docs/importer/PIPELINE.md).
 *
 * Nothing here is per monster: the per-monster catalogue that follows these pages
 * is the monster import's. An anchor is the clause around a figure, never the
 * figure, and a name list is cut where its sentence ends so the names come from
 * the page.
 */

/** The two-column page's left and right halves, below the grids the page opens on. */
const LEFT = { xMin: 40, xMax: 299 };
const RIGHT = { xMin: 300, xMax: 600 };

/** Where a run of proficiency names ends: at the word "proficiency" or "throw" that follows the last. */
const NAMES_UNTIL = "\\s(?:proficiency|throw)";

/** The harvest extractions, under the `harvest` document id. */
export const harvestExtractions = {
  harvest: {
    pages: "MM 366, 371-372",
    tables: {
      // The ruinous-effects grid: a row per kind of component, its cell kept as
      // printed. The kind's label is the row's key and, as printed, its label.
      harvestParts: {
        shape: "gridRows",
        book: "mm",
        printedPage: 371,
        locate: "Ruining Special",
        column: { xMin: 255, xMax: 600, yMin: 108, yMax: 185 },
        labelMaxX: 400,
        smallCaps: 1.5,
        labelGap: 1,
        keyByLabel: true,
        rawLabel: true,
        cellColumns: [{ key: "ruinedBy", x: 400, w: 200, row: true, pattern: "raw", joinGap: 1 }],
        rows: Array.from({ length: 10 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z]", optional: true })),
      },
      // The prerequisite-proficiencies grid: a row per monster type, its cell
      // kept as printed text; reading the cell into fields is the procedure's.
      harvestPrereq: {
        shape: "gridRows",
        book: "mm",
        printedPage: 372,
        locate: "Harvesting Proficienci",
        column: { xMin: 40, xMax: 299, yMin: 118, yMax: 245 },
        labelMaxX: 95,
        smallCaps: 1.5,
        labelGap: 1,
        keyByLabel: true,
        rawLabel: true,
        cellColumns: [{ key: "requires", x: 95, w: 200, row: true, pattern: "raw", joinGap: 1 }],
        rows: Array.from({ length: 16 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z]", optional: true })),
      },
      // The identifying paragraphs: the proficiencies they name, the turns of an
      // attempt, and the die and result of the unusual-component roll.
      componentIdentify: {
        shape: "proseValues",
        book: "mm",
        printedPage: 371,
        locate: "Identifying Special",
        column: LEFT,
        yMin: 235,
        yMax: 510,
        values: [
          { key: "proficiencies", find: "adventurers with", take: "nounList", until: NAMES_UNTIL, span: 160 },
          { key: "turns", find: "each attempt requires", take: "wordInt", span: 12 },
          { key: "unusualDie", findRe: "arcane factors\\.\\s*roll\\s*(\\d+d\\d+)", group: 1, take: "text" },
          { key: "unusualOn", findRe: "arcane factors\\.\\s*roll\\s*\\d+d\\d+;\\s*on a natural\\s*(\\d+)", group: 1, take: "int" },
        ],
      },
      // The mundane parts' value-identifying line: the two proficiencies it
      // names, as the page prints them.
      valueIdentify: {
        shape: "proseValues",
        book: "mm",
        printedPage: 366,
        locate: "identify the value of a",
        locateBare: true,
        column: LEFT,
        yMin: 190,
        yMax: 240,
        values: [
          { key: "first", findRe: "parts with an? ([a-z]+(?: [a-z]+)?) proficiency throw", group: 1, take: "text" },
          { key: "second", findRe: "proficiency throw or an? ([a-z]+(?: [a-z]+)?) throw", group: 1, take: "text" },
        ],
      },
      // The harvesting-with-proficiencies paragraphs: the kinds they name as
      // needing none, and the turn figures (an open harvest, a rate by value, a
      // minimum).
      harvestTime: {
        shape: "proseValues",
        book: "mm",
        printedPage: 371,
        locate: "Harvesting with Proficiencies",
        column: RIGHT,
        yMin: 580,
        values: [
          { key: "freeParts", find: "with proficiencies", take: "nounList", until: "\\scan be harvested", span: 120 },
          { key: "freeTurns", find: "it requires", take: "wordInt", span: 12 },
          { key: "perValue", find: "turn per", take: "gp", span: 12 },
          { key: "minTurns", find: "(minimum", take: "wordInt", span: 8 },
        ],
      },
      // The storing paragraphs and the great-souled note: the loss chance and
      // its distance, the turns outside a jar, the jar's price and the value a
      // stone of jar holds, and the great-souled multiple.
      componentKeep: {
        shape: "proseValues",
        book: "mm",
        printedPage: 372,
        locate: "Storing Special",
        values: [
          { key: "lossPct", find: "cumulative", take: "pct", span: 8 },
          { key: "lossFeet", find: "chance per", take: "int", span: 8 },
          { key: "lossTurns", find: "lose its value in", take: "wordInt", span: 12 },
          { key: "jarCost", find: "metamphora cost", take: "gp", span: 10 },
          { key: "jarStoneGp", find: "stone for every", take: "gp", span: 10 },
          { key: "greatSouledTimes", find: "components are worth", take: "times", span: 14 },
        ],
      },
    },
  },
};
