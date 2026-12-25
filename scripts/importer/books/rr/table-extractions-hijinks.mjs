// @ts-check
/**
 * The Revised Rulebook's table extraction map for the `hijinks` document: the
 * hideouts and hijinks of a syndicate (RR pp. 360-369). Geometry and anchors
 * only: every name, dice formula, sum and band is read from the Judge's own
 * copy at import (docs/importer/PIPELINE.md), and `transforms/hijinks.mjs` lays
 * them out as the tables the Hijinks tab reads. A file here never imports
 * another book's folder or `table-extractions.mjs`.
 */

/**
 * A generic run of label claims: each spec takes the next row whose label zone holds text, so the page's own rows fix how many are read.
 * @param {{prefix: string, count: number}} run
 */
const labelRun = ({ prefix, count }) => Array.from({ length: count }, (_, i) => ({ key: `${prefix}${i + 1}`, labelRe: "\\S", labelPattern: "labelText", optional: true }));

/** What every grid of the section shares: small capitals and split runs joined, and a header the locator need not name exactly. */
const GRID = { shape: "gridRows", locateBare: true, smallCaps: 2, labelGap: 1, joinGap: 1 };

/** The two text columns of an odd page and of an even one. */
const COLUMNS = Object.freeze({ odd: [{ xMin: 68, xMax: 316 }, { xMin: 322, xMax: 592 }], even: [{ xMin: 40, xMax: 298 }, { xMin: 299, xMax: 592 }] });

/**
 * One stretch of a page's column, read for `values`.
 * @param {{printedPage: number, side: 0 | 1, yMin: number, yMax: number}} at the page, which of its two columns, and where the stretch opens and ends down it
 * @param {object[]} values
 */
const stretch = ({ printedPage, side, yMin, yMax }, values) => ({ shape: "proseValues", printedPage, locate: "hijink", locateBare: true, column: COLUMNS[printedPage % 2 ? "odd" : "even"][side], yMin, yMax, values });

/** The printed sentence a pattern captures. */
const printed = (/** @type {string} */ key, /** @type {string} */ findRe, group = 1) => ({ key, findRe, group, take: "printed" });

/** The skills that help a hijink, and what a victim, a named prize or a bigger haul changes. */
const SKILLS = [
  printed("aids", "bonus on his throw(?: to [a-z ]+)?: ([^.]+)\\."),
  { key: "aidBonus", findRe: "special \\+(\\d+) bonus", group: 1, take: "int" },
  { key: "particular", findRe: "particular (?:item|type)[^.]*(?:\\([^)]*\\)[^.]*)?by taking a -(\\d+) penalty", group: 1, take: "int" },
  { key: "extraPenalty", findRe: "more(?: cargo)? by taking a -(\\d+) penalty", group: 1, take: "int" },
  { key: "payZeroGp", findRe: "purposes of bounties \\((\\d+)gp\\)", group: 1, take: "int" },
  { key: "victimPenalty", findRe: "-(\\d+) penalty on the proficiency throw per each level of the victim", group: 1, take: "int" },
];
/** The crimes a caught perpetrator may be charged with, as its die gives them; or the one crime always charged. */
const CHARGES = [
  printed("charge1", "\\d+d\\d+ roll: ([a-z ]+) \\("),
  printed("charge2", "\\d+d\\d+ roll: [a-z ]+ \\([^)]+\\),? (?:or )?([a-z ]+) \\("),
  printed("charge3", "\\d+d\\d+ roll: [a-z ]+ \\([^)]+\\),? (?:or )?[a-z ]+ \\([^)]+\\),? (?:or )?([a-z ]+) \\("),
  printed("charge", "the charge is(?: always)? ([a-z ]+)\\."),
];

/** Where each row of the punishments grid (RR 368) opens and ends down the page: its labels wrap and its cells are centred apart from them. */
const PUNISHMENT_ROWS = Object.freeze([{ yMin: 102, yMax: 121 }, { yMin: 121, yMax: 142 }, { yMin: 142, yMax: 171 }, { yMin: 171, yMax: 201 }, { yMin: 201, yMax: 230 }, { yMin: 230, yMax: 259 }, { yMin: 259, yMax: 289 }, { yMin: 289, yMax: 318 }, { yMin: 318, yMax: 347 }, { yMin: 347, yMax: 386 }, { yMin: 386, yMax: 424 }]);

/**
 * One punishment of a row: its words, cut before the coin a line names, which is kept apart as the fine.
 * @param {{key: string, x: number, w: number}} cell
 */
const penalty = ({ key, x, w }) => ({ key, x, w, row: true, split: { at: "(?<![\\d,])(?=\\d[\\d,]*gp)", parts: [{ key }, { key: `${key}Fine` }] } });

