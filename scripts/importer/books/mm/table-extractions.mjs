import { statedTables } from "./table-extractions-stated.mjs";

/**
 * The Monstrous Manual's table extraction map for the `monsters` document: the
 * beastman organisation of MM pp. 47 and 54-57, the village makeup, leader,
 * special-troop and tribal-trait grids, which
 * `monsters/organisation.mjs` reads; and the Strength modifier grid of a
 * monster's natural attacks (MM p. 349), which `monsters/strength-attack.mjs`
 * reads; and the paragraphs read by position (`table-extractions-stated.mjs`). Geometry and anchors only; every figure, row and label is read from
 * the Judge's own copy at import (docs/importer/PIPELINE.md).
 *
 * The document's other extractions wait in the shared `table-extractions.mjs`, whose
 * `source.pages` covers the pages they read, so this folder's `pages` adds the
 * pages only these read. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

// The beastman organisation grids (MM pp. 55, 57). The paragraphs beneath them
// (`table-extractions-stated.mjs`) are keyed by the same labels. Nothing in this block is named by the
// extraction: row keys are minted from the printed labels (`keyByLabel`), column
// keys from the printed header words (`headerColumns`, which are the family
// template's Variant option keys), and the specs are a generic run longer than
// any table.
const BEASTMAN_TROOP_GRID = {
  shape: "gridRows",
  book: "mm",
  printedPage: 55,
  locate: "Beastman Special Troops",
  column: { xMin: 60, xMax: 590, yMin: 85, yMax: 190 },
  labelMaxX: 150,
  smallCaps: 1.5,
  labelGap: 1,
  keyByLabel: true,
  headerColumns: { labelRe: "^role$", cellPattern: "rollBand" },
  rows: Array.from({ length: 14 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z][a-z -]*$", optional: true })),
};
const BEASTMAN_TRAIT_GRID = {
  shape: "gridRows",
  book: "mm",
  printedPage: 57,
  locate: "Beastman Tribal Traits",
  column: { xMin: 60, xMax: 590, yMin: 92, yMax: 226 },
  labelMaxX: 150,
  smallCaps: 1.5,
  labelGap: 1,
  keyByLabel: true,
  headerColumns: { labelRe: "^trait$", cellPattern: "rollBand" },
  rows: Array.from({ length: 16 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z][a-z -]*$", optional: true })),
};

/**
 * The Monstrous Manual's contribution, `{docId: {pages, tables}}`: the
 * beastman organisation tables and the paragraph extractions bound to their rows,
 * and the training roles.
 */
// The humanoids' own load ladder, the paragraph under the normal load entry (MM
// Overview p. 13): three steps past the normal load, each the load it reaches
// (the first as the part added to the normal load, the others as its multiple)
// and the share of speed kept. The steps are printed one sentence each, in a
// row, so a sentence elsewhere that opens the same way is no step.
// `lib/load-rule.mjs` reads it for a humanoid.
const LOAD_STEP = "carry\\s*up\\s*to([^.]+?)their\\s*normal\\s*load\\s*at\\s*([a-z][a-z-]*?)\\s*movement";
const LOAD_LADDER = [LOAD_STEP, LOAD_STEP, LOAD_STEP].join("\\.[^.]*?");
const QUARTER = 0.25;
/**
 * The shares a page may write as one word, hyphen and all.
 * @type {Readonly<Record<string, number>>}
 */
const SHARE_WORDS = Object.freeze({ "one-quarter": QUARTER, "half": QUARTER + QUARTER, "one-half": QUARTER + QUARTER, "three-quarters": 1 - QUARTER });
const HUMANOID_LOAD = {
  shape: "proseValues",
  book: "mm",
  printedPage: 13,
  locate: "can carry a maximum of",
  values: ["step1Extra", "step1Speed", "step2Multiple", "step2Speed", "step3Multiple", "step3Speed"].map((key, i) => ({
    key, findRe: LOAD_LADDER, group: i + 1,
    ...(key.endsWith("Speed") ? { words: SHARE_WORDS } : { take: key.endsWith("Multiple") ? "times" : "fractionWord" }),
  })),
};

