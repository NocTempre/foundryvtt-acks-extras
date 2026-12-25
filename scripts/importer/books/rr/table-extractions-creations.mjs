// @ts-check
/**
 * The Revised Rulebook's table extraction map for making creatures by research
 * (the `creations` document, RR pp. 394-397) and for experimenting (the
 * `experiments` document, RR pp. 110, 408-420). Geometry and anchors only: every
 * cost, level, bonus, threshold and sentence is read from the Judge's own copy
 * at import (docs/importer/PIPELINE.md), and `transforms/creations.mjs` lays
 * them out. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

/** The page's own words around a figure, each kind of project printing the same ones. */
const COST_VALUES = [
  { key: "hdGp", findRe: "material cost:\\s*(\\d[\\d,]*gp) per hit die", group: 1, take: "gp" },
  { key: "minorGp", findRe: "additional (\\d[\\d,]*gp) per minor special", group: 1, take: "gp" },
  { key: "majorGp", findRe: "and (\\d[\\d,]*gp) per major special", group: 1, take: "gp" },
  { key: "raise", findRe: "increased by (\\+\\d+) for every (\\d[\\d,]*gp)", group: 1, take: "signed" },
  { key: "raisePer", findRe: "increased by (\\+\\d+) for every (\\d[\\d,]*gp)", group: 2, take: "gp" },
  { key: "bonusPer", findRe: "for every (\\d[\\d,]*gp) of value above", group: 1, take: "gp" },
  { key: "bonus", findRe: "receives a (\\+\\d+) bonus on his magic", group: 1, take: "signed" },
  { key: "bonusCap", findRe: "up to a max\\w* (\\+\\d+)", group: 1, take: "signed" },
];

/** The class level a kind of project needs. */
const LEVEL_VALUE = { key: "level", findRe: "spellcasters who reach (\\d+)", group: 1, take: "int" };

/** What a construct's passages print besides: the crafting class's level, and how the Hit Dice are bounded by the class level. */
const CONSTRUCT_VALUES = [
  LEVEL_VALUE,
  { key: "craftLevel", findRe: "constructs starting at (\\d+)", group: 1, take: "int" },
  { key: "hdTimes", findRe: "no more than (\\w+) his class level", group: 1, take: "times" },
];

/**
 * One passage of running text.
 * @param {{printedPage: number, locate: string, column?: {xMin: number, xMax: number}, colSplit?: number, values: object[]}} at
 */
const passage = (at) => ({ shape: "proseValues", locateBare: true, ...at });

/** What every grid of the section shares: small capitals and split runs joined, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1 };

/**
 * A run of label claims, each taking the next row whose label zone holds text, so the page's own rows fix how many are read.
 * @param {string} labelRe
 */
const labelRun = (labelRe) => Array.from({ length: 24 }, (_, i) => ({ key: `row${i + 1}`, labelRe, labelPattern: "labelText", optional: true }));

/**
 * A cell of a grid's row, read across its window.
 * @param {{key: string, x: number, w: number, pattern?: string, split?: object}} at
 */
const cell = (at) => ({ row: true, ...(at.split ? {} : { pattern: "raw" }), ...at });

/**
 * A table thrown on one die whose entries run over several lines, the die's figure on the middle one.
 * @param {{printedPage: number, locate: string, yMin: number, yMax: number, labelMaxX: number, cells: object[]}} at
 */
const thrownGrid = ({ printedPage, locate, yMin, yMax, labelMaxX, cells }) => ({
  ...GRID,
  printedPage,
  locate,
  rowTol: 3.5,
  column: { xMin: 40, xMax: 592, yMin, yMax },
  labelMaxX,
  wrapRows: { tol: 60, centered: true },
  rows: labelRun("^\\d+$"),
  cellColumns: cells,
});

/** A table's label zone and the windows of its columns: the outer pages set it further in than the inner ones. */
const VERSO = { labelMaxX: 78, mishaps: [{ key: "first", x: 83, w: 150 }, { key: "second", x: 235, w: 150 }, { key: "third", x: 388, w: 152 }], effect: [{ key: "words", x: 83, w: 465 }] };
const RECTO = { labelMaxX: 105, mishaps: [{ key: "first", x: 110, w: 150 }, { key: "second", x: 262, w: 150 }, { key: "third", x: 415, w: 152 }], effect: [{ key: "words", x: 110, w: 465 }] };