/**
 * One row of the punishments grid: its crimes and the three punishments, each cell's lines joined.
 * @param {{yMin: number, yMax: number}} rows
 */
const punishment = ({ yMin, yMax }) => ({
  ...GRID,
  printedPage: 368,
  locate: "Retribution by Crime",
  column: { xMin: 45, xMax: 592, yMin, yMax },
  labelMaxX: 108,
  wrapRows: { centered: true, tol: 40 },
  rows: labelRun({ prefix: "crime", count: 4 }),
  cellColumns: [{ key: "punitive", x: 109, w: 160 }, { key: "standard", x: 270, w: 134 }, { key: "lesser", x: 405, w: 186 }].map(penalty),
});

/** Where the table of outcomes prints what a hijink brings. */
const OUTCOME = Object.freeze({ x: 218, w: 370 });

/**
 * The table of hijink outcomes (RR 361), read into these cells.
 * @param {object[]} cellColumns
 */
const outcomes = (cellColumns) => ({ ...GRID, printedPage: 361, locate: "Hijink Outcomes", column: { xMin: 70, xMax: 592, yMin: 101, yMax: 272 }, labelMaxX: 152, rows: labelRun({ prefix: "hijink", count: 15 }), cellColumns });

/** The weights the page lists crimes under, and the sentence that lists them: the crimes and the weight of each in turn. */
const SEVERITIES = Object.freeze(["1", "2", "3", "4", "5", "6", "7"]);
const SEVERITY = `the worse the penalty\\. ${SEVERITIES.map(() => "(\\D+?) -?(\\d+)").join("; ")}`;