export const tableExtractions = {
  monsters: {
    pages: "MM 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 207, 217, 219, 221, 225, 226, 228, 230, 231, 244, 355, 356",
    tables: {
      humanoidLoad: HUMANOID_LOAD,
      // The beastman organisation tables (MM pp. 54-55, 57). Each is a grid of
      // option rows by breed columns, and nothing in it is named here: the row
      // keys are minted from the printed labels (`keyByLabel`), the column keys
      // from the printed header words (`headerColumns`, which are the family
      // template's Variant option keys), and the specs are a generic run longer
      // than any table. A cell the page prints as a dash reads null.
      // `monsters/organisation.mjs` reads them.
      //
      // The village makeup: what a village holds, one row per kind of
      // inhabitant, a cell per breed, kept as printed text. The page stacks the
      // breeds in two blocks of three, each under its own header.
      beastmanVillage: {
        shape: "gridRows",
        book: "mm",
        printedPage: 54,
        locate: "Beastman Village Makeup",
        column: { xMin: 40, xMax: 600, yMin: 322, yMax: 518 },
        labelMaxX: 115,
        smallCaps: 1.5,
        labelGap: 1,
        keyByLabel: true,
        headerColumns: { labelRe: "^inhabitants$", cellPattern: "raw" },
        rows: Array.from({ length: 14 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z][a-z -]*$", optional: true })),
      },
      // The leader table: a rank per row, and per breed its armour class with
      // the armour in brackets, its Hit Dice and hit points, and its damage die
      // and modifier (`leaderStats`). Each cell prints over three lines with
      // the rank on the middle one, and the page stacks the breeds in two
      // blocks of three. These leaders are a grade apart from the breed pages'
      // own: a separate table, never a replacement.
      beastmanLeaders: {
        shape: "gridRows",
        book: "mm",
        printedPage: 54,
        locate: "Beastman Champion and Chieftain Characteristics",
        column: { xMin: 40, xMax: 600, yMin: 535, yMax: 748 },
        labelMaxX: 115,
        smallCaps: 1.5,
        labelGap: 1,
        wrapRows: { centered: true, tol: 12 },
        keyByLabel: true,
        headerColumns: { labelRe: "^leader\\s*type$", cellPattern: "leaderStats" },
        rows: Array.from({ length: 8 }, (_, i) => ({ key: `row${i + 1}`, labelRe: "^[a-z][a-z -]*$", optional: true })),
      },
      // The special-troop table: a troop role per row, and per breed the band of
      // the roll that picks it (`rollBand`: `{min, max}`, a lone figure both).
      beastmanSpecialTroops: BEASTMAN_TROOP_GRID,
      // The tribal-trait table: a trait per row, read as the special troops are.
      beastmanTraits: BEASTMAN_TRAIT_GRID,
      ...statedTables,
      // The Strength modifiers for a monster's natural attacks (MM Rules
      // p. 349, Attributes for Monsters): an attribute score down the side, a
      // band of the attack's average damage across the top, the attack-throw
      // and damage modifier in each cell. The header row is read as a row
      // (`header: true`), so which band each column stands for is the page's,
      // each header cell a two-line label joined whole; every other row is
      // keyed by its own label (`keyByLabel`), the score. The window ends above
      // the worked examples. `monsters/strength-attack.mjs` reads the bands and
      // the cells.
      strengthAttack: {
        shape: "gridRows",
        book: "mm",
        printedPage: 349,
        locate: "Monster Attack Throw",
        column: { xMin: 70, xMax: 310, yMin: 462, yMax: 672 },
        labelMaxX: 115,
        keyByLabel: true,
        wrapRows: { centered: true },
        cellColumns: [
          { key: "col1", x: 125, w: 33, row: true },
          { key: "col2", x: 160, w: 30, row: true },
          { key: "col3", x: 197, w: 30, row: true },
          { key: "col4", x: 232, w: 38, row: true },
          { key: "col5", x: 273, w: 37, row: true },
        ],
        rows: [
          { key: "header", labelRe: "^a\\s*t\\s*t\\s*r", cellPattern: "raw", set: { header: true } },
          ...Array.from({ length: 24 }, (_, i) => ({ key: `score${i + 1}`, labelRe: "^\\d+$", optional: true, cellPattern: "intDash" })),
        ],
      },
    },
  },
};
