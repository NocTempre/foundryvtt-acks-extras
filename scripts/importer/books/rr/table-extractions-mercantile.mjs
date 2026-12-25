// @ts-check
/**
 * The Revised Rulebook's table extraction map for the `mercantile` document
 * that the shared extractions do not hold: the demand a good must reach where
 * a market offers it only at an extreme (the merchandise table's footnote, RR
 * p. 374), and what a steady trade route is worth (RR p. 41, p. 375). Anchors only.
 * A small capital arrives as a run of its own, so an anchor on a table's words
 * allows a space after it; a table as wide as the page reads as one column.
 */

/** The class levels the monthly experience threshold is printed for, a row each. */
const THRESHOLD_LEVELS = Array.from({ length: 14 }, (_, index) => index + 1);

/** What a character may raise or invest in a market each month, by class; a class's figure follows its bare numeral. Printed alike on two pages. */
const CLASS_CEILINGS = [
  ...["i", "ii", "iii", "iv", "v", "vi"].map((numeral, at) => ({ key: `class${at + 1}Gp`, findRe: `\\b${numeral}\\s+(?=[\\d,]+\\s?gp)`, take: "gp", span: 12 })),
  { key: "perFamilies", findRe: "\\bper (?=[\\d,]+ families)", take: "int", span: 8 },
];

