// @ts-check
/**
 * What each piece of artillery is and does (RR p. 137), and the figures its
 * shot is resolved with (RR pp. 137, 298-299). Geometry, row names and the
 * words around a figure only: every figure is read from the Judge's own copy.
 * `scripts/vehicles/engine.mjs` reads the ratings and `scripts/equipment/engine-aim.mjs` the rest.
 */

/** @typedef {[key: string, pattern?: string]} Part one figure of a cell and the pattern it is read by */

/**
 * A column whose cell holds several figures, each stored as a cell of its own.
 * @param {string} key
 * @param {{x: number, w: number}} place
 * @param {string} at the cut, whose captured groups are parts too
 * @param {Part[]} parts
 */
const cut = (key, place, at, parts) => ({ key, ...place, row: true, split: { at, parts: parts.map(([part, pattern = "dashNull"]) => ({ key: part, pattern })) } });

/** Each engine's row, by the id `system.engine.type` holds, and the name its label folds to. */
const ENGINE_ROWS = {
  lightBallista: "ballista,\\s*light$",
  repeatingBallista: "ballista,\\s*light\\s*repeating",
  mediumBallista: "ballista,\\s*medium",
  heavyBallista: "ballista,\\s*heavy$",
  harpoonBallista: "ballista,\\s*heavy\\s*harpoon",
  lightCatapult: "catapult,\\s*light",
  mediumCatapult: "catapult,\\s*medium",
  heavyCatapult: "catapult,\\s*heavy",
  fireSiphon: "siphon",
  lightTrebuchet: "trebuchet,\\s*light",
  mediumTrebuchet: "trebuchet,\\s*medium",
  heavyTrebuchet: "trebuchet,\\s*heavy",
};

/** The crews a row prints, smallest first; a row with fewer leaves the last blank. */
const STEPS = ["1", "2", "3"];

const FEET = "\\s*['’]\\s*";
/** Past the damage's mark, the feet and shape of its area with the second area it may have, then the same for burning pitch. */
const DAMAGE_CUT = `\\s*[\\ue900-\\uf8ff]\\s*(?:\\(\\s*(\\d+)${FEET}(?:×\\s*(\\d+)${FEET})?([a-z]+)(?:\\s+or\\s+(\\d+)${FEET}([a-z]+))?\\s*\\)|\\+\\s*([a-z]+))\\s*(?:(\\d+d\\d+)\\s*[\\ue900-\\uf8ff]\\s*\\(\\s*(\\d+)${FEET}([a-z]+)\\s*\\))?\\s*$`;

export const artilleryRatings = {
  shape: "gridRows",
  locateBare: true,
  smallCaps: 2,
  loneCapitals: true,
  labelGap: 1,
  joinGap: 1,
  printedPage: 137,
  locate: "Ammo Weight",
  column: { xMin: 73, xMax: 566, yMin: 107, yMax: 407 },
  labelMaxX: 160,
  wrapRows: { tol: 12 },
  rows: Object.entries(ENGINE_ROWS).map(([key, labelRe]) => ({ key, labelRe, labelPattern: "labelText" })),
  cellColumns: [
    { key: "ac", x: 162, w: 19, row: true, pattern: "intDash" },
    { key: "shp", x: 183, w: 22, row: true, pattern: "intDash" },
    { key: "weightStone", x: 207, w: 42, row: true, pattern: "intDash" },
    cut("ammo", { x: 251, w: 31 }, "\\s*/\\s*", [["ammoStone", "int"], ["ammoStoneIn", "int"]]),
    cut("range", { x: 284, w: 42 }, "\\s*/\\s*", [["rangeMinFt", "int"], ["rangeMaxFt", "int"]]),
    cut("shot", { x: 328, w: 79 }, DAMAGE_CUT, [["damage"], ["areaFt", "int"], ["areaWideFt", "int"], ["areaShape"], ["otherAreaFt", "int"], ["otherAreaShape"], ["rider"], ["pitchDamage"], ["pitchAreaFt", "int"], ["pitchAreaShape"]]),
    cut("share", { x: 409, w: 49 }, "(?:/\\s*(\\d+)\\s*)?\\*?\\s*[Ss]tone\\s*×\\s*(\\d+)(?:\\s*/\\s*(\\d+))?\\s*$", [["wood", "int"], ["woodIn", "int"], ["stone", "int"], ["stoneIn", "int"]]),
    cut("crew", { x: 460, w: 77 }, "\\s*[Cc]rew\\s*:\\s*|\\s*/\\s*|\\s*rounds?\\s*", STEPS.flatMap((n) => /** @type {Part[]} */ ([[`crew${n}`, "int"], [`shots${n}`, "int"], [`rounds${n}`, "int"]]))),
    { key: "costGp", x: 539, w: 27, row: true, pattern: "int" },
  ],
};