/** The Revised Rulebook's contribution for `hijinks`, `{docId: {pages, tables}}`. */
export const hijinksExtractions = {
  hijinks: {
    pages: "RR 360-369",
    tables: {
      hideoutGrid: {
        ...GRID,
        printedPage: 360,
        locate: "Membership",
        column: { xMin: 45, xMax: 296 },
        startAfter: "Membership",
        stopAt: "EXAMPLE",
        labelMaxX: 98,
        rows: labelRun({ prefix: "class", count: 6 }),
        cellColumns: [
          { key: "members", x: 98, w: 66, pattern: "raw", row: true },
          { key: "valueGp", x: 164, w: 62, pattern: "raw", row: true },
          { key: "level", x: 226, w: 60, pattern: "raw", row: true },
        ],
      },
      outcomeGrid: outcomes([{ key: "skill", x: 152, w: 66, pattern: "raw", row: true }, { key: "outcome", ...OUTCOME, pattern: "raw", row: true }]),
      // The same cells cut where the page multiplies a die by its coin, and where it names the boss's share.
      outcomePayGrid: outcomes([{ key: "pay", ...OUTCOME, row: true, split: { at: "\\s*×\\s*", parts: [{ key: "first" }, { key: "times" }] } }]),
      outcomeShareGrid: outcomes([{ key: "pay", ...OUTCOME, row: true, split: { at: "payout of (?=\\d+%)", parts: [{ key: "goods" }, { key: "share" }] } }]),
      arsonSkills: stretch({ printedPage: 363, side: 0, yMin: 600, yMax: 720 }, SKILLS),
      arsonCharges: stretch({ printedPage: 363, side: 1, yMin: 78, yMax: 100 }, CHARGES),
      assassinating: stretch({ printedPage: 363, side: 1, yMin: 104, yMax: 492 }, [...SKILLS, ...CHARGES]),
      carousing: stretch({ printedPage: 364, side: 0, yMin: 80, yMax: 352 }, [...SKILLS, ...CHARGES]),
      carousingHasty: stretch({ printedPage: 364, side: 0, yMin: 500, yMax: 765 }, [{ key: "chance", findRe: "only a (\\d+)% chance", group: 1, take: "int" }]),
      escaping: stretch({ printedPage: 364, side: 1, yMin: 80, yMax: 440 }, SKILLS),
      infiltrating: stretch({ printedPage: 364, side: 1, yMin: 440, yMax: 765 }, [...SKILLS, ...CHARGES]),
      kidnapping: stretch({ printedPage: 365, side: 0, yMin: 80, yMax: 346 }, [...SKILLS, ...CHARGES]),
      racketeering: stretch({ printedPage: 365, side: 0, yMin: 350, yMax: 550 }, [...SKILLS, ...CHARGES, { key: "againstAc", findRe: "attack throw against ac (\\d+)", group: 1, take: "int" }, { key: "hastyGp", findRe: "perpetrator extorts (\\d+)gp per class level", group: 1, take: "int" }]),
      sabotaging: stretch({ printedPage: 365, side: 0, yMin: 550, yMax: 765 }, SKILLS),
      slandering: stretch({ printedPage: 365, side: 1, yMin: 150, yMax: 322 }, [...SKILLS, ...CHARGES]),
      smuggling: stretch({ printedPage: 365, side: 1, yMin: 384, yMax: 646 }, [...SKILLS, ...CHARGES]),
      soliciting: stretch({ printedPage: 366, side: 0, yMin: 240, yMax: 442 }, [...SKILLS, ...CHARGES, printed("hastyDice", "perpetrator earns (\\d+d\\d+)gp per class level")]),
      spying: stretch({ printedPage: 366, side: 0, yMin: 442, yMax: 530 }, SKILLS),
      spyingCharges: stretch({ printedPage: 366, side: 1, yMin: 80, yMax: 124 }, CHARGES),
      stealing: stretch({ printedPage: 366, side: 1, yMin: 402, yMax: 642 }, [...SKILLS, ...CHARGES]),
      subverting: stretch({ printedPage: 367, side: 0, yMin: 200, yMax: 340 }, SKILLS),
      treasureHunting: stretch({ printedPage: 367, side: 0, yMin: 340, yMax: 524 }, [...SKILLS, ...CHARGES]),
      // What a member who is given no hijink pays the boss (RR 361).
      tributeGrid: {
        ...GRID,
        printedPage: 361,
        locate: "Monthly Member Tribute",
        column: { xMin: 176, xMax: 300, yMin: 402, yMax: 502 },
        labelMaxX: 240,
        rows: labelRun({ prefix: "level", count: 9 }),
        cellColumns: [{ key: "gp", x: 240, w: 58, pattern: "raw", row: true }],
      },
      // How long each part of a hijink takes, by the perpetrator's level (RR 362).
      timesGrid: {
        ...GRID,
        printedPage: 362,
        locate: "Laying Low",
        column: { xMin: 45, xMax: 592, yMin: 110, yMax: 146 },
        labelMaxX: 150,
        rows: labelRun({ prefix: "band", count: 3 }),
        cellColumns: [
          { key: "plan", x: 160, w: 90, pattern: "raw", row: true },
          { key: "ongoing", x: 354, w: 100, pattern: "raw", row: true },
          { key: "low", x: 455, w: 110, pattern: "raw", row: true },
        ],
      },
      // How long each crime waits for its trial (RR 367).
      waitGrid: {
        ...GRID,
        printedPage: 367,
        locate: "Awaiting Trial",
        column: { xMin: 330, xMax: 592, yMin: 92, yMax: 192 },
        labelMaxX: 512,
        rows: labelRun({ prefix: "crime", count: 9 }),
        cellColumns: [{ key: "time", x: 513, w: 78, row: true, split: { at: "\\s", parts: [{ key: "time" }, { key: "unit", pattern: "wagePeriod" }] } }],
      },
      verdictGrid: {
        ...GRID,
        printedPage: 367,
        locate: "Awaiting Trial",
        column: { xMin: 330, xMax: 592, yMin: 526, yMax: 584 },
        labelMaxX: 425,
        rows: labelRun({ prefix: "band", count: 5 }),
        cellColumns: [{ key: "result", x: 426, w: 160, pattern: "raw", row: true }],
      },
      managementGrid: {
        ...GRID,
        printedPage: 369,
        locate: "Criminal Guild",
        column: { xMin: 325, xMax: 592, yMin: 366, yMax: 422 },
        labelMaxX: 435,
        rows: labelRun({ prefix: "band", count: 5 }),
        cellColumns: [{ key: "result", x: 436, w: 150, pattern: "raw", row: true }],
      },
      ...Object.fromEntries(PUNISHMENT_ROWS.map((rows, i) => [`punishment${i + 1}`, punishment(rows)])),
      sabotagingCharge: stretch({ printedPage: 365, side: 1, yMin: 80, yMax: 142 }, [printed("charge", "supplies, the charge is ([a-z ]+)\\.")]),
      feeProse: stretch({ printedPage: 361, side: 0, yMin: 540, yMax: 600 }, [{ key: "feeZeroGp", find: "the fee is", take: "gp", span: 20 }]),
      hasteProse: stretch({ printedPage: 362, side: 0, yMin: 280, yMax: 334 }, [{ key: "dayPenalty", findRe: "penalty of -(\\d+) to his proficiency throw per day", group: 1, take: "int" }]),
      crewProse: stretch({ printedPage: 362, side: 1, yMin: 390, yMax: 424 }, [{ key: "crewPenalty", findRe: "impose a -(\\d+) penalty each", group: 1, take: "int" }]),
      ruffianProse: stretch({ printedPage: 363, side: 0, yMin: 505, yMax: 562 }, [
        { key: "ruffianBonus1", findRe: "a \\+(\\d+) bonus", group: 1, take: "int" },
        { key: "ruffianLevel1", findRe: "from (\\d+)\\D+to \\d+\\D+level and", group: 1, take: "int" },
        { key: "ruffianBonus2", findRe: "and \\+(\\d+) bonus from", group: 1, take: "int" },
        { key: "ruffianLevel2", findRe: "and \\+\\d+ bonus from (\\d+)", group: 1, take: "int" },
      ]),
      chargeProse: stretch({ printedPage: 364, side: 0, yMin: 80, yMax: 352 }, [
        { key: "chargeDie", findRe: "(\\d+d\\d+) roll: ", group: 1, take: "dice" },
        { key: "chargeLow", findRe: "\\d+d\\d+ roll: [a-z ]+\\(\\d+\\s*[–-]\\s*(\\d+)\\)", group: 1, take: "int" },
        { key: "chargeMid", findRe: "\\d+d\\d+ roll: [a-z ]+\\([^)]+\\), [a-z ]+\\(\\d+\\s*[–-]\\s*(\\d+)\\)", group: 1, take: "int" },
      ]),
      caughtProse: stretch({ printedPage: 362, side: 1, yMin: 270, yMax: 312 }, [{ key: "hotBy", findRe: "fails by (\\d+) or more or is an unmodified \\d+\\s*[–-]\\s*(\\d+)", group: 1, take: "int" }, { key: "hotLow", findRe: "fails by (\\d+) or more or is an unmodified \\d+\\s*[–-]\\s*(\\d+)", group: 2, take: "int" }]),
      plainProse: stretch({ printedPage: 363, side: 0, yMin: 360, yMax: 480 }, [
        printed("hastyLow", "requires (\\d+d\\d+ \\+ \\d+) days"),
        printed("hastyMid", "\\((\\d+d\\d+ \\+ \\d+) at \\d+[^,]*and"),
        printed("hastyHigh", "and (\\d+d\\d+ \\+ \\d+) at \\d+"),
        { key: "caughtBy", findRe: "fails by (\\d+) or more or is an unmodified (\\d+)", group: 1, take: "int" },
        { key: "caughtLow", findRe: "fails by (\\d+) or more or is an unmodified (\\d+)", group: 2, take: "int" },
      ]),
      trialProse: stretch({ printedPage: 368, side: 0, yMin: 430, yMax: 722 }, [
        printed("evidenceFor", "roll (\\d+d\\d+) to represent"),
        printed("evidenceAgainst", "roll (\\d+d\\d+) to determine"),
        ...["1", "2", "3"].map((rank) => ({ key: `lawyer${rank}Gp`, findRe: `rank ${rank} lawyer costs (\\d+)gp`, group: 1, take: "int" })),
        { key: "branded", findRe: "-(\\d+) if perpetrator has been branded", group: 1, take: "int" },
        { key: "maimed", findRe: "-(\\d+) if perpetrator has been maimed", group: 1, take: "int" },
        { key: "proscribed", findRe: "-(\\d+) if perpetrator has been proscribed", group: 1, take: "int" },
        ...SEVERITIES.flatMap((n, i) => [{ key: `crimes${n}`, findRe: SEVERITY, group: 2 * i + 1, take: "nounList" }, { key: `weight${n}`, findRe: SEVERITY, group: 2 * i + 2, take: "int" }]),
      ]),
      bribeProse: stretch({ printedPage: 367, side: 1, yMin: 592, yMax: 702 }, [
        { key: "dayGp", find: "is the equivalent of", take: "gp", span: 12 },
        { key: "weekGp", findRe: "week.s is ([\\d,]+)gp", group: 1, take: "int" },
        { key: "monthGp", findRe: "month.s is ([\\d,]+)gp", group: 1, take: "int" },
        { key: "yearGp", findRe: "year.s is ([\\d,]+)gp", group: 1, take: "int" },
        { key: "briberCaughtLow", findRe: "roll is an unmodified (\\d+)", group: 1, take: "int" },
        ...["briberDay", "briberWeek", "briberMonth"].map((key, i) => ({ key, findRe: "gains a \\+(\\d+) bonus for offering[^+]*\\+(\\d+)[^+]*\\+(\\d+)", group: i + 1, take: "int" })),
        ...["bribeWeek", "bribeMonth", "bribeYear"].map((key, i) => ({ key, findRe: "the bonus is \\+(\\d+)[^+]*\\+(\\d+)[^+]*\\+(\\d+)", group: i + 1, take: "int" })),
      ]),
      takeoverProse: stretch({ printedPage: 369, side: 1, yMin: 80, yMax: 380 }, [{ key: "levelEach", findRe: "add a \\+(\\d+) bonus per level", group: 1, take: "int" }]),
    },
  },
};
