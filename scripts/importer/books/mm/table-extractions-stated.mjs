// @ts-check
/**
 * The Monstrous Manual's paragraphs that are read by position (`statedRows`,
 * `importer/prose-rows.mjs`): the beastman troops, equipment and tribal traits,
 * the loadouts the entries print in a sentence, the training roles, and the
 * figures of a beastman lair and its elite troops. A row holds where its
 * paragraph is printed and where in it each value stands, and no word or figure
 * of the page. `table-extractions.mjs` puts them in the `monsters` document.
 */

/** @typedef {import("../../prose-rows.mjs").StatedRow} StatedRow */

/**
 * The special troops (MM p. 55), in the order the page sets them.
 * @type {StatedRow[]}
 */
const TROOPS = [
  { boxes: [{ xMin: 60, xMax: 300, yMin: 282, yMax: 350 }], hash: "1l7c2rn", reads: { label: { as: "printed", at: 0, to: 9 }, attack: { as: "int", at: 146, to: 148 }, acReduction: { as: "int", at: 218, to: 219 }, armourBump: { as: "int", at: 281, to: 283 }, xpAbilities: { as: "count", at: 406, to: 409 }, carry: { pairs: [[{ as: "slug", at: 343, to: 357 }, { as: "int", at: 318, to: 320 }], [{ as: "slug", at: 365, to: 377 }, { as: "int", at: 318, to: 320 }]] } } },
  { boxes: [{ xMin: 60, xMax: 300, yMin: 362, yMax: 410 }], hash: "1cwded8", reads: { label: { as: "printed", at: 0, to: 6 }, vulnerableAttack: { as: "int", at: 140, to: 142 }, damageDiceTimes: { as: "times", at: 169, to: 175 }, opponentSurprise: { as: "int", at: 63, to: 65 }, targetCondition: { as: "word", at: 108, to: 118 }, targetBand: { as: "word", at: 242, to: 247 } } },
  { boxes: [{ xMin: 60, xMax: 300, yMin: 422, yMax: 450 }], hash: "28m33o", reads: { label: { as: "printed", at: 0, to: 6 }, carry: { pairs: [[{ as: "slug", at: 151, to: 169 }, { as: "int", at: 137, to: 139 }]] }, proficiency: { as: "word", at: 35, to: 52 } } },
  { boxes: [{ xMin: 60, xMax: 300, yMin: 462, yMax: 510 }], hash: "ri3f27", reads: { label: { as: "printed", at: 0, to: 5 }, waivesCharge: { as: "word", at: 238, to: 246 }, waivesRun: { as: "word", at: 250, to: 257 }, initiative: { as: "int", at: 22, to: 24 }, avoidSurprise: { as: "int", at: 49, to: 51 } } },
  { boxes: [{ xMin: 60, xMax: 300, yMin: 522, yMax: 580 }], hash: "s5vpr9", reads: { label: { as: "printed", at: 0, to: 12 }, armourBump: { as: "int", at: 306, to: 308 }, carry: { pairs: [[{ as: "slug", at: 327, to: 339 }, { as: "int", at: 314, to: 316 }]] }, overrunPenaltyCut: { as: "int", at: 129, to: 130 }, opponentSave: { as: "int", at: 180, to: 182 } } },
  { boxes: [{ xMin: 60, xMax: 300, yMin: 592, yMax: 620 }], hash: "3kugsn", reads: { label: { as: "printed", at: 0, to: 7 }, initiative: { as: "int", at: 26, to: 28 }, avoidSurprise: { as: "int", at: 53, to: 55 }, proficiency: { as: "word", at: 90, to: 95 } } },
  { boxes: [{ xMin: 60, xMax: 300, yMin: 192, yMax: 270 }], hash: "1hdhjrs", reads: { label: { as: "printed", at: 0, to: 11 }, mounts: { pairs: [[{ as: "slug", at: 281, to: 287 }, { as: "word", at: 294, to: 307 }], [{ as: "slug", at: 309, to: 315 }, { as: "word", at: 322, to: 333 }], [{ as: "slug", at: 335, to: 338 }, { as: "word", at: 345, to: 356 }], [{ as: "slug", at: 358, to: 367 }, { as: "word", at: 374, to: 390 }], [{ as: "slug", at: 396, to: 401 }, { as: "word", at: 408, to: 420 }]] }, alongside: { pairs: [[{ as: "slug", at: 422, to: 429 }, { as: "word", at: 501, to: 511 }]] } } },
];

/**
 * The optional equipment (MM pp. 55-57). A weapon whose figures the `hookedWeapon` table reads points there.
 * @type {StatedRow[]}
 */