/** @type {(key: string, findRe: string, take: string, span?: number) => object} */
const figure = (key, findRe, take, span = 10) => ({ key, findRe, take, span });

/** The penalties of the crew and the ammunition, from the notes below the ratings. */
export const artilleryNotes = {
  shape: "proseValues",
  printedPage: 137,
  locate: "Ammo Weight",
  locateBare: true,
  values: [
    figure("crudeShot", "firing\\s*crude\\s*shot\\s*suffers\\s*a", "signed"),
    figure("wrongWeightPct", "reduces\\s*maximum\\s*range\\s*by", "pct"),
    figure("untrainedRate", "reduce\\s*their\\s*rate\\s*of\\s*fire\\s*by", "fractionWord"),
    figure("untrained", "rate\\s*of\\s*fire\\s*by\\s*\\w+\\s*and\\s*attack\\s*at", "signed"),
  ],
};

/** Where a shot that misses lands. */
export const artilleryScatter = {
  shape: "proseValues",
  printedPage: 298,
  locate: "Missile Attacks with Artillery",
  locateBare: true,
  values: [
    figure("fumbleDice", "ammunition\\s*results\\s*in\\s*a\\s*scatter\\s*of", "dice"),
    figure("scatterDice", "new\\s*impact\\s*point\\s*is", "dice"),
    figure("perFt", "new\\s*impact\\s*point\\s*is\\s*\\d+d\\d+\\s*feet\\s*away\\s*per", "int"),
    figure("savedShare", "can\\s*reduce\\s*damage\\s*by", "fractionWord"),
  ],
};

/** What aiming at one body costs, and burning pitch. */
export const artilleryAim = {
  shape: "proseValues",
  printedPage: 299,
  locate: "Counterweight trebuchets",
  locateBare: true,
  values: [
    figure("trebuchet", "counterweight\\s*trebuchets\\s*gain\\s*a", "signed"),
    figure("manSized", "fast\\s*-?\\s*moving\\s*creatures\\s*\\.\\s*they\\s*suffer\\s*a", "signed"),
    figure("large", "against\\s*man\\s*-?\\s*sized\\s*creatures\\s*and\\s*a", "signed"),
    figure("moved", "suffer\\s*an\\s*additional", "signed"),
    figure("movedFt", "penalty\\s*to\\s*attack\\s*throws\\s*per", "int"),
    figure("pitchDice", "burning\\s*pitch\\s*immediately\\s*takes", "dice"),
    figure("pitchReachFt", "a\\s*character\\s*in\\s*or\\s*within", "int"),
    figure("pitchActions", "when\\s*a\\s*total\\s*of", "int"),
  ],
};

/** A dice figure of the siphon's burning, past so many others in the same list. */
const burning = (/** @type {number} */ past) => `rounds\\s*,\\s*dealing(?:\\s*\\d+d\\d+\\s*,(?:\\s*and)?){${past}}`;

/** What the fire-bearing siphon's stream does, and how a vessel it struck burns on. */
export const fireSiphon = {
  shape: "proseValues",
  printedPage: 156,
  locate: "Fire-Bearing Siphon",
  locateBare: true,
  values: [
    figure("siphonBody", "blast\\s*saving\\s*throw\\s*\\.\\s*if\\s*the\\s*save\\s*fails\\s*,\\s*the\\s*creature\\s*takes", "dice"),
    figure("siphonSaved", "if\\s*the\\s*save\\s*succeeds\\s*,\\s*the\\s*creature\\s*takes", "dice"),
    figure("siphonRounds", "the\\s*flames\\s*burn\\s*for", "int"),
    ...["siphonBurn2", "siphonBurn3", "siphonBurn4", "siphonBurn5"].map((key, past) => figure(key, burning(past), "dice")),
  ],
};
