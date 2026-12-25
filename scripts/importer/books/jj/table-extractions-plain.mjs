// @ts-check
/**
 * The Judges Journal's tables no engine reads yet, one finished table each.
 * Geometry and headings only: every row and figure is read from the Judge's own
 * copy at import, and each table is stored as it is printed (`plain-grids.mjs`).
 */
import { plainGrid } from "../../plain-grids.mjs";

/** The Judges Journal's contribution, `{docId: {pages, tables}}`. */
export const plainExtractions = {
  climateTables: {
    pages: "JJ 40",
    tables: {
      climateByTerrain: plainGrid({ page: 40, locate: "Climate by Terrain", column: { xMin: 52, xMax: 539, yMin: 120, yMax: 458 }, label: 84, rows: 30, cells: { name: { x: 86, w: 211 }, biome: { x: 299, w: 76 }, terrain: { x: 377, w: 162 } } }),
    },
  },
  seaEncounters: {
    pages: "JJ 71-78",
    tables: {
      throwFrequency: plainGrid({ page: 71, locate: "Sea Encounter Throw Frequency", column: { xMin: 72, xMax: 551, yMin: 300, yMax: 366 }, label: 181, rows: 6, cells: { civilized: { x: 183, w: 94 }, borderlands: { x: 279, w: 95 }, outlands: { x: 376, w: 94 }, unsettled: { x: 472, w: 79 } } }),
      territory: plainGrid({ page: 72, locate: "Sea Encounter by Territory Classification", column: { xMin: 46, xMax: 522, yMin: 123, yMax: 178 }, label: 170, rows: 5, cells: { civilizedRoute: { x: 172, w: 79 }, settledRoute: { x: 253, w: 81 }, wildRoute: { x: 336, w: 80 }, unsettledRoute: { x: 418, w: 73 }, unsettled: { x: 493, w: 29 } } }),
      rarity: plainGrid({ page: 72, locate: "Monster Rarity by Territory Classification", column: { xMin: 46, xMax: 512, yMin: 697, yMax: 740 }, label: 200, rows: 4, cells: { civilized: { x: 202, w: 96 }, borderlands: { x: 300, w: 97 }, outlands: { x: 399, w: 88 }, unsettled: { x: 489, w: 23 } } }),
      civilized: plainGrid({ page: 73, locate: "Borderlands", column: { xMin: 79, xMax: 550, yMin: 113, yMax: 338 }, label: 117, rows: 20, cells: { civilized: { x: 119, w: 111 }, borderlands: { x: 232, w: 110 }, outlands: { x: 344, w: 111 }, unsettled: { x: 457, w: 93 } }, rolled: "columns" }),
      monsters: plainGrid({ page: 73, locate: "Sea Monster Encounters by Rarity", column: { xMin: 79, xMax: 558, yMin: 507, yMax: 732 }, label: 117, rows: 20, cells: { common: { x: 119, w: 97 }, uncommon: { x: 218, w: 140 }, rare: { x: 360, w: 100 }, veryRare: { x: 462, w: 96 } }, rolled: "columns" }),
      encounterType: plainGrid({ page: 74, locate: "Type of Encounter", column: { xMin: 52, xMax: 202, yMin: 219, yMax: 250 }, label: 86, rows: 3, cells: { nauticalEncounterType: { x: 88, w: 114 } }, rolled: "rows" }),
      depth: plainGrid({ page: 74, locate: "Territory", column: { xMin: 54, xMax: 282, yMin: 398, yMax: 407 }, label: 93, rows: 1, cells: { near: { x: 95, w: 44 }, coastal: { x: 141, w: 45 }, distant: { x: 188, w: 47 }, far: { x: 237, w: 45 } } }),
      vessels: plainGrid({ page: 74, locate: "Vessels", column: { xMin: 55, xMax: 149, yMin: 498, yMax: 722 }, label: 82, rows: 20, cells: { vessel: { x: 84, w: 65 } }, rolled: "rows" }),
      treasureByTerritory: plainGrid({ page: 74, locate: "Treasure Types", column: { xMin: 375, xMax: 443, yMin: 138, yMax: 181 }, label: 424, rows: 4, cells: { treasureType: { x: 426, w: 17 } } }),
      beneficial: plainGrid({ page: 74, locate: "Beneficial Nautical Encounters", column: { xMin: 314, xMax: 410, yMin: 219, yMax: 354 }, label: 342, rows: 12, cells: { beneficialEncounter: { x: 344, w: 66 } }, rolled: "rows" }),
      detrimental: plainGrid({ page: 75, locate: "Detrimental Nautical Encounters", column: { xMin: 341, xMax: 457, yMin: 331, yMax: 464 }, label: 369, rows: 12, cells: { detrimentalEncounter: { x: 371, w: 86 } }, rolled: "rows" }),
      challenge: plainGrid({ page: 76, locate: "Challenge Type", column: { xMin: 61, xMax: 494, yMin: 110, yMax: 199 }, label: 90, rows: 8, cells: { challenge: { x: 92, w: 114 }, exampleObstacle: { x: 208, w: 286 } }, rolled: "rows" }),
      hazard: plainGrid({ page: 76, locate: "Challenge Type", column: { xMin: 46, xMax: 275, yMin: 452, yMax: 561 }, label: 120, rows: 9, cells: { near: { x: 122, w: 49 }, offshore: { x: 173, w: 60 }, far: { x: 235, w: 40 } }, wrap: { tol: 12 } }),
      windChallenge: plainGrid({ page: 77, locate: "Save Fails", column: { xMin: 73, xMax: 302, yMin: 102, yMax: 157 }, label: 152, rows: 5, cells: { seafaringThrow: { x: 154, w: 44, pattern: "intDash" }, saveFails: { x: 200, w: 60 }, saveSucceeds: { x: 262, w: 40 } } }),
      unique: plainGrid({ page: 77, locate: "Unique Nautical Encounters", column: { xMin: 84, xMax: 192, yMin: 441, yMax: 574 }, label: 113, rows: 12, cells: { uniqueEncounter: { x: 115, w: 77 } }, rolled: "rows" }),
      treasureValue: plainGrid({ page: 78, locate: "Treasure", column: { xMin: 59, xMax: 238, yMin: 428, yMax: 493 }, label: 108, rows: 6, cells: { treasureType: { x: 110, w: 43 }, averageValue: { x: 155, w: 83 } }, rolled: "rows" }),
      placeOfPower: plainGrid({ page: 78, locate: "Major Power", column: { xMin: 54, xMax: 180, yMin: 598, yMax: 662 }, label: 86, rows: 6, cells: { type: { x: 88, w: 92 } }, rolled: "rows" }),
      power: plainGrid({ page: 78, locate: "Major Power", column: { xMin: 54, xMax: 216, yMin: 693, yMax: 714 }, label: 86, rows: 2, cells: { power: { x: 88, w: 128 } }, rolled: "rows" }),
      majorPower: plainGrid({ page: 78, locate: "Major Power", column: { xMin: 310, xMax: 379, yMin: 92, yMax: 112 }, label: 342, rows: 2, cells: { majorPower: { x: 344, w: 35 } }, rolled: "rows" }),
    },
  },
  sacredPlaces: {
    pages: "JJ 88, 92",
    tables: {
      bySource: plainGrid({ page: 88, locate: "Places of Power", column: { xMin: 90, xMax: 511, yMin: 103, yMax: 169 }, label: 146, rows: 6, cells: { minor: { x: 148, w: 100 }, major: { x: 250, w: 91 }, supreme: { x: 343, w: 73 }, name: { x: 418, w: 93 } } }),
      leyLines: plainGrid({ page: 92, locate: "Ley Lines", column: { xMin: 137, xMax: 535, yMin: 103, yMax: 134 }, label: 168, rows: 3, cells: { typicalWidth: { x: 170, w: 68 }, typicalLength: { x: 240, w: 100 }, effect: { x: 342, w: 193 } } }),
      leyLineMeeting: plainGrid({ page: 92, locate: "Monster Venoms", column: { xMin: 232, xMax: 533, yMin: 180, yMax: 211 }, label: 269, rows: 3, cells: { trivial: { x: 271, w: 49 }, minor: { x: 322, w: 108 }, major: { x: 432, w: 101 } } }),
    },
  },
  judgeTables: {
    pages: "JJ 94, 116, 191, 210, 217, 222, 225-226, 235, 245, 258",
    tables: {
      throwTargets: plainGrid({ page: 94, locate: "Proficiency Throw Attribute Modifiers", column: { xMin: 46, xMax: 510, yMin: 103, yMax: 179 }, label: 203, rows: 7, cells: { targetValue: { x: 205, w: 81 }, attributeModifier: { x: 288, w: 107 }, otherRules: { x: 397, w: 113 } } }),
      vagariesOfBattle: plainGrid({ page: 116, locate: "Vagaries of Battle", column: { xMin: 52, xMax: 454, yMin: 500, yMax: 736 }, label: 89, rows: 21, cells: { vagaryOfBattle: { x: 91, w: 363 } }, rolled: "rows" }),
      dungeonType: plainGrid({ page: 235, locate: "DUNGEON TYPE", column: { xMin: 462, xMax: 562, yMin: 191, yMax: 415 }, label: 490, rows: 20, cells: { dungeonType: { x: 492, w: 70 } }, rolled: "rows" }),
      humanRealms: plainGrid({ page: 245, locate: "Demographics of Leveled NPCs in", column: { xMin: 329, xMax: 557, yMin: 161, yMax: 317 }, label: 371, rows: 14, cells: { frequency: { x: 373, w: 56 }, possibleRealm: { x: 431, w: 126 } } }),
      demiHumanRealms: plainGrid({ page: 245, locate: "Demographics of Leveled NPCs in", column: { xMin: 329, xMax: 544, yMin: 371, yMax: 527 }, label: 371, rows: 14, cells: { frequency: { x: 373, w: 56 }, possibleRealm: { x: 431, w: 113 } } }),
      barbarianRealms: plainGrid({ page: 245, locate: "Demographics of Leveled NPCs in", column: { xMin: 329, xMax: 523, yMin: 581, yMax: 737 }, label: 381, rows: 14, cells: { frequency: { x: 383, w: 46 }, possibleRealm: { x: 431, w: 92 } } }),
      zeroLevelAges: plainGrid({ page: 258, locate: "Level NPC Starting Ages", column: { xMin: 302, xMax: 478, yMin: 477, yMax: 691 }, label: 442, rows: 19, cells: { startingAge: { x: 444, w: 34 } } }),
      hiringInTown: plainGrid({ page: 222, locate: "Mages and Specialists for Hire", column: { xMin: 78, xMax: 523, yMin: 103, yMax: 194 }, label: 190, rows: 8, cells: { classOne: { x: 192, w: 45 }, classTwo: { x: 239, w: 46 }, classThree: { x: 287, w: 46 }, classFour: { x: 335, w: 45 }, classFive: { x: 382, w: 46 }, classSix: { x: 430, w: 38 }, wage: { x: 470, w: 53 } }, wrap: { tol: 12 } }),
      cantinaMenu: plainGrid({ page: 225, locate: "Typical Cantina Menu", column: { xMin: 329, xMax: 560, yMin: 141, yMax: 387 }, label: 541, rows: 22, cells: { cost: { x: 543, w: 17 } } }),
      tavernMenu: plainGrid({ page: 226, locate: "Typical Tavern Menu", column: { xMin: 46, xMax: 533, yMin: 103, yMax: 214 }, label: 243, rows: 10, cells: { cost: { x: 245, w: 25 }, drink: { x: 272, w: 242 }, drinkCost: { x: 516, w: 17 } } }),
      campaignDungeons: plainGrid({ page: 191, locate: "High-Level", column: { xMin: 80, xMax: 590, yMin: 392, yMax: 704 }, label: 105, rows: 28, cells: { name: { x: 107, w: 129 }, dungeonSize: { x: 237, w: 78 }, challenge: { x: 316, w: 48 }, lowLevel: { x: 365, w: 54, pattern: "intDash" }, midLevel: { x: 420, w: 49, pattern: "intDash" }, highLevel: { x: 470, w: 59, pattern: "intDash" }, total: { x: 530, w: 60, pattern: "intDash" } } }),
      campaignSessions: plainGrid({ page: 191, locate: "High-Level", column: { xMin: 290, xMax: 590, yMin: 710, yMax: 738 }, label: 380, rows: 3, cells: { lowLevel: { x: 382, w: 47 }, midLevel: { x: 430, w: 54 }, highLevel: { x: 485, w: 49 }, total: { x: 535, w: 55 } } }),
      realmGarrisons: plainGrid({ page: 210, locate: "TROOPS GARRI", column: { xMin: 48, xMax: 590, yMin: 599, yMax: 716 }, label: 122, rows: 6, cells: { garrison: { x: 123, w: 49 }, eliteCataphracts: { x: 173, w: 52 }, cataphracts: { x: 226, w: 52 }, horseArchers: { x: 279, w: 50 }, compositeBowmen: { x: 330, w: 53 }, veteranHeavyInfantry: { x: 384, w: 52 }, heavyInfantry: { x: 437, w: 51 }, actualExpense: { x: 489, w: 101 } }, wrap: { tol: 7 } }),
      amphitheaterSize: plainGrid({ page: 217, locate: "Settlement Population", column: { xMin: 224, xMax: 596, yMin: 672, yMax: 734 }, label: 318, rows: 6, cells: { marketClass: { x: 330, w: 60 }, size: { x: 391, w: 205 } } }),
      amphitheaterFigures: plainGrid({ page: 217, locate: "Amphitheater Characteristics", column: { xMin: 293, xMax: 596, yMin: 502, yMax: 632 }, label: 372, rows: 12, cells: { formula: { x: 374, w: 222 } } }),
    },
  },
  itemTables: {
    pages: "JJ 155, 159",
    tables: {
      chariots: plainGrid({ page: 155, locate: "Combat Speed", column: { xMin: 134, xMax: 525, yMin: 709, yMax: 740 }, label: 211, rows: 3, cells: { size: { x: 213, w: 97 }, combatSpeed: { x: 312, w: 79 }, travelSpeed: { x: 393, w: 117 }, structuralHitPoints: { x: 512, w: 13, pattern: "intDash" } } }),
      animalForms: plainGrid({ page: 155, locate: "Animal Characteristics", column: { xMin: 338, xMax: 566, yMin: 522, yMax: 661 }, label: 366, rows: 6, cells: { animal: { x: 368, w: 31 }, characteristics: { x: 401, w: 165 } }, wrap: { tol: 12 }, rolled: "rows" }),
      zodiacPowers: plainGrid({ page: 159, locate: "Zodiac", column: { xMin: 329, xMax: 565, yMin: 422, yMax: 597 }, label: 404, rows: 12, cells: { powers: { x: 406, w: 159 } }, wrap: { tol: 12 } }),
    },
  },
  itemTraits: {
    pages: "JJ 172-176",
    tables: {
      general: plainGrid({ page: 172, locate: "Magic Item Traits - General", column: { xMin: 48, xMax: 455, yMin: 211, yMax: 424 }, label: 78, rows: 19, cells: { trait: { x: 80, w: 375 } }, rolled: "rows" }),
      air: plainGrid({ page: 172, locate: "Magic Item Traits - Air", column: { xMin: 48, xMax: 413, yMin: 462, yMax: 675 }, label: 78, rows: 19, cells: { trait: { x: 80, w: 333 } }, rolled: "rows" }),
      alien: plainGrid({ page: 173, locate: "Magic Item Traits", column: { xMin: 75, xMax: 483, yMin: 111, yMax: 324 }, label: 105, rows: 19, cells: { trait: { x: 107, w: 376 } }, rolled: "rows" }),
      earth: plainGrid({ page: 173, locate: "Magic Item Traits - Earth", column: { xMin: 75, xMax: 510, yMin: 361, yMax: 574 }, label: 105, rows: 19, cells: { trait: { x: 107, w: 403 } }, rolled: "rows" }),
      fire: plainGrid({ page: 174, locate: "Magic Item Traits - Fire", column: { xMin: 48, xMax: 418, yMin: 111, yMax: 324 }, label: 78, rows: 19, cells: { trait: { x: 80, w: 338 } }, rolled: "rows" }),
      holy: plainGrid({ page: 174, locate: "Magic Item Traits - Holy", column: { xMin: 48, xMax: 484, yMin: 361, yMax: 574 }, label: 78, rows: 19, cells: { trait: { x: 80, w: 404 } }, rolled: "rows" }),
      sylvan: plainGrid({ page: 175, locate: "Magic Item Traits - Sylvan", column: { xMin: 75, xMax: 445, yMin: 271, yMax: 484 }, label: 105, rows: 19, cells: { trait: { x: 107, w: 338 } }, rolled: "rows" }),
      unholy: plainGrid({ page: 175, locate: "Magic Item Traits - Unholy", column: { xMin: 75, xMax: 483, yMin: 521, yMax: 734 }, label: 105, rows: 19, cells: { trait: { x: 107, w: 376 } }, rolled: "rows" }),
      water: plainGrid({ page: 176, locate: "Magic Item Traits - Water", column: { xMin: 48, xMax: 462, yMin: 111, yMax: 324 }, label: 78, rows: 19, cells: { trait: { x: 80, w: 382 } }, rolled: "rows" }),
    },
  },
  npcLooks: {
    pages: "JJ 261-262, 266-267",
    tables: {
      dwarfBuild: plainGrid({ page: 261, locate: "Dwarf Build", column: { xMin: 107, xMax: 311, yMin: 355, yMax: 421 }, label: 162, rows: 6, cells: { build: { x: 164, w: 42 }, modifiers: { x: 208, w: 103 } }, rolled: "rows", dice: true }),
      elfBuild: plainGrid({ page: 261, locate: "Modifiers", column: { xMin: 107, xMax: 281, yMin: 453, yMax: 497 }, label: 164, rows: 4, cells: { build: { x: 166, w: 42 }, modifiers: { x: 210, w: 71 } }, rolled: "rows", dice: true }),
      gnomeBuild: plainGrid({ page: 261, locate: "Gnome Build", column: { xMin: 117, xMax: 281, yMin: 531, yMax: 584 }, label: 164, rows: 5, cells: { build: { x: 166, w: 42 }, modifiers: { x: 210, w: 71 } }, rolled: "rows", dice: true }),
      halflingBuild: plainGrid({ page: 261, locate: "Halfling Build", column: { xMin: 117, xMax: 281, yMin: 617, yMax: 672 }, label: 164, rows: 5, cells: { build: { x: 166, w: 42 }, modifiers: { x: 210, w: 71 } }, rolled: "rows", dice: true }),
      humanBuild: plainGrid({ page: 261, locate: "Modifiers", column: { xMin: 363, xMax: 568, yMin: 103, yMax: 170 }, label: 418, rows: 6, cells: { build: { x: 420, w: 43 }, modifiers: { x: 465, w: 103 } }, rolled: "rows", dice: true }),
      dwarfEyes: plainGrid({ page: 262, locate: "Dwarf Eye Color", column: { xMin: 56, xMax: 152, yMin: 200, yMax: 300 }, label: 83, rows: 9, cells: { eyeColor: { x: 85, w: 67 } }, rolled: "rows" }),
      elfEyes: plainGrid({ page: 262, locate: "Elf Eye Color", column: { xMin: 312, xMax: 390, yMin: 120, yMax: 232 }, label: 340, rows: 10, cells: { eyeColor: { x: 342, w: 48 } }, rolled: "rows" }),
      skinColor: plainGrid({ page: 266, locate: "Skin Color", column: { xMin: 56, xMax: 145, yMin: 103, yMax: 169 }, label: 83, rows: 6, cells: { skinColor: { x: 85, w: 60 } }, rolled: "rows" }),
      negativeFeatures: plainGrid({ page: 266, locate: "Physical Features", column: { xMin: 306, xMax: 461, yMin: 103, yMax: 668 }, label: 340, rows: 50, cells: { description: { x: 342, w: 119 } }, rolled: "rows" }),
      averageFeatures: plainGrid({ page: 267, locate: "Physical Features", column: { xMin: 78, xMax: 300, yMin: 103, yMax: 668 }, label: 110, rows: 50, cells: { description: { x: 112, w: 188 } }, rolled: "rows" }),
      positiveFeatures: plainGrid({ page: 267, locate: "Physical Features", column: { xMin: 334, xMax: 492, yMin: 103, yMax: 486 }, label: 367, rows: 34, cells: { description: { x: 369, w: 123 } }, rolled: "rows" }),
    },
  },
  pockets: {
    pages: "JJ 269-271",
    tables: {
      coinage: plainGrid({ page: 269, locate: "Coinage", column: { xMin: 98, xMax: 378, yMin: 380, yMax: 479 }, label: 164, rows: 9, cells: { looseChange: { x: 166, w: 212 } } }),
      entertainments: plainGrid({ page: 269, locate: "Entertainments", column: { xMin: 90, xMax: 395, yMin: 530, yMax: 596 }, label: 103, rows: 6, cells: { low: { x: 105, w: 89 }, middle: { x: 196, w: 131 }, high: { x: 329, w: 66 } }, rolled: "columns" }),
      randomItems: plainGrid({ page: 269, locate: "Random Items", column: { xMin: 433, xMax: 520, yMin: 380, yMax: 468 }, label: 460, rows: 8, cells: { itemType: { x: 462, w: 58 } }, rolled: "rows" }),
      foodstuffs: plainGrid({ page: 270, locate: "Foodstuffs", column: { xMin: 59, xMax: 529, yMin: 110, yMax: 335 }, label: 76, rows: 20, cells: { low: { x: 78, w: 170 }, middle: { x: 250, w: 136 }, high: { x: 388, w: 141 } }, rolled: "columns" }),
      oddments: plainGrid({ page: 270, locate: "Oddments", column: { xMin: 59, xMax: 176, yMin: 380, yMax: 605 }, label: 76, rows: 20, cells: { item: { x: 78, w: 98 } }, rolled: "rows" }),
      texts: plainGrid({ page: 270, locate: "Texts", column: { xMin: 316, xMax: 491, yMin: 380, yMax: 514 }, label: 332, rows: 12, cells: { item: { x: 334, w: 157 } }, rolled: "rows" }),
      religiousItems: plainGrid({ page: 270, locate: "Religious Items", column: { xMin: 316, xMax: 424, yMin: 628, yMax: 739 }, label: 332, rows: 10, cells: { item: { x: 334, w: 90 } }, rolled: "rows" }),
      tools: plainGrid({ page: 271, locate: "Tools", column: { xMin: 90, xMax: 543, yMin: 111, yMax: 177 }, label: 103, rows: 6, cells: { one: { x: 105, w: 75 }, two: { x: 182, w: 76 }, three: { x: 260, w: 75 }, four: { x: 337, w: 76 }, five: { x: 415, w: 75 }, six: { x: 492, w: 51 } }, rolled: "columns" }),
    },
  },
  optionalRules: {
    pages: "JJ 388-389, 391-392, 398-402, 412, 431",
    tables: {
      tradingAttributes: plainGrid({ page: 388, locate: "Attribute Generation", column: { xMin: 108, xMax: 524, yMin: 111, yMax: 154 }, label: 152, rows: 4, cells: { one: { x: 154, w: 75 }, two: { x: 231, w: 76 }, three: { x: 309, w: 76 }, four: { x: 387, w: 76 }, five: { x: 465, w: 59 } } }),
      startingItems: plainGrid({ page: 389, locate: "Magic Items for Advanced Characters", column: { xMin: 90, xMax: 532, yMin: 121, yMax: 153 }, label: 189, rows: 3, cells: { common: { x: 191, w: 82, pattern: "intDash" }, uncommon: { x: 275, w: 82, pattern: "intDash" }, rare: { x: 359, w: 75, pattern: "intDash" }, veryRare: { x: 436, w: 85 }, legendary: { x: 523, w: 9, pattern: "intDash" } } }),
      largeAttackers: plainGrid({ page: 391, locate: "Penetration Modifiers", column: { xMin: 73, xMax: 285, yMin: 380, yMax: 457 }, label: 203, rows: 7, cells: { attackThrowPenalty: { x: 205, w: 65, pattern: "intDash" }, armorPenetration: { x: 272, w: 13, pattern: "intDash" } } }),
      criticalHits: plainGrid({ page: 392, locate: "character", column: { xMin: 59, xMax: 253, yMin: 287, yMax: 398 }, label: 90, rows: 10, cells: { character: { x: 92, w: 95 }, monster: { x: 189, w: 64 } }, rolled: "columns" }),
      overcasting: plainGrid({ page: 399, locate: "Overcasting Success", column: { xMin: 369, xMax: 526, yMin: 537, yMax: 580 }, label: 437, rows: 4, cells: { throw: { x: 439, w: 67 }, doubleTime: { x: 508, w: 18 } } }),
      arcaneCalamity: plainGrid({ page: 400, locate: "Arcane Calamity", column: { xMin: 55, xMax: 528, yMin: 220, yMax: 453 }, label: 92, rows: 17, cells: { arcaneCalamity: { x: 94, w: 434 } }, wrap: { tol: 12 }, rolled: "rows" }),
      divineTransgression: plainGrid({ page: 400, locate: "Divine Transgression", column: { xMin: 55, xMax: 527, yMin: 491, yMax: 730 }, label: 92, rows: 16, cells: { divineTransgression: { x: 94, w: 433 } }, wrap: { tol: 12 }, rolled: "rows" }),
      baseHealingRate: plainGrid({ page: 401, locate: "Base Healing Rate", column: { xMin: 370, xMax: 556, yMin: 570, yMax: 741 }, label: 471, rows: 14, cells: { bhr: { x: 473, w: 83 } }, wrap: { tol: 12 } }),
      magicalHealing: plainGrid({ page: 402, locate: "Magical Healing", column: { xMin: 46, xMax: 506, yMin: 110, yMax: 210 }, label: 159, rows: 9, cells: { effect: { x: 161, w: 345 } } }),
      // The days of rest each spell of the table is worth, by the table's own row; the other rows count no fixed days.
      healingDays: {
        shape: "proseValues",
        printedPage: 402,
        locate: "Magical Healing",
        values: Array.from({ length: 6 }, (_, i) => ({ key: `row${i + 2}`, find: "healed as if he had rested for", occurrence: i + 1, take: "wordInt", span: 12 })),
      },
      terrainTransformation: plainGrid({ page: 412, locate: "Terrain Transformation", column: { xMin: 48, xMax: 537, yMin: 560, yMax: 744 }, label: 144, rows: 17, cells: { wild: { x: 146, w: 91 }, settled: { x: 239, w: 82 }, populous: { x: 323, w: 83 }, justification: { x: 408, w: 129 } } }),
      spellPowerCost: plainGrid({ page: 431, locate: "The Cost of Spells", column: { xMin: 122, xMax: 268, yMin: 156, yMax: 222 }, label: 234, rows: 6, cells: { divinePowerCost: { x: 236, w: 32 } } }),
      itemLossOrder: plainGrid({ page: 398, locate: "Item Loss from", column: { xMin: 48, xMax: 560, yMin: 113, yMax: 198 }, label: 292, rows: 8, cells: { flankOrRear: { x: 294, w: 266 } } }),
    },
  },
  empireTables: {
    pages: "JJ 246-247, 440",
    tables: {
      levelledPeople: plainGrid({ page: 246, locate: "Leveled NPCs", column: { xMin: 60, xMax: 560, yMin: 182, yMax: 335 }, label: 115, rows: 14, cells: { share: { x: 118, w: 63 }, characters: { x: 182, w: 63, pattern: "intDash" }, fighters: { x: 246, w: 61, pattern: "intDash" }, crusaders: { x: 308, w: 61, pattern: "intDash" }, thieves: { x: 370, w: 61, pattern: "intDash" }, mages: { x: 432, w: 60, pattern: "intDash" }, venturers: { x: 493, w: 67, pattern: "intDash" } } }),
      rulers: plainGrid({ page: 246, locate: "NPC Rulers", column: { xMin: 60, xMax: 560, yMin: 462, yMax: 536 }, label: 125, rows: 7, cells: { number: { x: 130, w: 78, pattern: "intDash" }, averageFamilies: { x: 209, w: 67, pattern: "intDash" }, averageIncome: { x: 277, w: 70, pattern: "intDash" }, averageTithe: { x: 348, w: 69, pattern: "intDash" }, averageGarrison: { x: 418, w: 65, pattern: "intDash" }, totalGarrison: { x: 484, w: 76, pattern: "intDash" } } }),
      garrisonTotals: plainGrid({ page: 246, locate: "NPC Rulers", column: { xMin: 390, xMax: 560, yMin: 541, yMax: 558 }, label: 484, rows: 2, cells: { value: { x: 485, w: 75, pattern: "intDash" } } }),
      rulerLevels: plainGrid({ page: 246, locate: "Number of Rulers", column: { xMin: 60, xMax: 560, yMin: 672, yMax: 746 }, label: 125, rows: 7, cells: { level14: { x: 130, w: 34, pattern: "intDash" }, level13: { x: 165, w: 34, pattern: "intDash" }, level12: { x: 200, w: 33, pattern: "intDash" }, level11: { x: 234, w: 32, pattern: "intDash" }, level10: { x: 267, w: 36, pattern: "intDash" }, level9: { x: 304, w: 32, pattern: "intDash" }, level8: { x: 337, w: 34, pattern: "intDash" }, level7: { x: 372, w: 32, pattern: "intDash" }, level6: { x: 405, w: 34, pattern: "intDash" }, level5: { x: 440, w: 32, pattern: "intDash" }, level4: { x: 473, w: 37, pattern: "intDash" }, level3: { x: 511, w: 49, pattern: "intDash" } } }),
      realmUnits: plainGrid({ page: 247, locate: "NPC Military", column: { xMin: 78, xMax: 596, yMin: 522, yMax: 573 }, label: 185, rows: 5, cells: { infantry: { x: 188, w: 79, pattern: "intDash" }, cavalry: { x: 268, w: 81, pattern: "intDash" }, total: { x: 350, w: 81, pattern: "intDash" }, commanders: { x: 432, w: 77, pattern: "intDash" }, lieutenants: { x: 510, w: 86, pattern: "intDash" } } }),
      unitCommanders: plainGrid({ page: 247, locate: "Number of Le", column: { xMin: 80, xMax: 596, yMin: 633, yMax: 673 }, label: 130, rows: 4, cells: { infantry: { x: 134, w: 44, pattern: "intDash" }, cavalry: { x: 179, w: 37, pattern: "intDash" }, total: { x: 217, w: 40, pattern: "intDash" }, commanders: { x: 258, w: 47, pattern: "intDash" }, commanderLevel: { x: 306, w: 37, pattern: "intDash" }, eligibleCommanders: { x: 344, w: 38, pattern: "intDash" }, excessCommanders: { x: 383, w: 40, pattern: "intDash" }, lieutenants: { x: 424, w: 43, pattern: "intDash" }, lieutenantLevel: { x: 468, w: 30, pattern: "intDash" }, eligibleLieutenants: { x: 499, w: 40, pattern: "intDash" }, lieutenantShare: { x: 540, w: 56 } } }),
      population: plainGrid({ page: 440, locate: "Population D", column: { xMin: 70, xMax: 252, yMin: 401, yMax: 714 }, label: 185, rows: 28, cells: { number: { x: 190, w: 62 } } }),
      production: plainGrid({ page: 440, locate: "Production", column: { xMin: 258, xMax: 596, yMin: 411, yMax: 588 }, label: 336, rows: 16, cells: { annualProduction: { x: 337, w: 62 }, unitValue: { x: 400, w: 79 }, totalValue: { x: 480, w: 116 } } }),
      productionTotals: plainGrid({ page: 440, locate: "Production", column: { xMin: 360, xMax: 596, yMin: 593, yMax: 633 }, label: 480, rows: 4, cells: { value: { x: 481, w: 115 } } }),
    },
  },
};
