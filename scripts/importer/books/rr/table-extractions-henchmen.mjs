/**
 * The Revised Rulebook's table extractions for the `wages` document: the mercenary
 * officers' own grid (RR p. 171, its Officer Characteristics table) and what a
 * hired or trained body of troops is: the Human Troops grids (RR p. 439-440), the Demi-Human Troops grid (RR p. 439),
 * the veteran, elite and marine figures (RR p. 430, 434 and 316), the common
 * gear (RR p. 169), the optional living expenses rule (RR p. 173), the Manual of Arms ranks and inspection (RR p. 114) and the
 * conscripts' qualifying numbers and training (RR p. 431).
 * Anchors, columns and row labels only: an extraction holds the grid's heading, its
 * column positions and the labels a row opens with, never a figure, and
 * `scripts/henchmen/rules/wages.mjs` and `troops.mjs` read the stored rows. A
 * file here never imports another book's folder or `table-extractions.mjs`.
 */

/**
 * A column read as one windowed cell: every run that starts in `[lo, hi)` is
 * joined whole, so a rider's figure and its mount's, set apart by a slash,
 * arrive as one cell (`cut` then stores each apart).
 */
const win = (key, lo, hi, pattern = "raw") => ({ key, x: lo + 2, w: hi - lo - 2, row: true, pattern });

/** How wide the two columns of an earnings grid are read. */
const RANK_WIDTH = 18;
const GOLD_WIDTH = 30;

/**
 * A proficiency progression's earnings by rank: `rank` and `gp` are where the two columns open, `top` and `foot` bound the body.
 * @param {{printedPage: number, locate: string, rank: number, gp: number, top: number, foot: number}} at
 */
const earnGrid = ({ printedPage, locate, rank, gp, top, foot }) => ({
  shape: "gridRows",
  printedPage,
  locate,
  column: { xMin: rank, xMax: gp + GOLD_WIDTH, yMin: top, yMax: foot },
  labelMaxX: rank + RANK_WIDTH,
  rowTol: 4,
  rows: ["1", "2", "3"].map((n) => ({ key: `rank${n}`, labelRe: `^${n}$` })),
  cellColumns: [{ key: "gp", x: gp + 2, w: GOLD_WIDTH - 2, row: true, pattern: "int" }],
});

/**
 * A sentence's earnings: the gold and the time it takes.
 * @param {{printedPage: number, locate: string, findRe: string, take: string}} at `take` reads the gold
 */
const earnSentence = ({ printedPage, locate, findRe, take }) => ({
  shape: "proseValues",
  printedPage,
  locate,
  locateBare: true,
  values: [
    { key: "gp", findRe, group: 1, take },
    { key: "unit", findRe, group: 2, take: "printed" },
  ],
});

/**
 * A windowed column whose cell holds `at`-separated figures, stored as one typed
 * cell for each of `parts` (`[key, pattern]`, in print order). With `when` the
 * cut is made only on a row whose spec sets that flag; any other row's cell is
 * one figure, read whole into the first part (`splitCell`).
 */
const cut = (key, lo, hi, at, parts, when = null) => ({
  ...win(key, lo, hi),
  split: { at, parts: parts.map(([k, pattern]) => ({ key: k, pattern })), ...(when ? { when } : {}) },
});

/** The page of the living expenses rule. */
const LIVING_PAGE = 173;

/** How far past its anchor a figure of the living expenses rule stands, in characters. */
const LIVING_SPAN = 14;

/** A mounted row's cell prints its rider's figure and its mount's, rider first, a slash between: the rider's under `key`, the mount's under `mountKey`. */
const riderMount = (key, mountKey, lo, hi, pattern) => cut(key, lo, hi, "\\s*/\\s*", [[key, pattern], [mountKey, pattern]], "mounted");

/** The cut of a saving throw cell, a class letter and a level run together: between the letters and the digits. */
const SAVE_AT = "(?<=[A-Za-z])(?=\\d)";

/** The cut of a time cell, a figure and its unit: between the digits and the letters, a space dropped. */
const TIME_AT = "(?<=\\d)\\s*(?=[A-Za-z])";

/**
 * The troop types the Human Troops, conscript and training grids print, in page
 * order: the key a mercenary wage row and a stack's type share, the pattern the
 * printed label opens with, the loadout letters a type with more than one
 * loadout prints (`null` for a type with one), and whether the type is mounted,
 * which its rows print as a rider's figure and a mount's, and whether it is crewed
 * (a mount carrying several riders, its rider figures each crew member's).
 * Beast riders are in the conscript and training grids only; the Human Troops
 * grids print none.
 */