const EQUIPMENT = [
  { boxes: [{ xMin: 300, xMax: 590, yMin: 242, yMax: 300 }], hash: "fhb5ua", reads: { label: { as: "printed", at: 0, to: 12 }, ranks: [{ as: "role", at: 54, to: 63 }, { as: "role", at: 65, to: 79 }, { as: "role", at: 84, to: 94 }], troops: [{ as: "slug", at: 14, to: 23 }, { as: "joined", at: 28, to: 41 }], carry: [{ pct: { as: "int", at: 103, to: 105 } }], riderDice: { as: "dice", at: 194, to: 197 }, wearerLevel: { as: "int", at: 347, to: 348 } } },
  { boxes: [{ xMin: 300, xMax: 590, yMin: 312, yMax: 530 }], hash: "19gkp9k", reads: { label: { as: "printed", at: 0, to: 18 }, troops: [{ as: "slug", at: 71, to: 77 }], carry: [{ pct: { as: "int", at: 166, to: 168 } }], sizes: { pairs: [[{ as: "slug", at: 20, to: 26 }, { as: "int", at: 112, to: 113 }], [{ as: "slug", at: 28, to: 34 }, { as: "int", at: 117, to: 118 }], [{ as: "slug", at: 36, to: 39 }, { as: "int", at: 122, to: 123 }], [{ as: "slug", at: 41, to: 50 }, { as: "int", at: 127, to: 128 }], [{ as: "slug", at: 52, to: 57 }, { as: "int", at: 132, to: 134 }], [{ as: "slug", at: 63, to: 70 }, { as: "int", at: 142, to: 144 }]] }, throw: { as: "int", at: 480, to: 481 }, fuseDice: { as: "dice", at: 579, to: 582 }, fumble: { as: "int", at: 701, to: 702 }, blast: [{ lb: { as: "int", at: 794, to: 795 }, dice: { as: "dice", at: 809, to: 812 }, types: { as: "types", at: 813, to: 814 }, radius: { as: "int", at: 839, to: 840 } }, { lb: { as: "int", at: 845, to: 846 }, dice: { as: "dice", at: 860, to: 863 }, types: { as: "types", at: 864, to: 865 }, radius: { as: "int", at: 897, to: 899 } }, { lb: { as: "int", at: 905, to: 907 }, dice: { as: "dice", at: 921, to: 924 }, types: { as: "types", at: 925, to: 926 }, radius: { as: "int", at: 958, to: 960 } }, { lb: { as: "int", at: 965, to: 967 }, dice: { as: "dice", at: 981, to: 984 }, types: { as: "types", at: 985, to: 986 }, radius: { as: "int", at: 1018, to: 1020 } }], proficiency: { as: "word", at: 441, to: 458 }, saveKind: { as: "word", at: 1053, to: 1058 }, saveFraction: { as: "share", at: 1096, to: 1100 } } },
  { boxes: [{ xMin: 300, xMax: 590, yMin: 542, yMax: 590 }], hash: "n6ye3z", reads: { label: { as: "printed", at: 0, to: 10 }, ranks: [{ as: "role", at: 12, to: 26 }, { as: "role", at: 28, to: 38 }, { as: "role", at: 40, to: 47 }, { as: "role", at: 52, to: 65 }], carry: [{ pct: { as: "int", at: 73, to: 74 }, perHitDie: { as: "flag", at: 83, to: 94 } }], radius: { as: "int", at: 225, to: 227 }, reachKind: { as: "word", at: 209, to: 217 }, damage: { as: "int", at: 255, to: 257 } } },
  { boxes: [{ xMin: 300, xMax: 590, yMin: 602, yMax: 730 }], hash: "1158piv", reads: { label: { as: "printed", at: 0, to: 12 }, ranks: [{ as: "role", at: 14, to: 28 }, { as: "role", at: 30, to: 40 }, { as: "role", at: 42, to: 49 }, { as: "role", at: 54, to: 68 }], carry: [{ pct: { as: "int", at: 721, to: 723 }, scope: { as: "word", at: 707, to: 714 } }], saveKind: { as: "word", at: 250, to: 259 }, radius: { as: "int", at: 209, to: 211 }, immunityTurns: { as: "int", at: 384, to: 385 }, condition: { as: "word", at: 432, to: 438 }, penalty: { as: "int", at: 507, to: 509 } } },
  { boxes: [{ page: 1, xMin: 40, xMax: 300, yMin: 632, yMax: 720 }], hash: "qdyboo", reads: { label: { as: "printed", at: 0, to: 13 }, ranks: [{ as: "role", at: 15, to: 29 }, { as: "role", at: 31, to: 41 }, { as: "role", at: 43, to: 50 }, { as: "role", at: 56, to: 69 }], carry: [{ pct: { as: "int", at: 77, to: 78 }, perHitDie: { as: "flag", at: 87, to: 98 } }], saveKind: { as: "word", at: 285, to: 290 }, condition: { as: "word", at: 336, to: 344 }, healDice: { as: "dice", at: 216, to: 219 }, successHealDice: { as: "dice", at: 424, to: 427 }, swigs: { as: "dice", at: 540, to: 543 } } },
  { boxes: [{ page: 1, xMin: 300, xMax: 590, yMin: 632, yMax: 670 }], hash: "19okb0o", reads: { label: { as: "printed", at: 0, to: 11 }, ranks: [{ as: "role", at: 13, to: 27 }, { as: "role", at: 29, to: 39 }, { as: "role", at: 41, to: 48 }, { as: "role", at: 54, to: 67 }], carry: [{ pct: { as: "int", at: 75, to: 76 }, perHitDie: { as: "flag", at: 85, to: 96 } }], ac: { as: "int", at: 164, to: 166 }, reductionPerDie: { as: "int", at: 214, to: 215 } } },
  { boxes: [{ page: 1, xMin: 300, xMax: 590, yMin: 682, yMax: 740 }], hash: "1lud3h2", reads: { label: { as: "printed", at: 0, to: 14 }, ranks: [{ as: "role", at: 37, to: 46 }, { as: "role", at: 48, to: 62 }, { as: "role", at: 67, to: 77 }], troops: [{ as: "slug", at: 16, to: 25 }], carry: [{ pct: { as: "int", at: 85, to: 87 } }] }, set: { figuresFrom: "hookedWeapon" } },
  { boxes: [{ page: 2, xMin: 40, xMax: 300, yMin: 232, yMax: 330 }], hash: "tv6mav", reads: { label: { as: "printed", at: 0, to: 15 }, kinds: [{ as: "word", at: 30, to: 36 }], carry: [{ pct: { as: "int", at: 215, to: 216 }, perHitDie: { as: "flag", at: 218, to: 229 }, scope: { as: "word", at: 181, to: 185 } }, { pct: { as: "int", at: 299, to: 300 }, perHitDie: { as: "flag", at: 309, to: 320 }, scope: { as: "word", at: 273, to: 280 } }], saveKind: { as: "word", at: 114, to: 119 }, saveMod: { as: "int", at: 136, to: 138 }, damage: { as: "dice", at: 149, to: 152 }, delayTurns: { as: "int", at: 168, to: 169 } } },
  { boxes: [{ page: 2, xMin: 40, xMax: 300, yMin: 342, yMax: 400 }], hash: "r51305", reads: { label: { as: "printed", at: 0, to: 9 }, ranks: [{ as: "role", at: 11, to: 25 }, { as: "role", at: 27, to: 37 }, { as: "role", at: 39, to: 46 }, { as: "role", at: 51, to: 64 }], carry: [{ pct: { as: "int", at: 361, to: 363 }, scope: { as: "word", at: 347, to: 354 } }], radius: { as: "int", at: 328, to: 330 }, reachKind: { as: "word", at: 140, to: 148 }, bonus: { as: "int", at: 156, to: 158 }, saveQualifier: { as: "word", at: 236, to: 243 }, saveCircumstance: { as: "word", at: 244, to: 248 } } },
];

