/**
 * The Revised Rulebook's table extractions for the `wages` document: the mercenary
 * officers' own grid (RR p. 171, its Officer Characteristics table) and what a
 * hired or trained body of troops is: the Human Troops grids (RR p. 439-440),
 * the veteran, elite and marine figures (RR p. 430, 434 and 316), the common
 * gear (RR p. 169), the Manual of Arms ranks and inspection (RR p. 114) and the
 * conscripts' qualifying numbers and training (RR p. 431).
 * Anchors, columns and row labels only: a extraction holds the grid's heading, its
 * column positions and the labels a row opens with, never a figure, and
 * `scripts/henchmen/rules/wages.mjs` and `troops.mjs` read the stored rows. A
 * file here never imports another book's folder or `table-extractions.mjs`.
 */

/**
 * A column read as one windowed cell: every run that starts in `[lo, hi)` is
 * joined whole, so a rider's figure and its mount's, set apart by a slash,
 * arrive as one cell.
 */
const win = (key, lo, hi, pattern = "raw") => ({ key, x: lo + 2, w: hi - lo - 2, row: true, pattern });

/**
 * The troop types the Human Troops, conscript and training grids print, in page
 * order: the key a mercenary wage row and a stack's type share, the pattern the
 * printed label opens with, the loadout letters a type with more than one
 * loadout prints (`null` for a type with one), and whether the type is mounted,
 * which its rows print as a rider's figure and a mount's. War elephants and beast
 * riders are not listed: a row left out is never claimed.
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
  for (const [type, label, letters, mounted] of TROOP_TYPES) {
    const cap = type.charAt(0).toUpperCase() + type.slice(1);
    for (const letter of letters ?? [null]) {
      const key = `${veteran ? "veteran" : "regular"}${cap}${letter ?? ""}`;
      rows.push({
        key,
        labelRe: `^${prefix}${label}${letter ? `\\s*${letter.toLowerCase()}(?![a-z])` : ""}`,
        labelLines: wrapped.includes(key) ? 2 : 1,
        labelPattern: "parenthetical",
        set: { type, loadout: letter, veteran, mounted },
      });
    }
  }
  return rows;
}

/** The rows of the regular grid whose label the print wraps onto a second line. */
const REGULAR_WRAPPED = ["regularMediumCavalry", "regularHeavyCavalry", "regularCataphractCavalry"];

/** The rows of the veteran grid whose label the print wraps onto a second line. */
const VETERAN_WRAPPED = ["veteranLightInfantryB", "veteranLightInfantryF", "veteranLightCavalry", "veteranMediumCavalry", "veteranHeavyCavalry", "veteranCataphractCavalry"];

/** The row specs of a grid keyed by troop type alone: the types of `TROOP_TYPES`, each claimed by its label and keyed by its type. */
const typeRows = (extra = []) => [...TROOP_TYPES.map(([type, label]) => ({ key: type, labelRe: `^${label}` })), ...extra];

/**
 * The Revised Rulebook's contribution for `wages`, `{docId: {pages, tables}}`;
 * the shared `wages` document already cites the pages it holds.
 *
 * `mercenaryOfficers` holds one row per title, of which the level and the morale
 * modifier are read. The row keys are the four titles the specialist types name
 * (`officerTitle`), lowercased as the readers find them; the grid's other
 * columns have no reader. A level's ordinal suffix is a run of its own set above
 * the line, and the nearest-run rule leaves it out.
 *
 * `humanTroops` and `humanTroopsVeteran` hold one row per printed line: its
 * `key`, the `type` (the mercenary wage grid's key, or `conscript`), the
 * `loadout` letter, the `veteran` and `mounted` flags, the `note` (the bracket of
 * the printed label, which holds the loadout's gear; a label the print wraps is
 * read over the `labelLines` its row's spec states) and the cells `ac`, `move`,
 * `hd`, `hp`, `save`, `morale` and `wage`. A mounted row prints its rider's
 * figure and its mount's in one cell, rider first, so `ac`, `hd` and `hp` stay as
 * printed and the reader splits them where `mounted`. A row's cells sit on a line
 * of their own where its label wraps, which `wrapRows` joins by the nearest label.
 *
 * `veteranShare`, `eliteTroops` (the same three keys as MM p. 55's copy, in
 * `monsters`' `beastmanOrganisation`), `eliteMarines` and `manualOfArms` are
 * sentences read by anchor; `commonGear` is three lists of gear names.
 * `conscriptShares` is the human column of the qualifying numbers, over the pool
 * the heading prints (`conscriptPool`); `troopTraining` holds the time as
 * printed and the training and equipment costs in gold.
 */
export const henchmenExtractions = {
  wages: {
    pages: "RR 114, 169, 316, 430-431, 434, 439-440",
    tables: {
      mercenaryOfficers: {
        shape: "gridRows",
        printedPage: 171,
        locate: "Mercenary Officer Characteristics",
        column: { yMin: 650 },
        labelMaxX: 150,
        cellColumns: [
          { key: "level", x: 175, row: true, pattern: "intDash" },
          { key: "moraleModifier", x: 379, row: true, pattern: "intDash" },
        ],
        rows: [
          { key: "lieutenant", labelRe: "^lieutenant" },
          { key: "captain", labelRe: "^captain" },
          { key: "colonel", labelRe: "^colonel" },
          { key: "general", labelRe: "^general" },
        ],
        emit: { container: "rows", keyField: "title" },
      },
      humanTroops: {
        shape: "gridRows",
        printedPage: 439,
        locate: "Human Troops (Regular)",
        startAfter: "Human Troops (Regular)",
        column: { xMin: 40, xMax: 580 },
        labelMaxX: 295,
        wrapRows: { tol: 12 },
        cellColumns: [
          win("ac", 297, 315),
          win("move", 315, 343, "int"),
          win("hd", 343, 382),
          win("hp", 382, 406),
          win("save", 468, 487),
          win("morale", 487, 512, "intDash"),
          win("wage", 538, 576, "int"),
        ],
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
          win("ac", 290, 314),
          win("move", 314, 343, "int"),
          win("hd", 343, 372),
          win("hp", 372, 400),
          win("save", 460, 482),
          win("morale", 484, 506, "intDash"),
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
      // How many of a pool of conscripts qualify for each troop type, the human
      // column (RR p. 431), and the size of the pool the heading prints.
      conscriptShares: {
        shape: "gridRows",
        printedPage: 431,
        locate: "Conscript Qualifying Number",
        locateBare: true,
        column: { xMin: 60, xMax: 580, yMin: 108, yMax: 305 },
        labelMaxX: 165,
        cellColumns: [win("human", 170, 205, "intDash")],
        rows: typeRows(),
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
      // The time to train each troop type as printed, and its training and equipment
      // costs in gold (RR p. 431). The marshal cost column is not read: a marshal's
      // wage is on the payroll.
      troopTraining: {
        shape: "gridRows",
        printedPage: 431,
        locate: "Training and Equipment Time and Cost",
        locateBare: true,
        column: { xMin: 60, xMax: 580, yMin: 495, yMax: 730 },
        labelMaxX: 165,
        cellColumns: [
          win("time", 170, 240),
          win("training", 300, 365, "num"),
          win("equipment", 365, 430, "num"),
        ],
        rows: typeRows([{ key: "mountedCrossbowman", labelRe: "^mounted\\s*crossbowmen" }]),
        emit: { container: "rows", keyField: "type" },
      },
    },
  },
};
