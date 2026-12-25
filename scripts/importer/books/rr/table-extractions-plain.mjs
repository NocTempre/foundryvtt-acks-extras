// @ts-check
/**
 * The Revised Rulebook's tables no engine reads yet, one finished table each.
 * Geometry and headings only: every row and figure is read from the Judge's own
 * copy at import, and each table is stored as it is printed (`plain-grids.mjs`).
 */
import { artilleryAim, artilleryNotes, artilleryRatings, artilleryScatter, fireSiphon } from "./artillery-tables.mjs";
import { plainGrid } from "../../plain-grids.mjs";

/** The Revised Rulebook's contribution, `{docId: {pages, tables}}`. */
export const plainExtractions = {
  proficiencyTables: {
    pages: "RR 54, 106-107, 111-112",
    tables: {
      inspireHope: plainGrid({ page: 54, locate: "Inspire Hope", column: { xMin: 60, xMax: 250, yMin: 572, yMax: 736 }, label: 120, rows: 14, cells: { dice: { x: 126, w: 30 } } }),
      animalCare: plainGrid({ page: 106, locate: "Animal Husbandry Proficiency Progression", column: { xMin: 46, xMax: 483, yMin: 120, yMax: 152 }, label: 150, rows: 3, cells: { rank: { x: 152, w: 44, pattern: "intDash" }, monthlyPay: { x: 198, w: 52 }, dailyPatients: { x: 252, w: 25, pattern: "intDash" }, skills: { x: 279, w: 204 } } }),
      animalTraining: plainGrid({ page: 106, locate: "Animal Husbandry", column: { xMin: 46, xMax: 463, yMin: 697, yMax: 740 }, label: 150, rows: 4, cells: { rank: { x: 152, w: 44, pattern: "intDash" }, wage: { x: 198, w: 37 }, trainableAnimals: { x: 237, w: 226 } } }),
      engineering: plainGrid({ page: 107, locate: "Number of Workers Allowed", column: { xMin: 73, xMax: 426, yMin: 120, yMax: 163 }, label: 177, rows: 4, cells: { rank: { x: 179, w: 57, pattern: "intDash" }, constructionRate: { x: 238, w: 45 }, workers: { x: 285, w: 141 } } }),
      familiars: plainGrid({ page: 111, locate: "Familiar", column: { xMin: 73, xMax: 519, yMin: 96, yMax: 196 }, label: 127, rows: 9, cells: { characteristics: { x: 129, w: 390 } } }),
      fightingStyles: plainGrid({ page: 111, locate: "Fighting Style Specializations", column: { xMin: 73, xMax: 258, yMin: 666, yMax: 721 }, label: 184, rows: 5, cells: { bonus: { x: 186, w: 72 } } }),
      healers: plainGrid({ page: 112, locate: "Healing", column: { xMin: 45, xMax: 560, yMin: 122, yMax: 150 }, label: 150, rows: 3, cells: { rank: { x: 151, w: 45, pattern: "intDash" }, monthlyPay: { x: 197, w: 54 }, dailyPatients: { x: 252, w: 25, pattern: "intDash" }, skills: { x: 278, w: 282 } } }),
      scholars: plainGrid({ page: 112, locate: "Knowledge", column: { xMin: 303, xMax: 560, yMin: 667, yMax: 696 }, label: 372, rows: 3, cells: { rank: { x: 373, w: 44, pattern: "intDash" }, monthlyPay: { x: 418, w: 38 }, skills: { x: 457, w: 103 } } }),
    },
  },
  coinage: {
    pages: "RR 123",
    tables: {
      exchange: plainGrid({ page: 123, locate: "COINS AND MONEY", column: { xMin: 73, xMax: 308, yMin: 442, yMax: 496 }, label: 163, rows: 5, cells: { copper: { x: 165, w: 27, pattern: "intDash" }, silver: { x: 194, w: 29 }, electrum: { x: 225, w: 26 }, gold: { x: 253, w: 29 }, platinum: { x: 284, w: 24 } } }),
    },
  },
  structures: {
    pages: "RR 132-133",
    tables: {
      strongholds: plainGrid({ page: 132, locate: "Stronghold Structures", column: { xMin: 46, xMax: 527, yMin: 118, yMax: 490 }, label: 282, rows: 33, cells: { cost: { x: 284, w: 74 }, structuralHp: { x: 360, w: 77, pattern: "intDash" }, armorClass: { x: 439, w: 49, pattern: "intDash" }, unitCapacity: { x: 490, w: 37 } } }),
      civilian: plainGrid({ page: 132, locate: "Structural HP", column: { xMin: 46, xMax: 516, yMin: 516, yMax: 594 }, label: 286, rows: 7, cells: { cost: { x: 288, w: 75 }, structuralHp: { x: 365, w: 72, pattern: "intDash" }, armorClass: { x: 439, w: 61, pattern: "intDash" }, unitCapacity: { x: 502, w: 14, pattern: "num" } } }),
      subterranean: plainGrid({ page: 132, locate: "Subterranean Structures", column: { xMin: 46, xMax: 513, yMin: 620, yMax: 720 }, label: 282, rows: 9, cells: { cost: { x: 284, w: 74 }, structuralHp: { x: 360, w: 77, pattern: "intDash" }, armorClass: { x: 439, w: 63, pattern: "intDash" }, unitCapacity: { x: 504, w: 9, pattern: "intDash" } } }),
      accessories: plainGrid({ page: 133, locate: "Structure Accessories", column: { xMin: 73, xMax: 306, yMin: 92, yMax: 214 }, label: 251, rows: 11, cells: { cost: { x: 253, w: 53 } } }),
      civic: plainGrid({ page: 133, locate: "Civic Facilities and Monuments", column: { xMin: 73, xMax: 558, yMin: 253, yMax: 341 }, label: 511, rows: 8, cells: { cost: { x: 513, w: 45 } } }),
      traps: plainGrid({ page: 133, locate: "Structure Accessories", column: { xMin: 73, xMax: 554, yMin: 381, yMax: 599 }, label: 516, rows: 18, cells: { cost: { x: 518, w: 36 } } }),
      roads: plainGrid({ page: 133, locate: "Structure Accessories", column: { xMin: 329, xMax: 549, yMin: 92, yMax: 158 }, label: 522, rows: 6, cells: { cost: { x: 524, w: 25 } } }),
    },
  },
  warMachines: {
    pages: "RR 136-137, 140, 156, 158, 298-299",
    tables: {
      artillery: plainGrid({ page: 136, locate: "War Machines", column: { xMin: 46, xMax: 539, yMin: 116, yMax: 341 }, label: 256, rows: 20, cells: { cost: { x: 258, w: 45 }, secondItem: { x: 305, w: 200 }, secondCost: { x: 507, w: 32 } } }),
      naval: plainGrid({ page: 136, locate: "War Machines", column: { xMin: 46, xMax: 539, yMin: 367, yMax: 410 }, label: 245, rows: 4, cells: { cost: { x: 247, w: 56 }, secondItem: { x: 305, w: 192 }, secondCost: { x: 499, w: 40 } } }),
      siegeEngines: plainGrid({ page: 136, locate: "Siege Engines", column: { xMin: 46, xMax: 539, yMin: 436, yMax: 514 }, label: 256, rows: 7, cells: { cost: { x: 258, w: 45 }, secondItem: { x: 305, w: 197 }, secondCost: { x: 504, w: 35 } } }),
      artilleryRatings,
      artilleryNotes,
      artilleryScatter,
      artilleryAim,
      fireSiphon,
      barding: plainGrid({ page: 140, locate: "Armor and Barding", column: { xMin: 46, xMax: 526, yMin: 685, yMax: 740 }, label: 104, rows: 5, cells: { colossalCost: { x: 106, w: 47 }, colossalEncumbrance: { x: 155, w: 39 }, giganticCost: { x: 196, w: 47 }, giganticEncumbrance: { x: 245, w: 37 }, hugeCost: { x: 284, w: 40 }, hugeEncumbrance: { x: 326, w: 47 }, largeCost: { x: 375, w: 38 }, largeEncumbrance: { x: 415, w: 42 }, manSizedCost: { x: 459, w: 48 }, manSizedEncumbrance: { x: 509, w: 17 } } }),
      fuelExplosion: plainGrid({ page: 156, locate: "War Machine", column: { xMin: 113, xMax: 270, yMin: 96, yMax: 130 }, label: 194, rows: 3, cells: { explosion: { x: 196, w: 74 } } }),
      siegeTowers: plainGrid({ page: 158, locate: "Standard", column: { xMin: 302, xMax: 521, yMin: 103, yMax: 204 }, label: 386, rows: 9, cells: { standard: { x: 388, w: 50 }, large: { x: 440, w: 49 }, huge: { x: 491, w: 30 } } }),
    },
  },
  gearTables: {
    pages: "RR 159, 161",
    tables: {
      masterwork: plainGrid({ page: 159, locate: "Masterwork and", column: { xMin: 73, xMax: 545, yMin: 657, yMax: 734 }, label: 275, rows: 7, cells: { cost: { x: 277, w: 44 }, secondItem: { x: 323, w: 207 }, secondCost: { x: 532, w: 13, pattern: "num" } } }),
      encumbrance: plainGrid({ page: 161, locate: "Encumbrance in Stone", column: { xMin: 73, xMax: 272, yMin: 267, yMax: 332 }, label: 159, rows: 6, cells: { encumbrance: { x: 161, w: 111 } } }),
      animalLoads: plainGrid({ page: 161, locate: "Animal", column: { xMin: 73, xMax: 525, yMin: 572, yMax: 740 }, label: 198, rows: 15, cells: { explorationSpeed: { x: 200, w: 60 }, combatSpeed: { x: 262, w: 59 }, runningSpeed: { x: 323, w: 60 }, expeditionSpeed: { x: 385, w: 60 }, normalLoad: { x: 447, w: 59, pattern: "intDash" }, maximumLoad: { x: 508, w: 17, pattern: "intDash" } } }),
    },
  },
  spellTables: {
    pages: "RR 209, 399, 401-402, 408",
    tables: {
      controlWeather: plainGrid({ page: 209, locate: "Control Weather Effects", column: { xMin: 91, xMax: 559, yMin: 111, yMax: 350 }, label: 135, rows: 10, cells: { effect: { x: 137, w: 422 } }, wrap: { below: true, tol: 60 } }),
      transitFrames: plainGrid({ page: 399, locate: "Frame Quality", column: { xMin: 114, xMax: 540, yMin: 651, yMax: 682 }, label: 152, rows: 3, cells: { elemental: { x: 154, w: 102 }, celestial: { x: 258, w: 102 }, darkness: { x: 362, w: 102 }, heaven: { x: 466, w: 74 } } }),
      consumePower: plainGrid({ page: 401, locate: "Elemental Place of Power", column: { xMin: 83, xMax: 562, yMin: 122, yMax: 671 }, label: 109, rows: 12, cells: { good: { x: 111, w: 151 }, evil: { x: 264, w: 151 }, elemental: { x: 417, w: 145 } }, wrap: { centered: true, tol: 30 }, raised: 5, rolled: "columns" }),
      emissary: plainGrid({ page: 402, locate: "Emissary Table", column: { xMin: 56, xMax: 285, yMin: 300, yMax: 714 }, label: 82, rows: 10, cells: { raceAndClass: { x: 84, w: 201 } }, wrap: { centered: true, tol: 16 }, rolled: "rows" }),
      experimentAdvantages: plainGrid({ page: 408, locate: "Experimental Advantage", column: { xMin: 338, xMax: 513, yMin: 666, yMax: 709 }, label: 379, rows: 4, cells: { effect: { x: 381, w: 132 } } }),
    },
  },
  researchTables: {
    pages: "RR 391, 397, 421, 423, 425",
    tables: {
      domainWorship: plainGrid({ page: 421, locate: "Families per Week", column: { xMin: 380, xMax: 513, yMin: 121, yMax: 220 }, label: 503, rows: 9, cells: { divinePower: { x: 505, w: 8, pattern: "intDash" } } }),
      xpThreshold: plainGrid({ page: 423, locate: "Monthly XP Threshold", column: { xMin: 203, xMax: 292, yMin: 171, yMax: 327 }, label: 259, rows: 14, cells: { threshold: { x: 261, w: 31, pattern: "intDash" } } }),
      breakthroughXp: plainGrid({ page: 425, locate: "Breakthrough Achieved", column: { xMin: 61, xMax: 256, yMin: 616, yMax: 648 }, label: 181, rows: 3, cells: { bonus: { x: 183, w: 73 } } }),
      effectCosts: plainGrid({ page: 391, locate: "Cost Requirements", column: { xMin: 74, xMax: 596, yMin: 472, yMax: 671 }, label: 242, rows: 18, cells: { componentCost: { x: 243, w: 105 }, materialCost: { x: 349, w: 109 }, researchCost: { x: 459, w: 137 } } }),
      ritualRepertoire: plainGrid({ page: 397, locate: "Ritual Spell Repertoire", column: { xMin: 345, xMax: 560, yMin: 94, yMax: 134 }, label: 440, rows: 4, cells: { repertoire: { x: 441, w: 119 } } }),
    },
  },
  delveMethods: {
    pages: "RR 266-267",
    tables: {
      openingDoors: plainGrid({ page: 266, locate: "Opening Door Method Table", column: { xMin: 51, xMax: 538, yMin: 650, yMax: 730 }, label: 130, rows: 7, cells: { useKey: { x: 132, w: 48 }, hastilyPick: { x: 182, w: 81 }, methodicallyPick: { x: 265, w: 97 }, batterDown: { x: 364, w: 69 }, bashOpen: { x: 435, w: 103 } } }),
      disablingTraps: plainGrid({ page: 267, locate: "Disabling Traps Method Table", column: { xMin: 248, xMax: 557, yMin: 102, yMax: 182 }, label: 328, rows: 7, cells: { hastyTrapbreaking: { x: 330, w: 123 }, methodicalTrapbreaking: { x: 455, w: 102 } } }),
    },
  },
  fightTables: {
    pages: "RR 282, 292, 302, 309",
    tables: {
      surpriseMatrix: plainGrid({ page: 282, locate: "Surprise Matrix", column: { xMin: 63, xMax: 523, yMin: 123, yMax: 229 }, label: 109, rows: 4, cells: { foreknowledgeAndSight: { x: 111, w: 106 }, foreknowledge: { x: 219, w: 106 }, sight: { x: 327, w: 106 }, neither: { x: 435, w: 88 } }, wrap: { tol: 12 } }),
      surpriseResult: plainGrid({ page: 282, locate: "Surprise Table", column: { xMin: 346, xMax: 499, yMin: 308, yMax: 329 }, label: 460, rows: 2, cells: { result: { x: 462, w: 37 } }, rolled: "rows", dice: true }),
      engagement: plainGrid({ page: 292, locate: "Man-Sized", column: { xMin: 121, xMax: 531, yMin: 674, yMax: 740 }, label: 176, rows: 6, cells: { small: { x: 178, w: 60 }, manSized: { x: 240, w: 59 }, large: { x: 301, w: 61 }, huge: { x: 364, w: 60 }, gigantic: { x: 426, w: 61 }, colossal: { x: 489, w: 42 } } }),
      surpriseRoll: {
        shape: "proseValues",
        printedPage: 282,
        locate: "To make a surprise roll",
        locateBare: true,
        values: [{ key: "die", findRe: "to\\s*make\\s*a\\s*surprise\\s*roll,\\s*the\\s*player\\s*or\\s*judge\\s*rolls", take: "rollFormula", span: 8 }],
      },
      // Cleaving in formation: the cleaves a stronger combatant gives up, and the fewest anybody has.
      unitCleaves: {
        shape: "proseValues",
        printedPage: 302,
        locate: "Cleaving in Mass Combat",
        values: [
          { key: "fewer", find: "HD are eligible for", take: "wordInt", span: 12 },
          { key: "least", find: "become eligible to take", take: "wordInt", span: 12 },
        ],
      },
      vehicleAttack: plainGrid({ page: 309, locate: "Vehicle Attack Table", column: { xMin: 92, xMax: 513, yMin: 103, yMax: 135 }, label: 321, rows: 3, cells: { charged: { x: 323, w: 190 } } }),
    },
  },
  seaTables: {
    pages: "RR 315, 318, 320, 323-324, 328, 330-331",
    tables: {
      mariners: plainGrid({ page: 315, locate: "Principality", column: { xMin: 73, xMax: 555, yMin: 661, yMax: 738 }, label: 162, rows: 7, cells: { continent: { x: 164, w: 51 }, empire: { x: 217, w: 52 }, kingdom: { x: 271, w: 52 }, principality: { x: 325, w: 51 }, duchy: { x: 378, w: 52 }, county: { x: 432, w: 49 }, march: { x: 483, w: 48 }, barony: { x: 533, w: 22 } } }),
      windDirection: plainGrid({ page: 318, locate: "Wind Direction", column: { xMin: 56, xMax: 237, yMin: 549, yMax: 649 }, label: 96, rows: 9, cells: { direction: { x: 98, w: 139 } }, rolled: "rows" }),
      visibility: plainGrid({ page: 320, locate: "Feature Perceived", column: { xMin: 61, xMax: 507, yMin: 92, yMax: 147 }, label: 175, rows: 5, cells: { daylight: { x: 177, w: 99 }, fullMoonlight: { x: 278, w: 95 }, halfMoonlight: { x: 375, w: 98 }, starlight: { x: 475, w: 32 } } }),
      pursuitTime: plainGrid({ page: 323, locate: "Evading vessel is", column: { xMin: 73, xMax: 254, yMin: 567, yMax: 632 }, label: 185, rows: 6, cells: { time: { x: 187, w: 67 } } }),
      vesselSizes: plainGrid({ page: 323, locate: "Vessel Sizes", column: { xMin: 329, xMax: 547, yMin: 315, yMax: 460 }, label: 432, rows: 13, cells: { length: { x: 434, w: 47 }, width: { x: 483, w: 54 }, hexes: { x: 539, w: 8, pattern: "intDash" } } }),
      hexesMoved: plainGrid({ page: 324, locate: "Vessel Speeds", column: { xMin: 346, xMax: 485, yMin: 147, yMax: 326 }, label: 469, rows: 16, cells: { hexes: { x: 471, w: 14, pattern: "num" } } }),
      missileRanges: plainGrid({ page: 328, locate: "Missile Attacks", column: { xMin: 327, xMax: 527, yMin: 102, yMax: 202 }, label: 404, rows: 9, cells: { short: { x: 406, w: 48 }, medium: { x: 456, w: 47 }, long: { x: 505, w: 22 } } }),
      ramming: plainGrid({ page: 328, locate: "Ramming", column: { xMin: 326, xMax: 527, yMin: 608, yMax: 717 }, label: 428, rows: 9, cells: { damage: { x: 430, w: 97 } } }),
      riverCurrent: plainGrid({ page: 330, locate: "Voyage Speed Modifier", column: { xMin: 356, xMax: 505, yMin: 523, yMax: 590 }, label: 433, rows: 6, cells: { voyageModifier: { x: 435, w: 70 } } }),
      draft: plainGrid({ page: 331, locate: "River Depth", column: { xMin: 329, xMax: 538, yMin: 526, yMax: 740 }, label: 514, rows: 19, cells: { draft: { x: 516, w: 22 } } }),
    },
  },
  domainTables: {
    pages: "RR 339, 343, 349, 352, 366",
    tables: {
      arrivingPeasants: plainGrid({ page: 339, locate: "Arriving Peasant Families", column: { xMin: 101, xMax: 293, yMin: 617, yMax: 650 }, label: 196, rows: 3, cells: { families: { x: 198, w: 95 } } }),
      moraleAdjustments: plainGrid({ page: 349, locate: "Domain Morale Modifiers", column: { xMin: 73, xMax: 548, yMin: 103, yMax: 271 }, label: 471, rows: 15, cells: { adjustment: { x: 473, w: 75 } } }),
      settlementBenchmarks: plainGrid({ page: 352, locate: "Settlement", column: { xMin: 303, xMax: 530, yMin: 200, yMax: 357 }, label: 413, rows: 14, cells: { monthlyIncome: { x: 415, w: 81 }, marketClass: { x: 498, w: 32 } } }),
      rulerTitles: plainGrid({ page: 343, locate: "Titles of Nobility", column: { xMin: 78, xMax: 596, yMin: 552, yMax: 626 }, label: 129, rows: 7, cells: { domainsRuled: { x: 130, w: 53 }, realmFamilies: { x: 184, w: 84 }, common: { x: 269, w: 63 }, imperial: { x: 333, w: 54 }, elven: { x: 388, w: 65 }, third: { x: 454, w: 63 }, fourth: { x: 518, w: 78 } } }),
      titleTribute: plainGrid({ page: 343, locate: "Tribute by Title", column: { xMin: 78, xMax: 560, yMin: 672, yMax: 734 }, label: 150, rows: 6, cells: { minimum: { x: 152, w: 142 }, average: { x: 295, w: 142 }, maximum: { x: 438, w: 122 } } }),
      senateSecrets: plainGrid({ page: 366, locate: "Secret", column: { xMin: 305, xMax: 600, yMin: 230, yMax: 324 }, label: 325, rows: 4, cells: { secret: { x: 330, w: 270 } }, wrap: { tol: 20 }, rolled: "rows" }),
    },
  },
  armyTables: {
    pages: "RR 427-429, 437, 442-444, 448-452, 455-457, 461",
    tables: {
      realmHiringCost: plainGrid({ page: 427, locate: "Availability of Mercenaries", column: { xMin: 73, xMax: 272, yMin: 651, yMax: 740 }, label: 208, rows: 8, cells: { cost: { x: 210, w: 62 } } }),
      realmMercenaries: plainGrid({ page: 428, locate: "Principality", column: { xMin: 46, xMax: 529, yMin: 110, yMax: 313 }, label: 164, rows: 18, cells: { continent: { x: 166, w: 47 }, empire: { x: 215, w: 48 }, kingdom: { x: 265, w: 49 }, principality: { x: 316, w: 47 }, duchy: { x: 365, w: 47 }, county: { x: 414, w: 44 }, viscounty: { x: 460, w: 45 }, barony: { x: 507, w: 22 } } }),
      realmSpecialists: plainGrid({ page: 428, locate: "Principality", column: { xMin: 46, xMax: 533, yMin: 500, yMax: 703 }, label: 203, rows: 18, cells: { continent: { x: 205, w: 44 }, empire: { x: 251, w: 42 }, kingdom: { x: 295, w: 46 }, principality: { x: 343, w: 41 }, duchy: { x: 386, w: 37 }, county: { x: 425, w: 41 }, viscounty: { x: 468, w: 41 }, barony: { x: 511, w: 22 } } }),
      mercenaryWages: plainGrid({ page: 429, locate: "Mercenary Gp Wage per Month", column: { xMin: 73, xMax: 560, yMin: 110, yMax: 302 }, label: 176, rows: 17, cells: { human: { x: 178, w: 37, pattern: "intDash" }, dwarf: { x: 217, w: 27, pattern: "intDash" }, elf: { x: 246, w: 32, pattern: "intDash" }, kobold: { x: 280, w: 36, pattern: "intDash" }, goblin: { x: 318, w: 32, pattern: "intDash" }, orc: { x: 352, w: 29, pattern: "intDash" }, hobgoblin: { x: 383, w: 29, pattern: "intDash" }, gnoll: { x: 414, w: 44, pattern: "intDash" }, lizardman: { x: 460, w: 46, pattern: "intDash" }, bugbear: { x: 508, w: 33, pattern: "intDash" }, ogre: { x: 543, w: 17, pattern: "intDash" } } }),
      mercenaryMorale: plainGrid({ page: 429, locate: "Mercenary Morale and Loyalty", column: { xMin: 73, xMax: 558, yMin: 549, yMax: 740 }, label: 177, rows: 17, cells: { human: { x: 179, w: 36, pattern: "intDash" }, dwarf: { x: 217, w: 28, pattern: "intDash" }, elf: { x: 247, w: 32, pattern: "intDash" }, kobold: { x: 281, w: 36, pattern: "intDash" }, goblin: { x: 319, w: 30, pattern: "intDash" }, orc: { x: 351, w: 29, pattern: "intDash" }, hobgoblin: { x: 382, w: 32, pattern: "intDash" }, gnoll: { x: 416, w: 41, pattern: "intDash" }, lizardman: { x: 459, w: 46, pattern: "intDash" }, bugbear: { x: 507, w: 36, pattern: "intDash" }, ogre: { x: 545, w: 13, pattern: "intDash" } } }),
      organization: plainGrid({ page: 437, locate: "Army Organization and Size", column: { xMin: 73, xMax: 555, yMin: 690, yMax: 733 }, label: 139, rows: 4, cells: { unitScale: { x: 141, w: 49 }, troopsPerUnit: { x: 192, w: 124 }, commander: { x: 318, w: 124 }, lieutenant: { x: 444, w: 111 } } }),
      demiHumanUnits: plainGrid({ page: 442, locate: "Demi-Human Units", column: { xMin: 46, xMax: 520, yMin: 308, yMax: 489 }, label: 171, rows: 16, cells: { dailyMove: { x: 173, w: 52, pattern: "intDash" }, weeklyMove: { x: 227, w: 50, pattern: "intDash" }, monthlyWage: { x: 279, w: 57, pattern: "intDash" }, supplyCost: { x: 338, w: 56, pattern: "intDash" }, specialistCost: { x: 396, w: 46, pattern: "intDash" }, costToField: { x: 444, w: 60, pattern: "intDash" }, battleRating: { x: 506, w: 14, pattern: "num" } } }),
      humanUnits: plainGrid({ page: 443, locate: "Human Units", column: { xMin: 73, xMax: 552, yMin: 123, yMax: 496 }, label: 229, rows: 33, cells: { dailyMove: { x: 231, w: 47, pattern: "intDash" }, weeklyMove: { x: 280, w: 42, pattern: "intDash" }, monthlyWage: { x: 324, w: 56 }, supplyCost: { x: 382, w: 51, pattern: "intDash" }, specialistCost: { x: 435, w: 44, pattern: "intDash" }, costToField: { x: 481, w: 51, pattern: "intDash" }, battleRating: { x: 534, w: 18, pattern: "num" } } }),
      beastmanUnits: plainGrid({ page: 444, locate: "Beastman Units", column: { xMin: 46, xMax: 522, yMin: 124, yMax: 538 }, label: 171, rows: 36, cells: { dailyMove: { x: 173, w: 52, pattern: "intDash" }, weeklyMove: { x: 227, w: 48, pattern: "intDash" }, monthlyWage: { x: 277, w: 59, pattern: "intDash" }, supplyCost: { x: 338, w: 56, pattern: "intDash" }, specialistCost: { x: 396, w: 46, pattern: "intDash" }, costToField: { x: 444, w: 58, pattern: "intDash" }, battleRating: { x: 504, w: 18, pattern: "num" } } }),
      dailyMovement: plainGrid({ page: 448, locate: "Weekly Expedition", column: { xMin: 69, xMax: 255, yMin: 445, yMax: 580 }, label: 139, rows: 12, cells: { daily: { x: 141, w: 80 }, weekly: { x: 223, w: 32 } } }),
      columnLength: plainGrid({ page: 448, locate: "Movement of Large Armies", column: { xMin: 309, xMax: 519, yMin: 410, yMax: 454 }, label: 402, rows: 4, cells: { columnLength: { x: 404, w: 92 }, speedMultiplier: { x: 498, w: 21 } } }),
      severeWeather: plainGrid({ page: 449, locate: "Effects of Severe Weather", column: { xMin: 85, xMax: 554, yMin: 549, yMax: 740 }, label: 147, rows: 11, cells: { effect: { x: 149, w: 405 } }, wrap: { tol: 12 } }),
      supplyCost: plainGrid({ page: 450, locate: "Supply Cost", column: { xMin: 61, xMax: 259, yMin: 238, yMax: 281 }, label: 146, rows: 4, cells: { infantry: { x: 148, w: 78 }, cavalry: { x: 228, w: 31 } } }),
      supplyLine: plainGrid({ page: 451, locate: "Each Hex of", column: { xMin: 91, xMax: 244, yMin: 237, yMax: 303 }, label: 206, rows: 6, cells: { countsAs: { x: 208, w: 36 } } }),
      marketClass: plainGrid({ page: 452, locate: "AVAILABILITY", column: { xMin: 302, xMax: 494, yMin: 226, yMax: 281 }, label: 481, rows: 5, cells: { marketClass: { x: 483, w: 11 } } }),
      reconRange: plainGrid({ page: 452, locate: "Reconnaissance Range", column: { xMin: 302, xMax: 505, yMin: 551, yMax: 593 }, label: 430, rows: 4, cells: { within: { x: 432, w: 73 } } }),
      prisonerKnowledge: plainGrid({ page: 456, locate: "Very Valuable Prisoner", column: { xMin: 52, xMax: 531, yMin: 466, yMax: 736 }, label: 71, rows: 8, cells: { common: { x: 73, w: 115 }, valuable: { x: 190, w: 151 }, veryValuable: { x: 343, w: 188 } }, wrap: { tol: 12 }, raised: 5, rolled: "columns" }),
      interrogation: plainGrid({ page: 457, locate: "Results of Interrogation", column: { xMin: 73, xMax: 225, yMin: 120, yMax: 175 }, label: 129, rows: 5, cells: { result: { x: 131, w: 94 } }, rolled: "rows", dice: true }),
      reconResults: plainGrid({ page: 455, locate: "Reconnaissance Rolls", column: { xMin: 70, xMax: 585, yMin: 470, yMax: 704 }, label: 165, rows: 4, cells: { marginalSuccess: { x: 168, w: 130 }, success: { x: 301, w: 130 }, majorSuccess: { x: 434, w: 150 } }, wrap: { tol: 60, centered: true } }),
      mutualAwareness: plainGrid({ page: 461, locate: "Mutual Awareness", column: { xMin: 74, xMax: 540, yMin: 495, yMax: 523 }, label: 198, rows: 3, cells: { offensive: { x: 199, w: 122 }, defensive: { x: 322, w: 123 }, evasive: { x: 446, w: 94 } } }),
      mutualUnawareness: plainGrid({ page: 461, locate: "Mutual Unawareness", column: { xMin: 74, xMax: 540, yMin: 585, yMax: 614 }, label: 198, rows: 3, cells: { offensive: { x: 199, w: 122 }, defensive: { x: 322, w: 123 }, evasive: { x: 446, w: 94 } } }),
      unilateralAwareness: plainGrid({ page: 461, locate: "Unilateral Awareness", column: { xMin: 74, xMax: 540, yMin: 675, yMax: 703 }, label: 198, rows: 3, cells: { offensive: { x: 199, w: 122 }, defensive: { x: 322, w: 123 }, evasive: { x: 446, w: 94 } } }),
    },
  },
  referenceTables: {
    pages: "RR 8, 11, 14, 17, 180, 266, 308, 377, 490, 494",
    tables: {
      dice: plainGrid({ page: 8, locate: "Notation", column: { xMin: 303, xMax: 600, yMin: 546, yMax: 699 }, label: 345, rows: 9, cells: { meaning: { x: 351, w: 249 } }, wrap: { tol: 60, centered: true } }),
      attributeAbbreviations: plainGrid({ page: 11, locate: "Abbreviation", column: { xMin: 74, xMax: 236, yMin: 197, yMax: 260 }, label: 138, rows: 6, cells: { meaning: { x: 139, w: 97 } } }),
      abbreviations: plainGrid({ page: 11, locate: "Abbreviation", column: { xMin: 74, xMax: 236, yMin: 277, yMax: 419 }, label: 138, rows: 13, cells: { meaning: { x: 139, w: 97 } } }),
      attributeModifiers: plainGrid({ page: 14, locate: "Attribute Modifiers", column: { xMin: 155, xMax: 290, yMin: 278, yMax: 352 }, label: 210, rows: 7, cells: { modifier: { x: 212, w: 78 } } }),
      movementSpeeds: plainGrid({ page: 17, locate: "Movement Speeds", column: { xMin: 95, xMax: 596, yMin: 722, yMax: 739 }, label: 205, rows: 2, cells: { combat: { x: 210, w: 129 }, running: { x: 340, w: 119 }, expedition: { x: 460, w: 136 } } }),
      casterTypes: plainGrid({ page: 180, locate: "Divine", column: { xMin: 50, xMax: 596, yMin: 676, yMax: 738 }, label: 100, rows: 2, cells: { arcane: { x: 104, w: 211 }, divine: { x: 316, w: 280 } }, wrap: { tol: 16 } }),
      searchAndListen: plainGrid({ page: 266, locate: "Searching", column: { xMin: 48, xMax: 596, yMin: 198, yMax: 272 }, label: 169, rows: 7, cells: { hastySearch: { x: 170, w: 133 }, methodicalSearch: { x: 304, w: 131 }, listen: { x: 436, w: 160 } } }),
      mountedAttacks: plainGrid({ page: 308, locate: "Mounted Attack", column: { xMin: 56, xMax: 596, yMin: 105, yMax: 151 }, label: 99, rows: 3, cells: { mountMoved: { x: 101, w: 146 }, mountStationary: { x: 248, w: 146 }, mountCharged: { x: 395, w: 201 } }, wrap: { tol: 7 } }),
      cargoHandling: plainGrid({ page: 377, locate: "Cargo Handling", column: { xMin: 100, xMax: 596, yMin: 112, yMax: 254 }, label: 232, rows: 13, cells: { crew: { x: 235, w: 85 }, workRate: { x: 321, w: 83 }, totalTime: { x: 405, w: 94 }, totalCost: { x: 500, w: 96 } } }),
      timeline: plainGrid({ page: 490, locate: "TIMELINE", column: { xMin: 58, xMax: 596, yMin: 126, yMax: 511 }, label: 131, rows: 18, cells: { events: { x: 132, w: 464 } }, wrap: { tol: 16 } }),
      deities: plainGrid({ page: 494, locate: "Holy Symbols", column: { xMin: 48, xMax: 596, yMin: 113, yMax: 436 }, label: 93, rows: 18, cells: { titles: { x: 94, w: 148 }, spheres: { x: 243, w: 102 }, holySymbols: { x: 346, w: 106 }, sacredAnimals: { x: 453, w: 143 } }, wrap: { tol: 11 } }),
    },
  },
};