/**
 * The tribal traits (MM p. 57).
 * @type {StatedRow[]}
 */
const TRAITS = [
  { boxes: [{ xMin: 40, xMax: 300, yMin: 482, yMax: 550 }], hash: "13kd0q2", reads: { label: { as: "printed", at: 0, to: 7 }, naturalDice: { pairs: [[{ as: "slug", at: 211, to: 217 }, [{ as: "dice", at: 236, to: 241 }, { as: "dice", at: 245, to: 250 }, { as: "dice", at: 254, to: 259 }]], [{ as: "slug", at: 223, to: 229 }, [{ as: "dice", at: 236, to: 241 }, { as: "dice", at: 245, to: 250 }, { as: "dice", at: 254, to: 259 }]], [{ as: "slug", at: 296, to: 299 }, [{ as: "dice", at: 306, to: 307 }, { as: "dice", at: 308, to: 309 }, { as: "dice", at: 310, to: 313 }]], [{ as: "slug", at: 331, to: 336 }, [{ as: "dice", at: 343, to: 346 }, { as: "dice", at: 350, to: 353 }, { as: "dice", at: 357, to: 360 }]], [{ as: "slug", at: 371, to: 378 }, [{ as: "dice", at: 385, to: 388 }, { as: "dice", at: 392, to: 395 }, { as: "dice", at: 399, to: 402 }]]] } } },
  { boxes: [{ xMin: 40, xMax: 300, yMin: 562, yMax: 620 }], hash: "jzbdvf", reads: { label: { as: "printed", at: 0, to: 8 }, outnumber: [{ as: "int", at: 225, to: 226 }, { as: "int", at: 227, to: 228 }], attack: { as: "int", at: 141, to: 143 }, damage: { as: "int", at: 141, to: 143 }, morale: { as: "int", at: 277, to: 279 }, outnumberedMorale: { as: "int", at: 277, to: 279 } } },
  { boxes: [{ xMin: 40, xMax: 300, yMin: 632, yMax: 690 }], hash: "h7qeeg", reads: { label: { as: "printed", at: 0, to: 13 }, attack: { as: "int", at: 352, to: 354 }, targetCondition: { as: "word", at: 324, to: 337 } } },
  { boxes: [{ xMin: 40, xMax: 300, yMin: 702, yMax: 740 }], hash: "nnay15", reads: { label: { as: "printed", at: 0, to: 6 }, attack: { as: "int", at: 113, to: 115 }, round: { as: "ordinal", at: 146, to: 151 } } },
  { boxes: [{ xMin: 300, xMax: 590, yMin: 232, yMax: 300 }], hash: "1qd5bha", reads: { label: { as: "printed", at: 0, to: 7 }, damage: { as: "int", at: 221, to: 223 }, strategy: { as: "int", at: 279, to: 281 }, proficiencyRanks: { as: "count", at: 359, to: 362 }, proficiency: { as: "word", at: 372, to: 389 } } },
  { boxes: [{ xMin: 300, xMax: 590, yMin: 312, yMax: 370 }], hash: "dl960c", reads: { label: { as: "printed", at: 0, to: 9 }, treasurePct: { as: "int", at: 144, to: 146 }, beastDice: { as: "dice", at: 271, to: 274 } } },
  { boxes: [{ xMin: 300, xMax: 590, yMin: 382, yMax: 440 }], hash: "1ximp0l", reads: { label: { as: "printed", at: 0, to: 7 }, morale: { as: "int", at: 87, to: 89 }, waivesRun: { as: "word", at: 268, to: 275 } } },
  { boxes: [{ xMin: 300, xMax: 590, yMin: 452, yMax: 480 }], hash: "1myru83", reads: { label: { as: "printed", at: 0, to: 5 }, morale: { as: "int", at: 89, to: 91 } } },
  { boxes: [{ xMin: 300, xMax: 590, yMin: 492, yMax: 530 }], hash: "u6a4wz", reads: { label: { as: "printed", at: 0, to: 7 }, armourBump: { as: "int", at: 224, to: 226 } } },
  { boxes: [{ xMin: 300, xMax: 590, yMin: 542, yMax: 610 }], hash: "10p71p", reads: { label: { as: "printed", at: 0, to: 7 }, saveKind: { as: "word", at: 220, to: 225 }, immunityTurns: { as: "count", at: 327, to: 330 }, condition: { as: "word", at: 377, to: 383 }, durationTurns: { as: "count", at: 388, to: 391 }, durationMinutes: { as: "int", at: 398, to: 400 }, subjectKinds: { as: "word", at: 75, to: 94 }, whileEngaged: { as: "word", at: 122, to: 129 } } },
];

