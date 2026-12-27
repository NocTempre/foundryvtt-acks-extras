// @ts-check
/**
 * The Revised Rulebook's table extraction map for a vessel's day at sea: the
 * wind's rolls, the points of sail, the gale and the sea's weather (RR pp.
 * 318-322), and how deep a river must be (RR p. 331). Anchors only: every
 * figure is read from the Judge's own copy at import, and
 * `transforms/sea-voyage.mjs` and `transforms/river-depth.mjs` assemble them.
 * The document's other extractions are in the shared `table-extractions.mjs`.
 */

/** The compass rows of the wind direction table, in the order the page prints them. */
const COMPASS_ROWS = [
  ["n", "northerly"], ["ne", "northeasterly"], ["e", "easterly"], ["se", "southeasterly"],
  ["s", "southerly"], ["sw", "southwesterly"], ["w", "westerly"], ["nw", "northwesterly"],
];

/** The voyages document's extractions. */
export const voyagesExtractions = {
  voyages: {
    pages: "RR 315, 318-322, 331",
    tables: {
      // The part of her sailors a vessel keeps her day's sailing speed with (RR
      // p. 322). `vehicles/vehicle-speed.mjs` reads it as the page gives it.
      sailCrew: {
        shape: "proseValues",
        book: "rr",
        printedPage: 322,
        locate: "cannot be healed, but they can be repaired",
        values: [{ key: "sailDayCrew", findRe: "full\\s*crew\\s*but\\s*more\\s*than([^.]+?)crew\\s*of\\s*sailors", group: 1, take: "fractionWord" }],
      },
      windDirectionRaw: {
        shape: "gridRows",
        book: "rr",
        printedPage: 318,
        locate: "Wind Direction",
        column: { xMin: 45, xMax: 290, yMin: 535, yMax: 645 },
        labelMaxX: 290,
        rowTol: 4,
        rows: [
          ...COMPASS_ROWS.map(([key, name]) => ({ key, labelRe: `^\\d+\\s*${name}$`, labelPattern: "spreadBand" })),
          { key: "usual", labelRe: "^\\d+.*locale$", labelPattern: "spreadBand" },
        ],
        cellColumns: [],
      },
      // How much deeper than a vessel's draft a river must be to be safe (RR p. 331), for `transforms/river-depth.mjs`.
      riverProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 331,
        locate: "deeper than the vessel",
        values: [{ key: "safeFeet", findRe: "depth\\s*is\\s*at\\s*least", take: "int", span: 10 }],
      },
      seaDayProse: {
        shape: "proseValues",
        book: "rr",
        valueBlocks: [
          {
            id: "direction",
            printedPage: 318,
            locate: "tacking vessels are moving at",
            values: [
              { key: "directionDice", findRe: "roll\\s+(\\d*d\\d+)\\s+to\\s+determine\\s+wind\\s+direction", group: 1, take: "dice" },
              { key: "madeGood", findRe: "only\\s+move\\s+(\\d+)\\s*%\\s+of\\s+that\\s+distance", group: 1, take: "int" },
            ],
          },
          {
            id: "mariner",
            printedPage: 315,
            locate: "SEAFARERS",
            values: [{ key: "points", findRe: "mariners\\s+treat\\s+points\\s+of\\s+sail\\s+as", take: "wordInt", span: 12 }],
          },
          {
            id: "strength",
            printedPage: 319,
            locate: "Master Mariners:",
            values: [
              { key: "beamOver", findRe: "on\\s+a\\s+beam\\s+reach\\s*\\(\\s*[x×]\\s*(\\d+)\\s*/\\s*(\\d+)", group: 1, take: "int" },
              { key: "beamUnder", findRe: "on\\s+a\\s+beam\\s+reach\\s*\\(\\s*[x×]\\s*(\\d+)\\s*/\\s*(\\d+)", group: 2, take: "int" },
              { key: "broadOver", findRe: "as\\s+if\\s+broad\\s+reaching\\s*\\(\\s*[x×]\\s*(\\d+)\\s*/\\s*(\\d+)", group: 1, take: "int" },
              { key: "broadUnder", findRe: "as\\s+if\\s+broad\\s+reaching\\s*\\(\\s*[x×]\\s*(\\d+)\\s*/\\s*(\\d+)", group: 2, take: "int" },
              { key: "strongTackOver", findRe: "mariners\\s+can\\s+tack\\s+at\\s+(\\d+)\\s*/\\s*(\\d+)", group: 1, take: "int" },
              { key: "strongTackUnder", findRe: "mariners\\s+can\\s+tack\\s+at\\s+(\\d+)\\s*/\\s*(\\d+)", group: 2, take: "int" },
              { key: "strengthDice", findRe: "roll\\s+(\\d*d\\d+)\\s+to\\s+determine\\s+wind\\s+strength", group: 1, take: "dice" },
              { key: "winter", findRe: "add\\s*\\+\\s*(\\d+)\\s+to\\s+the\\s+wind\\s+strength\\s+roll\\s+if", group: 1, take: "int" },
              { key: "galeDice", findRe: "roll\\s+(\\d*d\\d+)\\s+to\\s+randomly\\s+determine", group: 1, take: "dice" },
              { key: "galeDamage", findRe: "suffers\\s+(\\d*d\\d+)\\s+slashing\\s+structural\\s+damage\\s+per\\s+hour", group: 1, take: "dice" },
            ],
          },
          {
            id: "weather",
            printedPage: 321,
            locate: "Weathering the Seas",
            values: [
              { key: "fogSpeedLost", findRe: "vessels\\s+near\\s+a\\s+coast\\s+by\\s+([^.]{1,20}?)\\s+but", group: 1, take: "fractionWord" },
              { key: "fogNavigation", findRe: "throws\\s+suffer\\s+a\\s*[-−–]\\s*(\\d+)\\s+penalty\\s+in\\s+foggy", group: 1, take: "int" },
              { key: "rainNavigation", findRe: "throws\\s+suffer\\s+a\\s*[-−–]\\s*(\\d+)\\s+penalty\\s+in\\s+rainy", group: 1, take: "int" },
            ],
          },
          {
            id: "fishing",
            printedPage: 321,
            locate: "Surviving the Seas",
            values: [
              { key: "target", findRe: "fishing\\s+proficiency\\s+throw\\s+of\\s+(\\d+)\\s*\\+", group: 1, take: "int" },
              { key: "survival", findRe: "gains\\s+a\\s*\\+\\s*(\\d+)\\s+bonus\\s+on\\s+his\\s+fishing", group: 1, take: "int" },
              { key: "feeds", findRe: "enough\\s+to\\s+feed\\s+(\\d+)\\s+man", group: 1, take: "int" },
            ],
          },
          {
            id: "scurvy",
            printedPage: 321,
            locate: "Surviving the Seas",
            values: [
              { key: "months", findRe: "after\\s+(\\w+)\\s+months?\\s+eating", group: 1, take: "wordInt" },
              { key: "loss", findRe: "characters\\s+lose\\s+(\\d+)\\s+points?\\s+of\\s+str", group: 1, take: "int" },
              { key: "recover", findRe: "regains\\s+(\\d+)\\s+points?\\s+of\\s+str", group: 1, take: "int" },
            ],
          },
          {
            id: "snow",
            printedPage: 322,
            locate: "Snowy Conditions",
            values: [{ key: "snowSpeedLost", findRe: "reduce\\s+the\\s+speed\\s+of\\s+vessels\\s+by\\s+([^.]{1,20})\\.", group: 1, take: "fractionWord" }],
          },
        ],
      },
    },
  },
};