/** The Revised Rulebook's contribution for `mercantile`, `{docId: {tables}}`. */
export const mercantileExtractions = {
  mercantile: {
    pages: "RR 41-43, 371, 377, 379-384, 423-424",
    tables: {
      scarceDemandProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 374,
        locate: "Common and Precious Merchandise",
        values: [
          { key: "sellFrom", findRe: "if d ?m is", take: "signedInt", span: 4 },
          { key: "buyTo", findRe: "if d ?m is", occurrence: 2, take: "signedInt", span: 4 },
        ],
      },
      steadyRouteProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 41,
        locate: "Steady Trade Route",
        values: [
          { key: "levelShare", find: "he can add", take: "fractionWord", span: 12 },
          { key: "overCap", find: "reduce the market impact by", take: "int", span: 6 },
        ],
      },
      // The class levels each steady route is won at, the second and the third overleaf.
      steadyRouteLevels: {
        shape: "proseValues",
        book: "rr",
        printedPage: 41,
        pageSpan: 3,
        locate: "Steady Trade Route",
        values: ["through long", "the venturer establishes a second", "the venturer establishes a third"].map((opens, at) => (
          { key: `level${at + 1}`, findRe: `steady trade route \\(\\s*(\\d+)\\s*\\w*\\s*level\\s*\\)\\s*:\\s*${opens}`, group: 1, take: "int" }
        )),
      },
      routePriceProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 375,
        locate: "sowing season",
        values: [
          { key: "priceSteps", find: "modify by", take: "wordInt", span: 6 },
        ],
      },
      rumorProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 41,
        locate: "Rumormongering",
        values: [
          { key: "dice", find: "he can automatically learn", take: "rollFormula", span: 6 },
        ],
      },
      // Passenger and cargo carriage (RR pp. 379-381): what a trip's plan does to impact, the contract, its terms, charters.
      carriageImpactProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 379,
        locate: "Destination, Route, and Departure Date",
        colSplit: 700,
        yMax: 255,
        values: [
          { key: "largeClass", findRe: "d ?estination is c ?lass [ivx]+ or c ?lass", take: "roman", span: 4 },
          { key: "largeMarket", findRe: "d ?estination is c ?lass [ivx]+ or c ?lass", take: "signed", span: 30 },
          { key: "smallClass", findRe: "d ?estination is c ?lass", occurrence: 3, take: "roman", span: 4 },
          { key: "smallMarket", findRe: "d ?estination is c ?lass [ivx]+ or c ?lass", occurrence: 3, take: "signed", span: 30 },
          { key: "inRange", find: "range of trade of current market", take: "signed", span: 8 },
          { key: "unknown", find: "mysterious, unknown, legendary", take: "signed", span: 14 },
          { key: "easyWays", find: "roads, rivers, and coastlines", take: "signed", span: 8 },
          { key: "hardHex", find: "and/or ocean terrain", take: "signed", span: 8 },
          { key: "riverNotSea", find: "travels on river when", take: "signed", span: 110 },
          { key: "roadNotRiver", find: "travels on road when river", take: "signed", span: 80 },
          { key: "roadNotSea", find: "travels on road when sea", take: "signed", span: 80 },
          { key: "soonDays", find: "departure is more than", take: "int", span: 6 },
          { key: "lateDays", find: "days away and less than", take: "int", span: 6 },
          { key: "offDay", find: "departure is less than", take: "signed", span: 60 },
          { key: "recent", find: "on route to destination in last", take: "signed", span: 16 },
          { key: "recentDays", find: "on route to destination in last", take: "int", span: 6 },
        ],
      },
      carriageContractProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 379,
        locate: "Contract of Carriage",
        values: [
          { key: "bribeWage", find: "target of the bribes earns", take: "int", span: 10 },
          { key: "bands", findRe: "adjusted d ?ie r ?oll", take: "bandEdges", span: 170 },
        ],
      },
      carriageTermsProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 380,
        locate: "Carriage Shipping Rate",
        values: [
          { key: "rateCut", find: "to reduce his rate by", take: "pct", span: 8 },
          { key: "upFront", find: "shippers will generally pay", take: "fractionWord", span: 6 },
          { key: "barMonths", findRe: "circumstances change or ([a-z]+) months?", group: 1, words: { a: 1, one: 1, two: 2, three: 3 } },
          { key: "scepticDrop", findRe: "market class and the carrier.s market impact by", take: "int", span: 6 },
          { key: "stoneCp", find: "the rate is", take: "num", span: 10 },
          { key: "roadMiles", find: "cp per", take: "int", span: 6 },
          { key: "riverMiles", find: "cp per", occurrence: 2, take: "int", span: 6 },
          { key: "seaMiles", find: "cp per", occurrence: 3, take: "int", span: 6 },
          { key: "passengerGp", find: "cp / st", take: "int", span: 8 },
          { key: "passengerStone", find: "as a passenger weighing", take: "int", span: 6 },
        ],
      },
      carriageCharterProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 381,
        locate: "Check for Chartered Travel",
        // Short of the chapter's tab, which stands upright beside the column.
        column: { xMax: 590 },
        values: [
          { key: "die", find: "and/or travelers, the judge rolls", take: "rollFormula", span: 8 },
          { key: "target", find: "if the roll is", take: "int", span: 6 },
          { key: "distanceDie", find: "of their choice located", take: "rollFormula", span: 8 },
          { key: "backTimes", find: "must also pay for a return trip", take: "times", span: 14 },
          { key: "distanceMiles", findRe: "\\d+d\\d+\\s*[×x]", take: "int", span: 8 },
          { key: "rationCp", find: "rations cost", take: "int", span: 6 },
          { key: "rationStone", find: "and weigh", take: "int", span: 6 },
        ],
      },
      // Cargo handling, warehouse space and prices that drift (RR p. 375, p. 377).
      cargoHandlingProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 377,
        locate: "Cargo Handling Time and Cost",
        colSplit: 700,
        yMax: 270,
        values: [
          { key: "stonesPerHour", findRe: "warehouse \\d+ workers \\d+ st ?/ ?hour \\d+ hours? ?/", take: "int", span: 8 },
          { key: "stonesPerGp", findRe: "warehouse \\d+ workers \\d+ st ?/ ?hour \\d+ hours? ?/ ?\\d+ st \\d+ ?gp ?/", take: "int", span: 8 },
          { key: "outsideTimes", findRe: "(d ?oubled|t ?ripled) if loading", group: 1, words: { "doubled": 2, "d oubled": 2, "tripled": 3, "t ripled": 3 } },
        ],
      },
      // What goods lose with nobody watching them handled (RR p. 377), and how fast passengers board (RR p. 382).
      unwatchedLossProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 377,
        locate: "Cargo Handling Time and Cost",
        values: [{ key: "lossDice", find: "unloading may result in a loss of", take: "rollFormula", span: 10 }],
      },
      boardingProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 382,
        locate: "Embark Passengers and Load Cargo",
        values: [{ key: "headsPerTurn", findRe: "one turn \\(\\d+ minutes\\) per", take: "int", span: 6 }],
      },
      warehouseProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 377,
        locate: "Transport or Store Goods",
        values: [
          { key: "rentCp", find: "rented at a cost of", take: "int", span: 6 },
          { key: "perFamily", find: "a market typically has", take: "int", span: 6 },
        ],
      },
      warehouseImpactProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 371,
        locate: "Warehouse Space",
        values: [
          { key: "heldMonths", find: "warehouse space in the market for at least", take: "wordInt", span: 6 },
        ],
      },
      priceDriftProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 375,
        locate: "Exhaustion of Arbitrage",
        values: [
          { key: "wornPct", find: "opportunity for arbitrage. there is a", take: "pct", span: 8 },
          { key: "wornSteps", find: "the price increases by", take: "wordInt", span: 8 },
          { key: "resetPct", find: "same market, assume there is a", take: "pct", span: 8 },
          { key: "hoursPerDay", find: "dedicated activity (", take: "int", span: 6 },
        ],
      },
      // Borrowing from the merchants' guild (RR p. 42) and passive investment (RR pp. 383-384).
      capitalProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 42,
        locate: "Access to Capital",
        values: [
          { key: "openPct", find: "at an interest rate of", take: "pct", span: 8 },
          { key: "pledgedPct", find: "at an interest rate of", occurrence: 2, take: "pct", span: 8 },
          ...CLASS_CEILINGS,
        ],
      },
      guildhouseProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 43,
        locate: "By acquiring a guildhouse",
        values: [
          { key: "leastGp", find: "a guildhouse worth at least", take: "gp", span: 12 },
          { key: "followers", find: "attract followers to his service.", take: "rollFormula", span: 6 },
          { key: "weeks", find: "to serve him as followers within", take: "rollFormula", span: 6 },
        ],
      },
      monopolyProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 43,
        locate: "Monopoly Power",
        values: [
          { key: "familyGp", find: "thereafter, he earns", take: "gp", span: 6 },
        ],
      },
      investmentProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 383,
        locate: "Making an Investment",
        values: [
          { key: "dayGp", findRe: "of dedicated activity \\(\\d+ hours\\) per", take: "gp", span: 10 },
          { key: "freeCount", find: "a character can make", take: "wordInt", span: 4 },
          { key: "overPenalty", find: "all of his businesses suffer a", take: "signed", span: 6 },
          ...CLASS_CEILINGS,
          { key: "risk1", findRe: "([a-z]+) investments prioritize", group: 1, take: "printed" },
          { key: "rate1Pct", find: "base rate of return of", occurrence: 1, take: "num", span: 8 },
          { key: "risk2", findRe: "([a-z]+) investments seek a steady", group: 1, take: "printed" },
          { key: "rate2Pct", find: "base rate of return of", occurrence: 2, take: "num", span: 8 },
          { key: "risk3", findRe: "([a-z]+) investments seek a balance", group: 1, take: "printed" },
          { key: "rate3Pct", find: "base rate of return of", occurrence: 3, take: "num", span: 8 },
          { key: "risk4", findRe: "([a-z]+) investments aim", group: 1, take: "printed" },
          { key: "rate4Pct", find: "base rate of return of", occurrence: 4, take: "num", span: 8 },
          { key: "risk5", findRe: "([a-z]+) investments offer", group: 1, take: "printed" },
          { key: "rate5Pct", find: "base rate of return of", occurrence: 5, take: "num", span: 8 },
        ],
      },
      liquidationProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 384,
        locate: "Liquidating an Investment",
        values: [
          { key: "months2", find: "it takes", take: "wordInt", span: 12 },
          { key: "months3", findRe: "to liquidate a [a-z]+ investment,", take: "wordInt", span: 12 },
          { key: "months4", findRe: "to liquidate a [a-z]+ investment,", occurrence: 2, take: "wordInt", span: 12 },
          { key: "months5", findRe: "to liquidate a [a-z]+ investment, and", take: "rollFormula", span: 8 },
          { key: "months5More", findRe: "to liquidate a [a-z]+ investment, and \\d+d\\d+ ?\\+", take: "int", span: 4 },
        ],
      },
      // Experience from a venture's profit: the income past which a level earns any, and who the profit is counted to.
      monthlyXpThreshold: {
        shape: "gridRows",
        book: "rr",
        printedPage: 423,
        locate: "Monthly XP Threshold",
        column: { xMin: 186, xMax: 310, yMin: 170, yMax: 330 },
        labelMaxX: 225,
        cellColumns: [{ key: "gp", x: 255, w: 45, row: true, pattern: "int" }],
        rows: THRESHOLD_LEVELS.map((level) => ({ key: String(level), labelRe: `^${level}$`, set: { level } })),
        emit: { container: "rows", keyField: "id" },
      },
      ventureProfitProse: {
        shape: "proseValues",
        book: "rr",
        printedPage: 424,
        locate: "When a venture earns a profit",
        values: [
          { key: "ownersPct", find: "of the profit goes to the owner", before: true, take: "pct", span: 6 },
          { key: "operatorsPct", find: "cargo), while", take: "pct", span: 6 },
        ],
      },
    },
  },
};