/**
 * What each breed's members carry (MM pp. 48-53), a row a sentence.
 * @type {StatedRow[]}
 */
const BREED_LOADOUTS = [
  { key: "row1", boxes: [{ xMin: 300, xMax: 590, yMin: 232, yMax: 250 }], hash: "1v18mi1", reads: { label: { as: "printed", at: 23, to: 43 }, items: { as: "printed", at: 58, to: 85 } }, set: { page: 48 } },
  { key: "row2", boxes: [{ xMin: 300, xMax: 590, yMin: 242, yMax: 260 }], hash: "1kwsb6b", reads: { label: { as: "printed", at: 29, to: 63 }, items: { as: "printed", at: 78, to: 105 } }, set: { page: 48 } },
  { key: "row3", boxes: [{ xMin: 300, xMax: 590, yMin: 252, yMax: 270 }], hash: "1cq5f7g", reads: { label: { as: "printed", at: 43, to: 66 }, items: { as: "printed", at: 81, to: 129 } }, set: { page: 48 } },
  { key: "row4", boxes: [{ page: 1, xMin: 40, xMax: 300, yMin: 262, yMax: 280 }], hash: "153y374", reads: { label: { as: "printed", at: 23, to: 46 }, items: { as: "printed", at: 61, to: 105 } }, set: { page: 49 } },
  { key: "row5", boxes: [{ page: 1, xMin: 40, xMax: 300, yMin: 272, yMax: 300 }], hash: "1yc21v8", reads: { label: { as: "printed", at: 46, to: 78 }, items: { as: "printed", at: 93, to: 152 } }, set: { page: 49 } },
  { key: "row6", boxes: [{ page: 1, xMin: 40, xMax: 300, yMin: 292, yMax: 310 }], hash: "f1scu0", reads: { label: { as: "printed", at: 18, to: 39 }, items: { as: "printed", at: 54, to: 96 } }, set: { page: 49 } },
  { key: "row7", boxes: [{ page: 2, xMin: 300, xMax: 590, yMin: 242, yMax: 260 }], hash: "1pxdu7u", reads: { label: { as: "printed", at: 23, to: 42 }, items: { as: "printed", at: 57, to: 102 } }, set: { page: 50 } },
  { key: "row8", boxes: [{ page: 2, xMin: 300, xMax: 590, yMin: 252, yMax: 270 }], hash: "ivqilg", reads: { label: { as: "printed", at: 39, to: 57 }, items: { as: "printed", at: 72, to: 123 } }, set: { page: 50 } },
  { key: "row9", boxes: [{ page: 2, xMin: 300, xMax: 590, yMin: 262, yMax: 290 }], hash: "k7kvah", reads: { label: { as: "printed", at: 58, to: 117 }, items: { as: "printed", at: 132, to: 177 } }, set: { page: 50 } },
  { key: "row10", boxes: [{ page: 3, xMin: 40, xMax: 300, yMin: 272, yMax: 290 }], hash: "1hdx6q6", reads: { label: { as: "printed", at: 23, to: 45 }, items: { as: "printed", at: 60, to: 99 } }, set: { page: 51 } },
  { key: "row11", boxes: [{ page: 3, xMin: 40, xMax: 300, yMin: 282, yMax: 300 }], hash: "1yonseh", reads: { label: { as: "printed", at: 41, to: 77 }, items: { as: "printed", at: 92, to: 130 } }, set: { page: 51 } },
  { key: "row12", boxes: [{ page: 3, xMin: 40, xMax: 300, yMin: 302, yMax: 320 }], hash: "1b3tzp0", reads: { label: { as: "printed", at: 0, to: 21 }, items: { as: "printed", at: 36, to: 90 } }, set: { page: 51 } },
  { key: "row13", boxes: [{ page: 4, xMin: 300, xMax: 590, yMin: 272, yMax: 290 }], hash: "gqj7by", reads: { label: { as: "printed", at: 23, to: 48 }, items: { as: "printed", at: 63, to: 131 } }, set: { page: 52 } },
  { key: "row14", boxes: [{ page: 4, xMin: 300, xMax: 590, yMin: 292, yMax: 310 }], hash: "1bbn75l", reads: { label: { as: "printed", at: 0, to: 18 }, items: { as: "printed", at: 33, to: 107 } }, set: { page: 52 } },
  { key: "row15", boxes: [{ page: 5, xMin: 40, xMax: 300, yMin: 242, yMax: 260 }], hash: "141eo6x", reads: { label: { as: "printed", at: 23, to: 44 }, items: { as: "printed", at: 59, to: 104 } }, set: { page: 53 } },
  { key: "row16", boxes: [{ page: 5, xMin: 40, xMax: 300, yMin: 252, yMax: 270 }], hash: "fjns97", reads: { label: { as: "printed", at: 47, to: 77 }, items: { as: "printed", at: 92, to: 116 } }, set: { page: 53 } },
  { key: "row17", boxes: [{ page: 5, xMin: 40, xMax: 300, yMin: 262, yMax: 290 }], hash: "al1e25", reads: { label: { as: "printed", at: 55, to: 75 }, items: { as: "printed", at: 90, to: 141 } }, set: { page: 53 } },
  { key: "row18", boxes: [{ page: 5, xMin: 40, xMax: 300, yMin: 282, yMax: 300 }], hash: "mldnim", reads: { label: { as: "printed", at: 13, to: 66 }, items: { as: "printed", at: 81, to: 129 } }, set: { page: 53 } },
];