const TROOP_TYPES = [
  ["lightInfantry", "light\\s*infantry", "ABCDEFGH", false],
  ["heavyInfantry", "heavy\\s*infantry", "ABCD", false],
  ["slinger", "slingers", null, false],
  ["bowman", "bowmen", null, false],
  ["compositeBowman", "composite\\s*bowmen", null, false],
  ["crossbowman", "crossbowmen", null, false],
  ["longbowman", "longbowmen", null, false],
  ["lightCavalry", "light\\s*cavalry", null, true],
  ["horseArcher", "horse\\s*archers", null, true],
  ["mediumCavalry", "medium\\s*cavalry", null, true],
  ["heavyCavalry", "heavy\\s*cavalry", null, true],
  ["cataphractCavalry", "cataphract", null, true],
  ["camelArcher", "camel\\s*archers", null, true],
  ["camelLancer", "camel\\s*lancers", null, true],
  ["warElephant", "war\\s*elephants?", null, true, true],
];

/**
 * One row spec per printed row of a Human Troops grid, each set with its type,
 * loadout letter and veteran flag. `prefix` is what a veteran row's label opens
 * with before its type. The lead row of the regular grid is the untrained
 * conscripts' line, whose type is `conscript`.
 */
function troopRows(veteran, prefix, wrapped) {
  const rows = [];
  if (!veteran) rows.push({ key: "conscript", labelRe: "^untrained", labelPattern: "parenthetical", set: { type: "conscript", loadout: null, veteran: false, mounted: false } });
  for (const [type, label, letters, mounted, crewed] of TROOP_TYPES) {
    const cap = type.charAt(0).toUpperCase() + type.slice(1);
    for (const letter of letters ?? [null]) {
      const key = `${veteran ? "veteran" : "regular"}${cap}${letter ?? ""}`;
      rows.push({
        key,
        labelRe: `^${prefix}${label}${letter ? `\\s*${letter.toLowerCase()}(?![a-z])` : ""}`,
        labelLines: wrapped.includes(key) ? 2 : 1,
        labelPattern: "parenthetical",
        set: { type, loadout: letter, veteran, mounted, ...(crewed ? { crewed } : {}) },
      });
    }
  }
  return rows;
}

/** The rows of the regular grid whose label the print wraps onto a second line. */
const REGULAR_WRAPPED = ["regularMediumCavalry", "regularHeavyCavalry", "regularCataphractCavalry", "regularWarElephant"];

/** The rows of the veteran grid whose label the print wraps onto a second line. */
const VETERAN_WRAPPED = ["veteranLightInfantryB", "veteranLightInfantryF", "veteranLightCavalry", "veteranMediumCavalry", "veteranHeavyCavalry", "veteranCataphractCavalry", "veteranWarElephant"];

/** The columns of the two grids of page 439, whose attacks and damage meet at `split`. */
const troopCells = (split = 436) => [
  riderMount("ac", "acMount", 297, 315, "num"),
  win("move", 315, 343, "int"),
  riderMount("hd", "hdMount", 343, 382, "raw"),
  riderMount("hp", "hpMount", 382, 406, "num"),
  win("attacks", 406, split),
  win("damage", split, 468),
  cut("save", 468, 487, SAVE_AT, [["saveClass", "raw"], ["saveLevel", "int"]]),
  win("morale", 487, 512, "intDash"),
  win("battleRating", 512, 538, "num"),
  win("wage", 538, 576, "int"),
];

/** The demi-human rows in page order (RR 439): the people, the troop type, the label's opening, its loadout letters, whether it is mounted and how many lines its label takes. */
const DEMI_HUMAN_TROOPS = /** @type {[string, string, string, string[] | null, boolean, number][]} */ ([
  ["dwarf", "militia", "trained\\s*militia", null, false, 1],
  ["dwarf", "heavyInfantry", "heavy\\s*infantry", ["A", "B", "C", "D"], false, 1],
  ["dwarf", "crossbowman", "crossbowmen", null, false, 1],
  ["dwarf", "mountedCrossbowman", "mounted\\s*crossbowmen", null, true, 1],
  ["elf", "militia", "trained\\s*militia", null, false, 1],
  ["elf", "lightInfantry", "light\\s*infantry", null, false, 1],
  ["elf", "heavyInfantry", "heavy\\s*infantry", ["A", "B"], false, 1],
  ["elf", "bowman", "bowmen", null, false, 1],
  ["elf", "longbowman", "longbowmen", null, false, 1],
  ["elf", "lightCavalry", "light\\s*cavalry", null, true, 1],
  ["elf", "horseArcher", "horse\\s*archers", null, true, 1],
  ["elf", "cataphractCavalry", "cataphract", null, true, 2],
]);