/** @typedef {{printedPage: number, locate: string, yMin: number, yMax: number}} GridAt */

/** @param {GridAt} at */
const sideOf = (at) => (at.printedPage % 2 === 0 ? VERSO : RECTO);

/**
 * A table of mishaps: a sentence for each degree beside each figure of the die.
 * @param {GridAt} at
 */
const mishapGrid = (at) => thrownGrid({ ...at, labelMaxX: sideOf(at).labelMaxX, cells: sideOf(at).mishaps.map(cell) });

/**
 * The dice a table of mishaps sends its maker to another table with, a cell cut where it names that table.
 * @param {GridAt} at
 * @param {string} other a word of the other table's name
 */
const sentGrid = (at, other) => thrownGrid({
  ...at,
  labelMaxX: sideOf(at).labelMaxX,
  cells: sideOf(at).mishaps.map(({ key, x, w }) => cell({ key: `${key}Cut`, x, w, split: { at: `\\b[Rr]oll (?=[^.]*${other})`, parts: [{ key: `${key}Before` }, { key: `${key}Dice`, pattern: "diceFormula" }] } })),
});

/**
 * Every read of one kind's mishaps: the sentences, then the dice they send to the mutations, and to the signatures where the page does.
 * @param {string} kind
 * @param {GridAt} at
 * @param {{signatures?: boolean}} [how]
 */
const mishapReads = (kind, at, { signatures = false } = {}) => ({
  [`${kind}MishapGrid`]: mishapGrid(at),
  [`${kind}MutationDice`]: sentGrid(at, "mutation"),
  ...(signatures ? { [`${kind}SignatureDice`]: sentGrid(at, "signature") } : {}),
});

/**
 * A table thrown on one die with one sentence to a figure.
 * @param {GridAt} at
 */
const effectGrid = (at) => thrownGrid({ ...at, labelMaxX: sideOf(at).labelMaxX, cells: sideOf(at).effect.map(cell) });

/** The breakthroughs' columns, one for each degree. */
const DEGREES = [{ key: "first", x: 198, w: 114 }, { key: "second", x: 312, w: 116 }, { key: "third", x: 429, w: 140 }];

/**
 * One degree's cell of the breakthroughs as its figures: how many abilities, then the dice they are thrown on.
 * @param {{key: string, x: number, w: number}} at
 */
const degreeFigures = ({ key, ...at }) => cell({ key: `${key}Throw`, ...at, split: { at: "\\(", parts: [{ key: `${key}Count`, pattern: "int" }, { key: `${key}Dice`, pattern: "diceFormula" }] } });

/**
 * The breakthroughs' grid, read once for its words and once for its figures, since a cell's text is claimed by one read.
 * @param {(at: {key: string, x: number, w: number}) => object} read
 */
const resultGridOf = (read) => ({
  ...GRID,
  printedPage: 409,
  locate: "Results of Breakthroughs",
  column: { xMin: 72, xMax: 592, yMin: 658, yMax: 736 },
  labelMaxX: 190,
  rows: labelRun("\\S"),
  cellColumns: DEGREES.map(read),
});