/**
 * The headings of a tamed monster's training roles (MM pp. 355-356).
 * @type {StatedRow[]}
 */
const ROLES = [
  { key: "role1", boxes: [{ xMin: 300, xMax: 590, yMin: 442, yMax: 450 }], hash: "lmjtpx", reads: { label: { as: "printed", at: 0, to: 7 } } },
  { key: "role2", boxes: [{ xMin: 300, xMax: 590, yMin: 512, yMax: 520 }], hash: "1ynpgma", reads: { label: { as: "printed", at: 0, to: 6 } } },
  { key: "role3", boxes: [{ xMin: 300, xMax: 590, yMin: 662, yMax: 670 }], hash: "y6wj3e", reads: { label: { as: "printed", at: 0, to: 7 } } },
  { key: "role4", boxes: [{ page: 1, xMin: 40, xMax: 300, yMin: 82, yMax: 90 }], hash: "19zabyn", reads: { label: { as: "printed", at: 0, to: 9 } } },
  { key: "role5", boxes: [{ page: 1, xMin: 40, xMax: 300, yMin: 192, yMax: 200 }], hash: "lcwtq1", reads: { label: { as: "printed", at: 0, to: 6 } } },
  { key: "role6", boxes: [{ page: 1, xMin: 40, xMax: 300, yMin: 382, yMax: 390 }], hash: "53spv4", reads: { label: { as: "printed", at: 0, to: 10 } } },
  { key: "role7", boxes: [{ page: 1, xMin: 40, xMax: 300, yMin: 562, yMax: 570 }], hash: "1jo359u", reads: { label: { as: "printed", at: 0, to: 10 } } },
];