/** One row spec per printed demi-human row, each set with its people, type and loadout letter. */
const demiHumanRows = () => DEMI_HUMAN_TROOPS.flatMap(([people, type, label, letters, mounted, labelLines]) => (letters ?? [null]).map((letter) => ({
  key: `${people}${type.charAt(0).toUpperCase()}${type.slice(1)}${letter ?? ""}`,
  labelRe: `^${label}${letter ? `\\s*${letter.toLowerCase()}(?![a-z])` : ""}`,
  labelLines,
  labelPattern: "parenthetical",
  set: { people, type, loadout: letter, veteran: false, mounted },
})));

/** The row specs of a grid keyed by troop type alone: the types of `TROOP_TYPES`, each claimed by its label and keyed by its type. */
const typeRows = (extra = []) => [...TROOP_TYPES.map(([type, label]) => ({ key: type, labelRe: `^${label}` })), ...extra];

/**
 * The Revised Rulebook's contribution for `wages`, `{docId: {pages, tables}}`;
 * the shared `wages` document already cites the pages it holds.
 *
 * `mercenaryOfficers` holds one row per title and every column the grid prints:
 * the `level`, the monthly `wage`, `leadershipAbility`, `strategicAbility`, the
 * `moraleModifier` and the `proficiencies` list as printed. The row keys are the
 * four titles the specialist types name (`officerTitle`), lowercased as the
 * readers find them; of the columns the level and the morale modifier are read.
 * A level's ordinal suffix is a run of its own set above the line, and the
 * nearest-run rule leaves it out.
 *
 * `humanTroops` and `humanTroopsVeteran` hold one row per printed line and one
 * cell per printed column: the `key`, the `type` (the mercenary wage grid's key,
 * or `conscript`), the `loadout` letter, the `veteran`, `mounted` and `crewed`
 * flags, the `note` (the bracket of the printed label, which holds the loadout's
 * gear; a label the print wraps is read over the `labelLines` its row's spec
 * states) and the cells `ac`, `move`, `hd`, `hp`, `attacks`, `damage`, `saveClass`,
 * `saveLevel`, `morale`, `battleRating` and `wage`. A mounted row prints its
 * rider's figure and its mount's in one cell, rider first: `ac`, `hd` and `hp`
 * are cut at the slash into the rider's cell and the mount's (`acMount`,
 * `hdMount`, `hpMount`; the armour class and hit points numbers, the hit dice
 * text as printed), and a foot row's cell is the one figure whatever it holds
 * (the mount's is null). The saving throw cell (a class letter and its level
 * run together) is cut into `saveClass` and `saveLevel`, a number. `attacks` and
 * `damage` stay as printed. A row's
 * cells sit on a line of their own where its label wraps, which `wrapRows` joins
 * by the nearest label, and on the lines its label continues onto. Of the cells
 * `attacks`, `damage` and `battleRating` have no reader.
 *
 * `veteranShare`, `eliteTroops` (the same three keys as MM p. 55's copy, in
 * `monsters`' `beastmanOrganisation`), `eliteMarines` and `manualOfArms` are
 * sentences read by anchor; `commonGear` is three lists of gear names.
 * `conscriptShares` holds one row per printed troop type and a cell for each race
 * column the page prints (the human column is read), over the pool the heading
 * prints (`conscriptPool`); `troopTraining` holds one row per printed type, the
 * four beast riders each their own, with the time cut into `timeValue` (a number)
 * and `timeUnit` (the period word), the `marshal` cost as printed and the
 * `training`, `equipment`, `totalTroop` and `totalUnit` costs in gold (the time
 * and the training and equipment costs are read).
 */