/** The Revised Rulebook's contribution for `creations` and `experiments`, `{docId: {pages, tables}}`. */
export const creationExtractions = {
  creations: {
    pages: "RR 394-397",
    tables: {
      designProse: passage({
        printedPage: 394,
        locate: "Designing Constructs",
        values: [...CONSTRUCT_VALUES, ...COST_VALUES, { key: "sample", findRe: "from a sample, he gains a (\\+\\d+)", group: 1, take: "signed" }],
      }),
      constructProse: passage({
        printedPage: 395,
        locate: "Manufacturing Constructs",
        column: { xMin: 60, xMax: 325 },
        colSplit: 325,
        values: [...CONSTRUCT_VALUES, ...COST_VALUES],
      }),
      progenitorProse: passage({
        printedPage: 395,
        locate: "Manufacturing Constructs",
        column: { xMin: 325, xMax: 592 },
        values: [
          LEVEL_VALUE,
          { key: "majors", findRe: "have more than (\\w+) major special", group: 1, take: "wordInt" },
          { key: "minorsPerMajor", findRe: "(\\w+) minor special\\s+abilities \\(#\\) count as", group: 1, take: "wordInt" },
        ],
      }),
      crossbreedProse: passage({ printedPage: 396, locate: "Performing Necromancy", column: { xMin: 299, xMax: 592 }, values: COST_VALUES }),
      undeadProse: passage({ printedPage: 396, locate: "Performing Necromancy", column: { xMin: 299, xMax: 592 }, values: [LEVEL_VALUE] }),
      necromancyProse: passage({
        printedPage: 397,
        locate: "Learning Ritual Spells",
        column: { xMin: 60, xMax: 322 },
        colSplit: 322,
        values: [...COST_VALUES, { key: "unwillingRaise", findRe: "increased by (\\+\\d+) for every", occurrence: 2, group: 1, take: "signed" }],
      }),
    },
  },
  experiments: {
    pages: "RR 110, 408-420",
    tables: {
      abilityProse: passage({
        printedPage: 110,
        locate: "Experimenting",
        values: [
          { key: "levels", findRe: "as if he were (\\w+) class levels higher", group: 1, take: "wordInt" },
          { key: "failMax", findRe: "when experimenting on an unmodified roll of \\d+\\s*\\W\\s*(\\d+)", group: 1, take: "int" },
        ],
      }),
      advantageProse: passage({
        printedPage: 408,
        locate: "Experimental Advantage",
        colSplit: 320,
        values: [
          { key: "haste", findRe: "haste (\\w+) the research rate", group: 1, take: "times" },
          { key: "efficiency", findRe: "efficiency (\\w+) the value", group: 1, take: "times" },
          { key: "insight", findRe: "insight grants a (\\+\\d+)", group: 1, take: "signed" },
        ],
      }),
      assistantProse: passage({
        printedPage: 409,
        locate: "Research assistants aiding an experiment",
        column: { xMin: 325, xMax: 592 },
        values: [1, 2].map((occurrence) => ({ key: `mishap${occurrence}`, findRe: "affected by the equivalent ([a-z]+) mishap", occurrence, group: 1, take: "text" })),
      }),
      methodGrid: {
        ...GRID,
        printedPage: 409,
        locate: "Breakthrough Table",
        column: { xMin: 72, xMax: 312, yMin: 352, yMax: 390 },
        labelMaxX: 137,
        rows: labelRun("\\S"),
        cellColumns: [{ key: "advantages", x: 138, w: 54, pattern: "int" }, { key: "mishap", x: 194, w: 80 }, { key: "level", x: 274, w: 14, pattern: "int" }].map(cell),
      },
      degreeGrid: {
        ...GRID,
        printedPage: 409,
        locate: "Breakthrough Table",
        column: { xMin: 72, xMax: 592, yMin: 588, yMax: 622 },
        labelMaxX: 190,
        rows: labelRun("\\S"),
        cellColumns: [{ key: "over", x: 198, w: 150, pattern: "int" }, { key: "level", x: 487, w: 20, pattern: "int" }].map(cell),
      },
      resultGrid: resultGridOf(cell),
      resultFigures: resultGridOf(degreeFigures),
      ...mishapReads("design", { printedPage: 412, locate: "Construction Design Mishaps", yMin: 281, yMax: 722 }, { signatures: true }),
      ...mishapReads("construct", { printedPage: 413, locate: "Construction Creation Mishaps", yMin: 281, yMax: 745 }),
      ...mishapReads("crossbreed", { printedPage: 414, locate: "Crossbreeding Mishaps", yMin: 118, yMax: 590 }),
      ...mishapReads("item", { printedPage: 415, locate: "Magic Item Creation and Ritual Spell Casting Mishaps", yMin: 118, yMax: 540 }, { signatures: true }),
      ...mishapReads("necromancy", { printedPage: 416, locate: "Necromancy Mishaps", yMin: 313, yMax: 745 }),
      ...mishapReads("spell", { printedPage: 417, locate: "Spell Research and Ritual Spell Research Mishaps", yMin: 313, yMax: 730 }, { signatures: true }),
      mutationGrid: effectGrid({ printedPage: 418, locate: "Magical Mutations Sub-Table", yMin: 107, yMax: 565 }),
      signatureGrid: effectGrid({ printedPage: 419, locate: "Spell Signatures Sub-Table", yMin: 107, yMax: 570 }),
      abilityGrid: effectGrid({ printedPage: 420, locate: "Unexpected Abilities", yMin: 107, yMax: 658 }),
    },
  },
};