/**
 * A lizardman's loadout (MM p. 207).
 * @type {StatedRow[]}
 */
const LIZARDMAN = [
  { key: "row1", boxes: [{ xMin: 40, xMax: 300, yMin: 312, yMax: 330 }], hash: "19ktg37", reads: { label: { as: "printed", at: 0, to: 30 }, items: { as: "printed", at: 45, to: 103 } }, set: { page: 207 } },
];

/**
 * The loadouts of the Man family's rank and file (MM pp. 217-231).
 * @type {StatedRow[]}
 */
const MAN = [
  { key: "row1", boxes: [{ xMin: 40, xMax: 300, yMin: 332, yMax: 350 }], hash: "1owsj0r", reads: { label: { as: "printed", at: 0, to: 23 }, items: { as: "printed", at: 38, to: 92 } }, set: { page: 217 } },
  { key: "row2", boxes: [{ page: 2, xMin: 40, xMax: 300, yMin: 242, yMax: 260 }], hash: "iebx9j", reads: { label: { as: "printed", at: 0, to: 47 }, items: { as: "printed", at: 62, to: 111 } }, set: { page: 219 } },
  { key: "row3", boxes: [{ page: 2, xMin: 40, xMax: 300, yMin: 252, yMax: 280 }], hash: "1kskvum", reads: { label: { as: "printed", at: 51, to: 77 }, items: { as: "printed", at: 92, to: 162 } }, set: { page: 219 } },
  { key: "row4", boxes: [{ page: 4, xMin: 40, xMax: 300, yMin: 172, yMax: 190 }], hash: "kkwt2", reads: { label: { as: "printed", at: 38, to: 75 }, items: { as: "printed", at: 90, to: 140 } }, set: { page: 221 } },
  { key: "row5", boxes: [{ page: 8, xMin: 40, xMax: 300, yMin: 182, yMax: 210 }], hash: "1gw8vii", reads: { label: { as: "printed", at: 0, to: 48 }, items: { as: "printed", at: 63, to: 141 } }, set: { page: 225 } },
  { key: "row6", boxes: [{ page: 8, xMin: 40, xMax: 300, yMin: 202, yMax: 230 }], hash: "10b5p6j", reads: { label: { as: "printed", at: 12, to: 63 }, items: { as: "printed", at: 78, to: 158 } }, set: { page: 225 } },
  { key: "row7", boxes: [{ page: 9, xMin: 300, xMax: 590, yMin: 192, yMax: 230 }], hash: "1xhf86x", reads: { label: { as: "printed", at: 6, to: 87 }, items: { as: "printed", at: 102, to: 192 } }, set: { page: 226 } },
  { key: "row8", boxes: [{ page: 9, xMin: 300, xMax: 590, yMin: 222, yMax: 250 }], hash: "11mxdzz", reads: { label: { as: "printed", at: 8, to: 62 }, items: { as: "printed", at: 77, to: 141 } }, set: { page: 226 } },
  { key: "row9", boxes: [{ page: 11, xMin: 300, xMax: 590, yMin: 292, yMax: 310 }], hash: "1iofxgi", reads: { label: { as: "printed", at: 0, to: 44 }, items: { as: "printed", at: 59, to: 99 } }, set: { page: 228 } },
  { key: "row10", boxes: [{ page: 11, xMin: 300, xMax: 590, yMin: 302, yMax: 320 }], hash: "1hiqayo", reads: { label: { as: "printed", at: 36, to: 75 }, items: { as: "printed", at: 90, to: 131 } }, set: { page: 228 } },
  { key: "row11", boxes: [{ page: 13, xMin: 300, xMax: 590, yMin: 172, yMax: 190 }], hash: "1vdp2hi", reads: { label: { as: "printed", at: 0, to: 31 }, items: { as: "printed", at: 46, to: 87 } }, set: { page: 230 } },
  { key: "row12", boxes: [{ page: 13, xMin: 300, xMax: 590, yMin: 182, yMax: 200 }], hash: "1yhuzaf", reads: { label: { as: "printed", at: 21, to: 52 }, items: { as: "printed", at: 67, to: 110 } }, set: { page: 230 } },
  { key: "row13", boxes: [{ page: 13, xMin: 300, xMax: 590, yMin: 192, yMax: 210 }], hash: "g4378f", reads: { label: { as: "printed", at: 45, to: 75 }, items: { as: "printed", at: 90, to: 128 } }, set: { page: 230 } },
  { key: "row14", boxes: [{ page: 14, xMin: 40, xMax: 300, yMin: 212, yMax: 230 }], hash: "g3is3k", reads: { label: { as: "printed", at: 0, to: 49 }, items: { as: "printed", at: 64, to: 114 } }, set: { page: 231 } },
  { key: "row15", boxes: [{ page: 14, xMin: 40, xMax: 300, yMin: 222, yMax: 250 }], hash: "t14wum", reads: { label: { as: "printed", at: 52, to: 98 }, items: { as: "printed", at: 113, to: 162 } }, set: { page: 231 } },
];

