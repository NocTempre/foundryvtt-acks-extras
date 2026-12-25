// @ts-check
/**
 * The Revised Rulebook's table extraction map for what a defeated monster is
 * worth by its Hit Dice, recovered treasure by its gold (RR p. 310), a dead character's wait (RR p. 311), and what
 * a month of campaign income teaches (RR pp. 423-425). Anchors only: every figure is read from
 * the Judge's own copy at import, and `experience-binding.mjs` assembles them.
 * The document's other extractions are in the shared `table-extractions.mjs`.
 */

/** The last Hit Die the page prints, and the last with a row of its own for a hit-point bonus. */
const LAST_ROW = 21;
const LAST_PLUS = 7;

/** Under one die, then each whole Hit Die, its `Plus` row beside it where the page has one. */
const MONSTER_XP_ROWS = [
  { key: "under1", labelRe: "^Less" },
  ...Array.from({ length: LAST_ROW }, (_, i) => i + 1).flatMap((n) => [
    { key: `hd${n}`, labelRe: `^${n}\\s*\\*?$` },
    ...(n <= LAST_PLUS ? [{ key: `hd${n}Plus`, labelRe: `^${n}\\s*\\+$` }] : []),
  ]),
];

/** The levels the threshold table prints a row for. */
const THRESHOLD_LEVELS = 14;

/** The Revised Rulebook's contribution for `experience`, `{docId: {pages, tables}}`. */
export const experienceExtractions = {
  experience: {
    pages: "RR 310-311, 423-425",
    tables: {
      // The window keeps the left column's prose off the rows.
      monsterXpRaw: {
        shape: "gridRows",
        printedPage: 310,
        locate: "XP/Ability",
        column: { xMin: 300, xMax: 560, yMin: 322, yMax: 675 },
        labelMaxX: 395,
        minCells: 2,
        rows: MONSTER_XP_ROWS,
        cellColumns: [
          { key: "base", x: 396, w: 60, pattern: "int", row: true },
          { key: "perAbility", x: 476, w: 60, pattern: "int", row: true },
        ],
      },
      // What recovered treasure is worth, and the least worth for its weight that counts.
      treasureXpProse: {
        shape: "proseValues",
        printedPage: 310,
        locate: "Non-Magical Treasure",
        column: { xMin: 40, xMax: 299 },
        values: [
          { key: "rate", findRe: "receive\\s+(\\d+)\\s+xp\\s+per\\s+1\\s+gold", group: 1, take: "int" },
          { key: "leastSpPerStone", findRe: "at\\s+least\\s+(\\d+)\\s*sp\\s+per\\s+stone", group: 1, take: "int" },
        ],
      },
      // How long a dead character may still be restored before its last experience goes to the reserve.
      reserveWaitProse: {
        shape: "proseValues",
        printedPage: 311,
        locate: "restored to life",
        column: { xMin: 40, xMax: 299 },
        values: [{ key: "unit", findRe: "restored\\s+to\\s+life\\s+within\\s+an?\\s+(\\w+)", group: 1, take: "wagePeriod" }],
      },
      // The footnote's figure for each die past the last row.
      monsterXpProse: {
        shape: "proseValues",
        printedPage: 310,
        locate: "XP/Ability",
        values: [{ key: "beyond", find: "add a cumulative", take: "int", span: 12 }],
      },
      // What a month's income must pass before it teaches anything, by class level.
      campaignThresholdRaw: {
        shape: "gridRows",
        printedPage: 423,
        locate: "Monthly XP Threshold",
        column: { xMin: 180, xMax: 310, yMin: 168, yMax: 330 },
        labelMaxX: 225,
        minCells: 1,
        rows: Array.from({ length: THRESHOLD_LEVELS }, (_, i) => ({ key: `level${i + 1}`, labelRe: `^${i + 1}$` })),
        cellColumns: [{ key: "gp", x: 255, w: 50, pattern: "int", row: true }],
      },
      // A stronghold's gold for each point, its builder's and a henchman's.
      constructionXpProse: {
        shape: "proseValues",
        printedPage: 423,
        locate: "Experience from Construction",
        column: { xMin: 40, xMax: 318 },
        values: [
          { key: "gpPerXp", findRe: "per\\s+(\\d+)\\s*gp\\s+spent\\s+constructing", group: 1, take: "int" },
          { key: "henchmanGpPerXp", findRe: "earns\\s+the\\s+henchman\\s+\\d+\\s+xp\\s+per\\s+(\\d+)\\s*gp", group: 1, take: "int" },
        ],
      },
      // What part of a hijink's gold teaches the one who did it.
      hijinkXpProse: {
        shape: "proseValues",
        printedPage: 423,
        locate: "Experience from Hijinks",
        column: { xMin: 318, xMax: 580 },
        values: [{ key: "percent", findRe: "earn\\s+xp\\s+equal\\s+to\\s+(\\d+)\\s*%", group: 1, take: "int" }],
      },
      // How a trading venture's profit is parted between those who own it and those who run it.
      ventureXpProse: {
        shape: "proseValues",
        printedPage: 424,
        locate: "mercantile income is positive",
        column: { xMin: 40, xMax: 300 },
        values: [
          { key: "owners", findRe: "(\\d+)\\s*%\\s+of\\s+the\\s+profit\\s+goes\\s+to\\s+the\\s+owner", group: 1, take: "int" },
          { key: "operators", findRe: "while\\s+(\\d+)\\s*%\\s+of\\s+the\\s+profit", group: 1, take: "int" },
        ],
      },
      // What an assistant learns of the research done, and what a breakthrough adds: the page's fraction and multiple of the research cost.
      researchXpProse: {
        shape: "proseValues",
        printedPage: 425,
        locate: "Experience from Magical Research",
        column: { xMin: 40, xMax: 318 },
        values: [
          { key: "assistant", findRe: "gains\\s+(\\d+)\\s*%\\s+of\\s+the\\s+magical", group: 1, take: "int" },
          { key: "minorPart", findRe: "minor\\s+breakthrough\\s+(\\d+)\\s*/", group: 1, take: "int" },
          { key: "minorWhole", findRe: "minor\\s+breakthrough\\s+\\d+\\s*/\\s*(\\d+)", group: 1, take: "int" },
          { key: "furthest", findRe: "evolutionary\\s+breakthrough\\s+(\\d+)\\s*×", group: 1, take: "int" },
        ],
      },
    },
  },
};