export const henchmenExtractions = {
  wages: {
    pages: "RR 111-114, 116-117, 123, 169, 173, 316, 430-431, 434, 439-440",
    tables: {
      // The rule's four figures, in prose: the most one expense may be of the
      // whole, what a home's value is divided by for its monthly rent, and the
      // animals each level may count.
      livingExpenses: {
        shape: "proseValues",
        book: "rr",
        printedPage: LIVING_PAGE,
        locate: "individual expense can",
        locateBare: true,
        values: [
          { key: "maxShare", findRe: "count\\s*as\\s*more\\s*than", take: "fractionWord", span: LIVING_SPAN },
          { key: "rentDivisor", findRe: "implicit\\s*rent\\s*of\\s*\\d+\\s*\\/\\s*(\\d+)", take: "int", group: 1 },
          { key: "warhorsesPerLevel", findRe: "stabling\\s*or\\s*feed\\s*for", take: "int", span: LIVING_SPAN },
          { key: "dogsPerLevel", findRe: "feed\\s*for\\s*up\\s*to", take: "int", span: LIVING_SPAN },
        ],
      },
      // What each standard of living costs a month (RR 123), for `transforms/living-standards.mjs`.
      livingStandardsRaw: {
        shape: "gridRows",
        book: "rr",
        printedPage: 123,
        locate: "Standard of Living",
        column: { xMin: 40, xMax: 592, yMin: 638, yMax: 742 },
        labelMaxX: 160,
        rowTol: 5,
        smallCaps: 2,
        labelGap: 1,
        joinGap: 1,
        rows: Array.from({ length: 12 }, (_, i) => ({ key: `standard${i + 1}`, labelRe: ".", labelPattern: "labelText", optional: true })),
        cellColumns: [{ key: "cost", x: 162, w: 90, row: true, split: { at: "\\s*gp\\s*[-–—]\\s*", parts: [{ key: "from", pattern: "int" }, { key: "to", pattern: "int" }] } }],
      },
      // What a proficiency earns (RR 111-117), for `transforms/earnings.mjs`.
      earnHealing: earnGrid({ printedPage: 112, locate: "Healing Proficiency Progression", rank: 145, gp: 193, top: 110, foot: 151 }),
      earnKnowledge: earnGrid({ printedPage: 112, locate: "Knowledge Proficiency Progression", rank: 366, gp: 414, top: 655, foot: 697 }),
      earnPerformance: earnGrid({ printedPage: 116, locate: "Performance Proficiency Progression", rank: 380, gp: 403, top: 273, foot: 314 }),
      earnProfession: earnGrid({ printedPage: 117, locate: "Profession Proficiency Progression", rank: 158, gp: 177, top: 353, foot: 394 }),
      earnLabor: earnSentence({ printedPage: 113, locate: "type of physical labor", findRe: "earning\\s+(\\d+)\\s*gp\\s+per\\s+(\\w+)", take: "int" }),
      earnGambling: earnSentence({ printedPage: 111, locate: "games of chance", findRe: "earn\\s+(\\d+d\\d+!?)\\s*gp\\s+per\\s+(\\w+)", take: "rollFormula" }),
      mercenaryOfficers: {
        shape: "gridRows",
        printedPage: 171,
        locate: "Mercenary Officer Characteristics",
        column: { yMin: 650 },
        labelMaxX: 150,
        smallCaps: 3,
        cellColumns: [
          { key: "level", x: 175, row: true, pattern: "intDash" },
          win("wage", 205, 262, "int"),
          win("leadershipAbility", 265, 310, "intDash"),
          win("strategicAbility", 310, 360, "intDash"),
          { key: "moraleModifier", x: 379, row: true, pattern: "intDash" },
          win("proficiencies", 410, 600),
        ],
        rows: [
          { key: "lieutenant", labelRe: "^lieutenant" },
          { key: "captain", labelRe: "^captain" },
          { key: "colonel", labelRe: "^colonel" },
          { key: "general", labelRe: "^general" },
        ],
        emit: { container: "rows", keyField: "title" },
      },
      // The dwarven and elven troops, over the human rows on the same page; the cells are the human grid's.
      demiHumanTroops: {
        shape: "gridRows",
        printedPage: 439,
        locate: "Demi-Human Troops",
        column: { xMin: 40, xMax: 580, yMin: 95, yMax: 325 },
        labelMaxX: 295,
        wrapRows: { tol: 12 },
        cellColumns: troopCells(432),
        rows: demiHumanRows(),
        emit: { container: "rows", keyField: "key" },
      },
      humanTroops: {
        shape: "gridRows",
        printedPage: 439,
        locate: "Human Troops (Regular)",
        startAfter: "Human Troops (Regular)",
        column: { xMin: 40, xMax: 580 },
        labelMaxX: 295,
        wrapRows: { tol: 12 },
        cellColumns: troopCells(),
        rows: troopRows(false, "", REGULAR_WRAPPED),
        emit: { container: "rows", keyField: "key" },
      },
      humanTroopsVeteran: {
        shape: "gridRows",
        printedPage: 440,
        locate: "Human Troops (Veteran)",
        startAfter: "Human Troops (Veteran)",
        column: { xMin: 30, xMax: 580 },
        labelMaxX: 288,
        wrapRows: { tol: 12 },
        cellColumns: [
          riderMount("ac", "acMount", 290, 314, "num"),
          win("move", 314, 343, "int"),
          riderMount("hd", "hdMount", 343, 372, "raw"),
          riderMount("hp", "hpMount", 372, 400, "num"),
          win("attacks", 400, 428),
          win("damage", 428, 460),
          cut("save", 460, 482, SAVE_AT, [["saveClass", "raw"], ["saveLevel", "int"]]),
          win("morale", 484, 506, "intDash"),
          win("battleRating", 506, 533, "num"),
          win("wage", 533, 572, "int"),
        ],
        rows: troopRows(true, "vet\\.?\\s*", VETERAN_WRAPPED),
        emit: { container: "rows", keyField: "key" },
      },
      // The share of hired human mercenaries who may be veterans (RR p. 430 prose).
      veteranShare: {
        shape: "proseValues",
        printedPage: 430,
        locate: "Mercenary Veterans",
        locateBare: true,
        values: [{ key: "share", findRe: "up\\s*to\\s*(\\d+)\\s*%\\s*of\\s*human\\s*mercenaries", group: 1, take: "int" }],
      },
      // The elite troops' wage addition (RR p. 434 prose), in the three keys the
      // beastman copy at MM p. 55 holds, so one reader serves both. The window is
      // the optional sidebar's column, below its heading.
      eliteTroops: {
        shape: "proseValues",
        printedPage: 434,
        locate: "Elite Troops (Optional)",
        locateBare: true,
        column: { xMin: 300, xMax: 600 },
        yMin: 570,
        values: [
          { key: "wageExtra", find: "an additional", take: "gp", span: 8 },
          { key: "wageEvery", find: "for every", take: "gp", span: 8 },
          { key: "wageMin", find: "minimum additional monthly wage of", take: "gp", span: 8 },
        ],
      },
      // The share of coastal mercenaries who may be elite marines and the wage they
      // cost beyond their type's (RR p. 316 prose), in the left column's opening.
      eliteMarines: {
        shape: "proseValues",
        printedPage: 316,
        locate: "elite marines",
        locateBare: true,
        column: { xMin: 40, xMax: 300 },
        yMax: 130,
        values: [
          { key: "share", findRe: "up\\s*to\\s*(\\d+)\\s*%\\s*of\\s*mercenaries", group: 1, take: "int" },
          { key: "wageExtra", find: "elite marines cost", take: "gp", span: 12 },
        ],
      },
      // The gear every mercenary carries beyond his type's, the cavalry's and the
      // missile troops' (RR p. 169 prose): each a list of the printed clauses, its count stated here.
      commonGear: {
        shape: "proseValues",
        printedPage: 169,
        locate: "following equipment",
        locateBare: true,
        values: [
          { key: "all", find: "have the following equipment:", take: "commaList", until: "\\.", count: 10, span: 400 },
          { key: "cavalry", find: "cavalry mercenaries will also have", take: "commaList", until: "\\.", count: 4, span: 200 },
          { key: "missile", find: "missile-armed mercenaries will have", take: "commaList", until: "\\.", count: 1, span: 120 },
        ],
      },
      // The Manual of Arms' marshal (RR p. 114 prose): the ranks that train the light
      // and the heavy types, the troops one marshal trains at once, and the
      // inspection that keeps them ready (turns per troops, morale bonus, how long it
      // lasts). Which types a rank opens is the reader's; the page's training periods
      // are not read, the time and cost table (`troopTraining`) being the figure.
      manualOfArms: {
        shape: "proseValues",
        printedPage: 114,
        locate: "marshal capable of training",
        locateBare: true,
        values: [
          { key: "capacity", findRe: "training\\s*up\\s*to\\s*(\\d+)\\s*troops", group: 1, take: "int" },
          { key: "lightRanks", findRe: "has\\s*([a-z]+)\\s*ranks,\\s*he\\s*can\\s*train\\s*light\\s*infantry", group: 1, take: "wordInt" },
          { key: "heavyRanks", findRe: "has\\s*([a-z]+)\\s*ranks,\\s*he\\s*can\\s*train\\s*heavy\\s*infantry", group: 1, take: "wordInt" },
          { key: "inspectTurns", findRe: "inspection\\s*takes\\s*([a-z]+)\\s*turn", group: 1, take: "wordInt" },
          { key: "inspectPer", findRe: "turn\\s*\\(\\d+\\s*minutes\\)\\s*per\\s*(\\d+)\\s*troops", group: 1, take: "int" },
          { key: "inspectBonus", findRe: "grants\\s*a\\s*([-+]\\s*\\d+)\\s*bonus\\s*to\\s*morale", group: 1, take: "signed" },
          { key: "inspectLasts", findRe: "bonus\\s*to\\s*morale\\s*for\\s*([a-z]+\\s*[a-z]+)", group: 1, take: "wordInt" },
          { key: "inspectUnit", findRe: "bonus\\s*to\\s*morale\\s*for\\s*([a-z]+\\s*[a-z]+)", group: 1, take: "wagePeriod" },
        ],
      },
      // How many of a pool of conscripts qualify for each troop type, one cell for
      // each race column the page prints (RR p. 431), and the size of the pool the
      // heading prints. A race's key is its printed name, the abbreviated one spelled out.
      conscriptShares: {
        shape: "gridRows",
        printedPage: 431,
        locate: "Conscript Qualifying Number",
        locateBare: true,
        column: { xMin: 60, xMax: 580, yMin: 108, yMax: 305 },
        labelMaxX: 165,
        cellColumns: [
          win("human", 165, 205, "intDash"),
          win("dwarf", 205, 240, "intDash"),
          win("elf", 240, 265, "intDash"),
          win("kobold", 265, 300, "intDash"),
          win("goblin", 300, 340, "intDash"),
          win("orc", 340, 370, "intDash"),
          win("hobgoblin", 370, 400, "intDash"),
          win("gnoll", 400, 435, "intDash"),
          win("lizardman", 435, 490, "intDash"),
          win("bugbear", 490, 535, "intDash"),
          win("ogre", 535, 580, "intDash"),
        ],
        rows: typeRows([
          { key: "mountedCrossbowman", labelRe: "^mounted\\s*crossbowmen" },
          { key: "beastRider", labelRe: "^beast\\s*riders" },
        ]),
        emit: { container: "rows", keyField: "type" },
      },
      conscriptPool: {
        shape: "proseValues",
        printedPage: 431,
        locate: "Conscript Qualifying Number",
        locateBare: true,
        column: { xMin: 60, xMax: 580 },
        yMax: 100,
        values: [{ key: "pool", find: "qualifying number (per", take: "int", span: 12 }],
      },
      // The time to train each troop type as printed, the marshal cost as printed
      // (it carries its coin), and the training, equipment and total costs in gold
      // (RR p. 431). The beast riders print one row per mount kind, keyed by it.
      troopTraining: {
        shape: "gridRows",
        printedPage: 431,
        locate: "Training and Equipment Time and Cost",
        locateBare: true,
        column: { xMin: 60, xMax: 580, yMin: 495, yMax: 730 },
        labelMaxX: 165,
        cellColumns: [
          cut("time", 170, 240, TIME_AT, [["timeValue", "num"], ["timeUnit", "wagePeriod"]]),
          win("marshal", 240, 300),
          win("training", 300, 365, "num"),
          win("equipment", 365, 430, "num"),
          win("totalTroop", 430, 505, "num"),
          win("totalUnit", 505, 580, "num"),
        ],
        rows: typeRows([
          { key: "mountedCrossbowman", labelRe: "^mounted\\s*crossbowmen" },
          { key: "weaselRider", labelRe: "^weasel\\s*riders" },
          { key: "wolfRider", labelRe: "^wolf\\s*riders" },
          { key: "boarRider", labelRe: "^boar\\s*riders" },
          { key: "hyenaRider", labelRe: "^hyena\\s*riders" },
        ]),
        emit: { container: "rows", keyField: "type" },
      },
    },
  },
};