/**
 * A neanderthal's loadouts (MM p. 244).
 * @type {StatedRow[]}
 */
const NEANDERTHAL = [
  { key: "row1", boxes: [{ xMin: 300, xMax: 590, yMin: 312, yMax: 330 }], hash: "1cda0l5", reads: { label: { as: "printed", at: 7, to: 38 }, items: { as: "printed", at: 53, to: 84 } }, set: { page: 244 } },
  { key: "row2", boxes: [{ xMin: 300, xMax: 590, yMin: 322, yMax: 340 }], hash: "11f9dxu", reads: { label: { as: "printed", at: 21, to: 42 }, items: { as: "printed", at: 57, to: 83 } }, set: { page: 244 } },
];

/**
 * The gear of a variant's leaders (MM p. 219).
 * @type {StatedRow[]}
 */
const LEADER_219 = [
  { key: "row1", boxes: [{ xMin: 40, xMax: 300, yMin: 442, yMax: 480 }], hash: "lqii74", reads: { label: { as: "printed", at: 0, to: 111 }, items: { as: "printed", at: 126, to: 199 } }, set: { page: 219 } },
];

/**
 * The gear of a variant's leaders (MM p. 221).
 * @type {StatedRow[]}
 */
const LEADER_221 = [
  { key: "row1", boxes: [{ xMin: 40, xMax: 300, yMin: 312, yMax: 330 }], hash: "o5g6pc", reads: { label: { as: "printed", at: 0, to: 24 }, items: { as: "printed", at: 39, to: 89 } }, set: { page: 221 } },
];

/**
 * The gear of a variant's caravan guards (MM p. 221).
 * @type {StatedRow[]}
 */
const GUARD_221 = [
  { key: "row1", boxes: [{ xMin: 40, xMax: 300, yMin: 372, yMax: 400 }], hash: "1oj01zv", reads: { label: { as: "printed", at: 30, to: 59 }, items: { as: "printed", at: 74, to: 147 } }, set: { page: 221 } },
  { key: "row2", boxes: [{ xMin: 40, xMax: 300, yMin: 392, yMax: 420 }], hash: "14pydd1", reads: { label: { as: "printed", at: 12, to: 33 }, items: { as: "printed", at: 49, to: 139 } }, set: { page: 221 } },
];

/**
 * The gear of a variant's leaders (MM p. 225).
 * @type {StatedRow[]}
 */
const LEADER_225 = [
  { key: "row1", boxes: [{ xMin: 40, xMax: 300, yMin: 462, yMax: 480 }], hash: "t6tce2", reads: { label: { as: "printed", at: 0, to: 25 }, items: { as: "printed", at: 40, to: 127 } }, set: { page: 225 } },
];

/**
 * The gear of a variant's leaders (MM p. 231).
 * @type {StatedRow[]}
 */
const LEADER_231 = [
  { key: "row1", boxes: [{ xMin: 40, xMax: 300, yMin: 472, yMax: 490 }], hash: "14tchid", reads: { label: { as: "printed", at: 44, to: 70 }, items: { as: "printed", at: 85, to: 127 } }, set: { page: 231 } },
];

/**
 * The three paragraphs of a beastman lair, each searched on its own page: the
 * split of the troops and the chieftain's morale (MM p. 54), who speaks Common
 * (MM p. 47), and the elite troops' wage and battle turn (MM p. 55).
 */
