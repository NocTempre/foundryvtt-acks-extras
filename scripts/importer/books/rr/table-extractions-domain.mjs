// @ts-check
/**
 * The Revised Rulebook's table extraction for the `domain` document that the
 * shared extractions do not hold, the favors and duties chart (RR 346) and what
 * getting, surveying and improving land takes (RR 337-341) among them.
 * Anchors only: every name and figure is read from the Judge's own copy at
 * import (docs/importer/PIPELINE.md), and `transforms/favors.mjs` lays them out
 * as rows. A file here never imports another book's folder or
 * `table-extractions.mjs`.
 */

/** The Revised Rulebook's contribution for `domain`, `{docId: {tables}}`; the shared document's pages cover it. */
export const domainExtractions = {
  domain: {
    tables: {
      // The favors and duties a lord hands down (RR 346), for
      // `transforms/favors.mjs`: each entry's roll and name as the page prints
      // them, and the figures its sentences give. The table is set across the page.
      favorsPrinted: {
        shape: "proseValues",
        printedPage: 346,
        locate: "Favor/Duty Table",
        colSplit: 600,
        column: { xMin: 45, xMax: 600 },
        yMax: 512,
        values: [
          ...Object.entries({ construction: "construction", scutage: "scutage", council: "call to council", arms: "call to arms", loan: "loan", revoked: "previous duty/favor revoked", monopoly: "charter of monopoly", gift: "gift", office: "office", troops: "troops", land: "grant of land" }).flatMap(([key, anchor]) => [
            // The least and the greatest roll, the same figure where the page prints one.
            { key: `${key}Min`, findRe: `(\\d+)(?:\\s*[–-]\\s*\\d+)?\\s*${anchor}:`, group: 1, take: "int" },
            { key: `${key}Max`, findRe: `(\\d+)\\s*${anchor}:`, group: 1, take: "int" },
            { key: `${key}Name`, findRe: `\\d+\\s*(${anchor}):`, group: 1, take: "printed" },
          ]),
          { key: "constructionCapGp", find: "expends a total of", take: "gp", span: 12 },
          { key: "scutageGp", find: "tax is equal to", take: "gp", span: 8 },
          { key: "armsGp", find: "troop wages equal to", take: "gp", span: 8 },
          { key: "loanGp", find: "demands a loan equal to", take: "gp", span: 8 },
          { key: "giftGp", find: "value at least equal to", take: "gp", span: 8 },
          { key: "troopsGp", find: "equal to at least", take: "gp", span: 8 },
          // What a monopoly does to its holder's trade: how many times the volume, and the steps of price.
          { key: "monopolyVolume", find: "buy or sell", take: "times", span: 10 },
          { key: "monopolySteps", findRe: "prices are adjusted by (\\d+) price step", group: 1, take: "int" },
          { key: "revokeFavor", findRe: "favor \\((\\d+)\\) or duty \\(\\d+\\s*[–-]\\s*(\\d+)\\)", group: 1, take: "int" },
          { key: "revokeMax", findRe: "favor \\((\\d+)\\) or duty \\(\\d+\\s*[–-]\\s*(\\d+)\\)", group: 2, take: "int" },
        ],
      },
      loyaltyProse: { shape: "proseValues", printedPage: 345, locate: "Hireling Loyalty", locateBare: true, column: { xMin: 68, xMax: 316 }, yMin: 660, yMax: 730, values: [{ key: "eachExtra", findRe: "cumulative -(\\d+) penalty for each additional duty", group: 1, take: "int" }] },
      // The families that come with a ruler's followers (RR 339), by the hex:
      // each classification's dice, and what every die's total is multiplied by.
      followerFamilies: {
        shape: "proseValues",
        printedPage: 339,
        locate: "Families Arriving with Followers",
        locateBare: true,
        values: Object.entries({ civilized: "c\\s*ivilized", borderlands: "borderlands", outlands: "o\\s*utlands" }).flatMap(([key, label]) => [
          { key: `${key}Dice`, findRe: `${label}\\s*(\\d+d\\d+(?:\\s*\\+\\s*\\d+)?)\\s*[×x]`, group: 1, take: "printed" },
          { key: `${key}Times`, findRe: `${label}\\s*\\d+d\\d+(?:\\s*\\+\\s*\\d+)?\\s*[×x]\\s*(\\d+)`, group: 1, take: "int" },
        ]),
      },
      // What land costs to buy (RR 337), how near a city makes a new domain's
      // class (RR 338), what improves land (RR 341), and what beating the
      // bandits does for a domain's morale (RR 351).
      landRules: {
        shape: "proseValues",
        valueBlocks: [
          { id: "price", printedPage: 337, locate: "Acquiring the Domain", locateBare: true, values: [
            { key: "acreGp", find: "civilized territory typically costs", take: "gp", span: 8 },
            { key: "hexSqMiles", findRe: "encompass a\\s*(\\d+)-?\\s*square\\s*mile territory\\s*\\(one 6-mile", group: 1, take: "int" },
          ] },
          { id: "nearness", printedPage: 338, locate: "Land Value", locateBare: true, values: ["civilized", "borderlands"].map((key) => ({ key, findRe: `classified as\\s*${key}\\s*if all of its\\s*territory is within\\s*(\\d+)`, group: 1, take: "int" })) },
          { id: "survey", printedPage: 338, locate: "Land Value", locateBare: true, values: [{ key: "misread", find: "fails with an unmodified", take: "int", span: 6 }] },
          { id: "improve", printedPage: 341, locate: "Improving Land", locateBare: true, values: [
            { key: "costGp", findRe: "as a\\s*([\\d,]+)\\s*gp construction project", group: 1, take: "int" },
            { key: "stepGp", findRe: "6-mile hex by\\s*(\\d+)\\s*gp", group: 1, take: "int" },
            { key: "mostGp", find: "never be increased by more than", take: "gp", span: 8 },
            { key: "ceilingGp", find: "never to more than", take: "gp", span: 8 },
          ] },
          { id: "bandits", printedPage: 351, locate: "Dealing with Bandits", locateBare: true, values: [
            { key: "beaten", find: "morale of his domain is increased by", take: "int", span: 6 },
          ] },
        ],
      },
      // The land surveyor's target by terrain (RR 338), by the grounds this module travels over.
      landSurvey: {
        shape: "proseValues",
        printedPage: 338,
        locate: "Land Value",
        locateBare: true,
        column: { xMin: 45, xMax: 300 },
        yMin: 636,
        yMax: 692,
        values: Object.entries({ grassland: "clear,grass", scrubland: "scrub,hills", hills: "scrub,hills", barrens: "barren,desert", desert: "barren,desert", mountains: "mountains,forest", forest: "mountains,forest", swamp: "swamp,jungle", jungle: "swamp,jungle" })
          .map(([key, row]) => ({ key, findRe: `${row.replaceAll(/(?<=.)(?=.)/gu, "\\s*")}\\s*(\\d+)\\+`, group: 1, take: "int" })),
      },
      // What raises a domain's classification at a month's end (RR 340): the
      // three ways into each class, and how much further along the prestige
      // table a demi-human people grows.
      classAdvance: {
        shape: "proseValues",
        printedPage: 340,
        locate: "Limits of Growth",
        locateBare: true,
        values: ["borderlands", "civilized"].flatMap((key, i) => [
          { key: `${key}Families`, find: "the domain has at least", occurrence: i + 1, take: "int", span: 10 },
          { key: `${key}RoadMiles`, find: "by road to a small town within", occurrence: i + 1, take: "int", span: 10 },
          { key: `${key}Morale`, find: "has a morale score of", occurrence: i * 2 + 1, take: "signed", span: 10 },
          { key: `${key}Hexes`, find: "has a territory of at least", occurrence: i + 1, take: "int", span: 10 },
          { key: `${key}Spread`, find: "hexes populated by at least", occurrence: i + 1, take: "int", span: 10 },
          { key: `${key}SpreadMorale`, find: "has a morale score of", occurrence: i * 2 + 2, take: "signed", span: 10 },
          { key: `${key}CityMiles`, findRe: "in the domain that is within\\s*(\\d+)", occurrence: i + 1, group: 1, take: "int" },
        ]),
      },
      peopleGrowth: {
        shape: "proseValues",
        printedPage: 340,
        locate: "Immigration from Prestige",
        locateBare: true,
        values: [
          { key: "elf", find: "in population as if they were", occurrence: 1, take: "wordInt", span: 5 },
          { key: "dwarf", find: "in population as if they were", occurrence: 2, take: "wordInt", span: 5 },
        ],
      },
      // Clanholds and the domains between a clanhold and an ordinary one (RR 353-354).
      domainKinds: {
        shape: "proseValues",
        valueBlocks: [
          {
            id: "clanhold",
            printedPage: 353,
            locate: "Barbarian Clanholds",
            locateBare: true,
            values: [
              { key: "perHex", find: "outlands domains. they cannot exceed", take: "int", span: 10 },
              { key: "growthRows", find: "as if it were", take: "wordInt", span: 10 },
              { key: "urbanUnder", find: "settlements are limited to less than", take: "int", span: 10 },
              { key: "urbanPct", find: "families in a clanhold exceed", take: "num", span: 10 },
            ],
          },
          {
            id: "lord",
            printedPage: 354,
            locate: "Transitional Domains",
            locateBare: true,
            values: [{ key: "morale", find: "do not suffer the special", take: "signed", span: 10 }],
          },
          {
            id: "transitional",
            printedPage: 354,
            locate: "Transitional Domains",
            locateBare: true,
            values: [
              { key: "perHex", find: "transitional domain can exceed", take: "int", span: 10 },
              { key: "landShare", find: "peasant families provide only", take: "fractionWord", span: 6 },
              { key: "gpPerDie", find: "is halved, e.g. it takes", take: "gp", span: 10 },
              { key: "tradeCapGp", find: "trade revenue cannot exceed", take: "gp", span: 10 },
              { key: "civilizedMiles", find: "can be civilized, but only if within", take: "int", span: 10 },
              { key: "borderlandsMiles", find: "can be borderlands, but only if within", take: "int", span: 10 },
            ],
          },
        ],
      },
      // A ruler's own work on the domain (RR 352-353): what administering it
      // adds to its experience and how long it takes, and what overseeing an investment adds to each die.
      rulerWork: {
        shape: "proseValues",
        valueBlocks: [
          { id: "administer", printedPage: 352, locate: "Ruling the Realm", locateBare: true, values: [
            { key: "xpPct", find: "domain morale rolls and a", take: "pct", span: 10 },
            { key: "perDay", findRe: "requires \\d+/(\\d+)", group: 1, take: "int" },
            { key: "classesUnder", findRe: "\\((\\d+)\\s*[–-]\\s*market\\s*class", group: 1, take: "int" },
          ] },
          { id: "oversee", printedPage: 353, locate: "Overseeing Investments", locateBare: true, values: [{ key: "perDie", findRe: "will attract\\s*\\d+d\\d+\\s*\\+\\s*(\\d+)", group: 1, take: "int" }] },
        ],
      },
      // How long a lord waits for each part of what he calls for (RR 346), by title, highest first as `titles` lists them.
      musterPeriods: {
        shape: "gridRows",
        printedPage: 346,
        locate: "Calling to Arms",
        column: { xMin: 150, xMax: 295, yMin: 545, yMax: 620 },
        labelMaxX: 205,
        cellColumns: [{ key: "period", x: 208, row: true, pattern: "raw" }],
        rows: Array.from({ length: 7 }, (_, i) => ({ key: `rank${i + 1}`, labelRe: "^[a-z ]+$" })),
      },
      // The parts of it that come after the first period and the second (RR 346); the rest comes after the third.
      musterShares: {
        shape: "proseValues",
        printedPage: 346,
        locate: "Calling to Arms",
        locateBare: true,
        values: [
          { key: "first", findRe: "(half) the requested", group: 1, take: "fractionWord" },
          { key: "second", find: "begins mustering troops.", take: "fractionWord", span: 20 },
        ],
      },
      // What a domain's own people give an army (RR 430, 432-433): how many to how many families, how the
      // untrained stand, what calling the militia costs the domain's morale, and how followers stand.
      levies: {
        shape: "proseValues",
        valueBlocks: [
          { id: "conscript", printedPage: 430, locate: "Conscripts", locateBare: true, column: { xMin: 295 }, values: [
            { key: "count", findRe: "up to (\\d+) conscripts? per \\d+ peasant", group: 1, take: "int" },
            { key: "families", findRe: "up to \\d+ conscripts? per (\\d+) peasant", group: 1, take: "int" },
            { key: "hitDie", findRe: "have (\\d+d\\d+) hit points each", group: 1, take: "dice" },
            { key: "morale", find: "have morale scores of", take: "signed", span: 6 },
          ] },
          { id: "conscriptLoyalty", printedPage: 432, locate: "Conscript Morale", locateBare: true, column: { xMax: 295 }, values: [
            { key: "loyalty", findRe: "and loyalty of ([+-]?\\d+)", group: 1, take: "int" },
          ] },
          { id: "militia", printedPage: 432, locate: "Militia", locateBare: true, column: { xMax: 295 }, values: [
            { key: "count", findRe: "up to (\\d+) additional peasants per \\d+ families", group: 1, take: "int" },
            { key: "families", findRe: "up to \\d+ additional peasants per (\\d+) families", group: 1, take: "int" },
            { key: "smallCost", find: "domain morale is also reduced by", take: "int", span: 6 },
            { key: "smallCount", findRe: "by levying (\\d+) or fewer peasants", group: 1, take: "int" },
            { key: "largeCost", findRe: "families, and by (\\d+) points? by levying", group: 1, take: "int" },
          ] },
          { id: "clanhold", printedPage: 433, locate: "Clanhold Warriors", locateBare: true, column: { xMax: 320 }, values: [
            { key: "count", findRe: "up to (\\d+) clanhold warriors? per peasant family", group: 1, take: "int" },
            { key: "veterans", findRe: "one-?\\s*(third|quarter|fourth|half) of clanhold warriors levied are veterans", group: 1, take: "fractionWord" },
          ] },
          { id: "follower", printedPage: 433, locate: "Follower Morale", locateBare: true, column: { xMax: 320 }, values: [
            { key: "loyalty", find: "loyalty score for followers is", take: "signed", span: 5 },
            { key: "fanaticLoyalty", findRe: "or (\\+\\d+) for fanatical", group: 1, take: "signed" },
            { key: "morale", findRe: "by mercenary type (\\+\\d+) for ordinary", group: 1, take: "signed" },
            { key: "fanaticMorale", findRe: "for ordinary followers or (\\+\\d+) for", group: 1, take: "signed" },
          ] },
        ],
      },
      // The loyalty a vassal who is no henchman starts from (RR 347).
      strangerVassal: {
        shape: "proseValues",
        printedPage: 347,
        locate: "Non-Henchman Vassals",
        locateBare: true,
        values: [
          { key: "near", find: "rulers have a base loyalty of", take: "signed", span: 10 },
          { key: "far", findRe: "non-?\\s*henchman.s\\s*base\\s*loyalty\\s*is\\s*(-\\d+)", group: 1, take: "signed" },
        ],
      },
    },
  },
};