const ORGANISATION = [
  { id: "split", printedPage: 54, locate: "Special Troops (Optional)", row: { boxes: [{ xMin: 40, xMax: 300, yMin: 192, yMax: 210 }, { xMin: 300, xMax: 590, yMin: 202, yMax: 250 }], hash: "c4xj1h", reads: { archerShare: { as: "int", at: 214, to: 216 }, archerRound: { as: "word", at: 274, to: 278 }, warriorShare: { as: "int", at: 214, to: 216 }, warriorRound: { as: "word", at: 309, to: 313 }, specialShare: { as: "int", at: 334, to: 336 }, specialRound: { as: "word", at: 347, to: 349 }, moraleWhileChieftain: { as: "int", at: 76, to: 78 } } } },
  { id: "speech", printedPage: 47, locate: "of speaking Common", row: { boxes: [{ xMin: 300, xMax: 590, yMin: 522, yMax: 560 }], hash: "1wa05aj", reads: { commonWarrior: { as: "int", at: 78, to: 80 }, commonLeaderPerHd: { as: "int", at: 182, to: 184 } } } },
  { id: "elite", printedPage: 55, locate: "elite troops", row: { boxes: [{ xMin: 60, xMax: 300, yMin: 662, yMax: 710 }], hash: "1hclbto", reads: { wageExtra: { as: "int", at: 99, to: 100 }, wageEvery: { as: "int", at: 123, to: 124 }, wageMin: { as: "int", at: 186, to: 187 }, battleAttack: { as: "int", at: 203, to: 205 }, battleCite: { as: "cite", at: 270, to: 279 } } } },
];

/** What every one of these extractions says alike. */
const STATED = Object.freeze({ shape: "statedRows", book: "mm" });

/**
 * One entry's loadouts, read on its own pages. `scope` is the cookbook id of the
 * family or entry the rows belong to, so only that import mints them; `member`,
 * the cookbook id of the family member the gear is for, and `rank`
 * (`monsters/kit-logic.mjs` KIT_RANKS) are set on every row beside it. Pages that
 * print a loadout and are not read, and why, are in `docs/monsters/ROADMAP.md`.
 * @param {{printedPage: number, scope: string, rows: StatedRow[], member?: string, rank?: string}} entry
 */
const loadouts = ({ printedPage, rows, ...set }) => ({
  ...STATED,
  printedPage,
  pageSpan: Math.max(...rows.flatMap((row) => row.boxes.map((box) => box.page ?? 0))) + 1,
  locate: "equipped with",
  set: { book: "mm", ...set },
  rows,
});
const MAN_FAMILY = "mm.familyMan";

/** The tables, by the key each is stored under. */
export const statedTables = {
  beastmanTroopRules: { ...STATED, printedPage: 55, locate: "Beastman Special Troops", rows: TROOPS },
  beastmanEquipment: { ...STATED, printedPage: 55, pageSpan: 3, locate: "Beastman Special Troops", rows: EQUIPMENT },
  beastmanTraitRules: { ...STATED, printedPage: 57, locate: "Beastman Tribal Traits", rows: TRAITS },
  beastmanLoadouts: { ...STATED, printedPage: 48, pageSpan: 6, locate: "equipped with", set: { book: "mm" }, rows: BREED_LOADOUTS },
  loadoutsPage207: loadouts({ printedPage: 207, scope: "mm.lizardman", rows: LIZARDMAN }),
  loadoutsPages217To231: loadouts({ printedPage: 217, scope: MAN_FAMILY, rows: MAN }),
  loadoutsPage244: loadouts({ printedPage: 244, scope: "mm.neanderthal", rows: NEANDERTHAL }),
  loadoutsLeader219: loadouts({ printedPage: 219, scope: MAN_FAMILY, rows: LEADER_219, member: "mm.manBrigand", rank: "leader" }),
  loadoutsLeader221: loadouts({ printedPage: 221, scope: MAN_FAMILY, rows: LEADER_221, member: "mm.manMerchant", rank: "leader" }),
  loadoutsGuard221: loadouts({ printedPage: 221, scope: MAN_FAMILY, rows: GUARD_221, member: "mm.manPatroller", rank: "guard" }),
  loadoutsLeader225: loadouts({ printedPage: 225, scope: MAN_FAMILY, rows: LEADER_225, member: "mm.manNomad", rank: "leader" }),
  loadoutsLeader231: loadouts({ printedPage: 231, scope: MAN_FAMILY, rows: LEADER_231, member: "mm.manTribalWarrior", rank: "leader" }),
  trainingRoles: { ...STATED, printedPage: 355, pageSpan: 2, locate: "Roles", rows: ROLES },
  beastmanOrganisation: { ...STATED, shape: "statedRow", valueBlocks: ORGANISATION },
};
