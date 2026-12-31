/**
 * Stage 2 transform: a person a book prints in full, whose class, level, save,
 * proficiencies and spells a row here states by position, to the facts the sheet import
 * binds (`character-binding.mjs:sheetValuesFromStatline`). It reads the executed
 * statline and `ROWS` only (`text-spans.mjs`): it opens no book, matches no word
 * and guesses no name.
 *
 * An entry's own `facts`, or `ROWS` by its cookbook id, holds positions and no words: `class`,
 * `level` and `save`, the character spans `[from, to)` of the line that hold them (a
 * class names the library's class by its own printed words, so a qualifier or a
 * following "of ..." stands outside its span, and the class and the level are
 * null where the line prints no class; `ref` is the cookbook id of the library
 * class the printed one stands for, used where the library answers the printed
 * words with no class); `list`, the span of the proficiency list, and `profs`, one entry for each
 * printed proficiency in line order (`name`, and `selection`, `throw` or `rank` where the
 * line prints one, and `bare` where the selection's opening bracket is missing from the text), as a template cell's entries are
 * (`text-spans.mjs:profCellProblems`); `perDay`, the counts of spells a day with the
 * level each is for, and `repertoire`, the spells the line lists with the level each
 * group is for (`text-spans.mjs:personFactsProblems`). The compiler proves every row against
 * the line it executes (`personFactsRowProblems`), so a row that no longer holds
 * drops its entry at compile. At import each fact reads by its position on its
 * own and is blank where it does not read (`text-spans.mjs:readPersonFacts`). A
 * person with no row here is not this transform's: it gives null and the line's
 * own reading answers.
 */
import { noteBlank } from "../blank-reads.mjs";
import { printKey } from "../printed-name.mjs";
import { readPersonFacts, personFactsProblems } from "../text-spans.mjs";

/** The people whose own entries state their facts (`facts`): each is refused without them. */
const STATED = new Set([
  "ax1.npc11", "ax1.npc12", "ax1.npc13", "ax1.npc14", "ax1.npc15", "ax1.npc16", "ax1.npc18",
  "le.npc1", "le.npc2", "le.npc3", "le.npc4", "le.npc5", "le.npc6", "le.npc7", "le.npc8", "le.npc9", "le.npc10", "le.npc11",
  "le.npc12", "le.npc13", "le.npc14", "le.npc15", "le.npc16", "le.npc17", "le.npc18", "le.npc19", "le.npc20", "le.npc21",
  "oys.npc2", "oys.npc4", "oys.npc6", "oys.npc7", "oys.npc8", "oys.npc11", "oys.npc12",
  "oys.npc14", "oys.npc15", "oys.npc16", "oys.npc17", "oys.npc18", "oys.npc19", "oys.npc20",
  "ax3.npc80", "ax3.npc81", "ax3.npc82", "ax3.npc88",
  "ax3.npc89", "ax3.npc90", "ax3.npc91", "ax3.npc92", "ax3.npc93", "ax3.npc94", "ax3.npc95", "ax3.npc96", "ax3.npc97",
  "ax3.npc98", "ax3.npc100", "ax3.npc101", "ax3.npc102", "ax3.npc103", "ax3.npc104",
  "ax3.npc106", "ax3.npc107", "ax3.npc108", "ax3.npc109", "ax3.npc120", "ax3.npc121", "ax3.npc122",
  "ax4.npc1", "ax4.npc2", "ax4.npc3", "ax4.npc4", "ax4.npc5", "ax4.npc6", "ax4.npc7",
  "ax5.npc1", "ax5.npc2", "ax5.npc3", "ax5.npc4", "ax5.npc5", "ax5.npc6", "ax5.npc7", "ax5.npc8", "ax5.npc9", "ax5.npc10",
  "ax6.npc1", "ax6.npc2",
]);

/** What a printed save code is, by the `printKey` of the code: `normal` is the code of a person with no adventuring class (level 0). */
const SAVES = {
  qp1gwk: { normal: true }, // normalPerson
};

/** The stated facts of each person whose entry carries none (`facts`), by cookbook id. */
const ROWS = {
  "ax3.npc1": { class: [0, 8], level: [9, 11], save: [164, 167], list: [301, 444], profs: [{ name: [301, 316] }, { name: [318, 328] }, { name: [330, 345] }, { name: [347, 366] }, { name: [368, 377] }, { name: [379, 391] }, { name: [393, 402], selection: [404, 420], rank: [422, 423] }, { name: [425, 444] }], perDay: [{ count: [454, 455], level: [456, 457] }, { count: [461, 462], level: [463, 464] }], repertoire: [{ level: [480, 481], names: [[486, 498], [500, 512], [514, 519]] }, { level: [521, 522], names: [[527, 546], [548, 559]] }] },
  "ax3.npc2": { class: [0, 4], level: [5, 6], save: [189, 191], list: [310, 389], profs: [{ name: [310, 323] }, { name: [325, 340] }, { name: [342, 353] }, { name: [355, 368], selection: [370, 377] }, { name: [380, 389] }] },
  "ax3.npc3": { class: [0, 8], level: [9, 10], save: [191, 193], list: [327, 396], profs: [{ name: [327, 337] }, { name: [339, 354] }, { name: [356, 367] }, { name: [369, 379], selection: [381, 393], rank: [395, 396] }] },
  "ax3.npc4": { class: [0, 5], level: [6, 7], save: [188, 190], list: [365, 412], profs: [{ name: [365, 373] }, { name: [375, 387] }, { name: [389, 397] }, { name: [399, 412] }] },
  "ax3.npc5": { class: [0, 7], level: [8, 9], save: [175, 177], list: [215, 277], profs: [{ name: [215, 224] }, { name: [226, 233] }, { name: [235, 244], selection: [246, 249] }, { name: [252, 269] }, { name: [271, 277] }] },
  "ax3.npc6": { class: [0, 8], level: [9, 10], save: [133, 135], list: [269, 352], profs: [{ name: [269, 279], rank: [280, 281] }, { name: [283, 290] }, { name: [292, 301] }, { name: [303, 315] }, { name: [317, 327] }, { name: [329, 339], selection: [341, 349], rank: [351, 352] }] },
  "ax3.npc7": { class: [0, 7], level: [8, 9], save: [144, 146], list: [184, 244], profs: [{ name: [184, 191] }, { name: [193, 203] }, { name: [205, 219], rank: [220, 221] }, { name: [223, 235], selection: [237, 243] }] },
  "ax3.npc8": { class: [0, 5], level: [6, 7], save: [161, 163], list: [346, 431], profs: [{ name: [346, 356] }, { name: [358, 370] }, { name: [372, 381] }, { name: [383, 391] }, { name: [393, 405] }, { name: [407, 416] }, { name: [418, 431] }] },
  "ax3.npc9": { class: [0, 8], level: [9, 10], save: [164, 166], list: [307, 389], profs: [{ name: [307, 317] }, { name: [319, 326] }, { name: [328, 337] }, { name: [339, 347] }, { name: [349, 360] }, { name: [362, 372], selection: [374, 386], rank: [388, 389] }] },
  "ax3.npc10": { class: [0, 8], level: [9, 10], save: [171, 173], list: [277, 328], profs: [{ name: [277, 290], throw: [292, 293] }, { name: [297, 309] }, { name: [311, 319] }, { name: [321, 328] }] },
  "ax3.npc11": { class: [0, 4], level: [5, 6], save: [159, 161], list: [322, 385], profs: [{ name: [322, 332] }, { name: [334, 342] }, { name: [344, 352] }, { name: [354, 361] }, { name: [363, 374], selection: [376, 382], rank: [384, 385] }] },
  "ax3.npc12": { class: null, level: null, save: [230, 232], list: [359, 489], profs: [{ name: [359, 374] }, { name: [376, 391], selection: [393, 415] }, { name: [418, 432], selection: [434, 445] }, { name: [448, 460] }, { name: [462, 476], rank: [477, 478] }, { name: [480, 489] }] },
  "ax3.npc13": { class: [0, 4], level: [5, 6], save: [130, 132], list: [247, 369], profs: [{ name: [247, 257] }, { name: [259, 273], selection: [275, 286] }, { name: [289, 297] }, { name: [299, 313] }, { name: [315, 326], selection: [328, 335] }, { name: [338, 350], selection: [352, 368] }] },
  "ax3.npc14": { class: [0, 7], level: [8, 9], save: [127, 129], list: [169, 200], profs: [{ name: [169, 184] }, { name: [186, 200] }] },
  "ax3.npc15": { class: [0, 7], level: [8, 9], save: [110, 112], list: [152, 200], profs: [{ name: [152, 166], selection: [168, 183] }, { name: [186, 200] }] },
  "ax3.npc16": { class: [0, 7], level: [8, 9], save: [126, 128], list: [168, 215], profs: [{ name: [168, 182] }, { name: [184, 196], selection: [198, 214] }] },
  "ax3.npc17": { class: [0, 4], level: [5, 6], save: [135, 137], list: [252, 359], profs: [{ name: [252, 262] }, { name: [264, 278], selection: [280, 295] }, { name: [298, 305] }, { name: [307, 321] }, { name: [323, 334], selection: [336, 343] }, { name: [346, 359] }] },
  "ax3.npc18": { class: [0, 7], level: [8, 9], save: [110, 112], list: [152, 183], profs: [{ name: [152, 167] }, { name: [169, 183] }] },
  "ax3.npc19": { class: [0, 7], level: [8, 9], save: [135, 137], list: [168, 233], profs: [{ name: [168, 183] }, { name: [185, 199], selection: [201, 216] }, { name: [219, 233] }] },
  "ax3.npc20": { class: [0, 6], ref: "def.class.crusader", level: [7, 8], save: [145, 147], list: [190, 340], profs: [{ name: [190, 198], selection: [200, 291] }, { name: [294, 303] }, { name: [305, 320] }, { name: [322, 331], selection: [333, 339] }], perDay: [{ count: [352, 353], level: [354, 355] }, { count: [359, 360], level: [361, 362] }, { count: [366, 367], level: [368, 369] }, { count: [373, 374], level: [375, 376] }, { count: [380, 381], level: [382, 383] }] },
  "ax3.npc21": { class: [0, 6], ref: "def.class.crusader", level: [7, 8], save: [156, 158], list: [201, 251], profs: [{ name: [201, 213] }, { name: [215, 222] }, { name: [224, 230] }, { name: [232, 251] }], perDay: [{ count: [261, 262], level: [263, 264] }, { count: [268, 269], level: [270, 271] }, { count: [275, 276], level: [277, 278] }, { count: [282, 283], level: [284, 285] }] },
  "ax3.npc22": { class: null, level: null, save: [112, 114], list: [149, 217], profs: [{ name: [149, 159] }, { name: [161, 166], selection: [168, 178] }, { name: [181, 191] }, { name: [193, 203], selection: [205, 216] }] },
  "ax3.npc23": { class: [0, 6], ref: "def.class.crusader", level: [7, 8], save: [86, 88], list: [130, 182], profs: [{ name: [130, 145] }, { name: [147, 154] }, { name: [156, 172] }, { name: [174, 182] }], perDay: [{ count: [192, 193], level: [194, 195] }, { count: [199, 200], level: [201, 202] }] },
  "ax3.npc24": { class: [0, 9], level: [10, 11], save: [122, 124], list: [167, 229], profs: [{ name: [167, 178] }, { name: [180, 191], selection: [193, 200] }, { name: [203, 212] }, { name: [214, 228] }], perDay: [{ count: [239, 240], level: [241, 242] }, { count: [246, 247], level: [248, 249] }] },
  "ax3.npc25": { class: [0, 6], level: [7, 8], save: [144, 146], list: [335, 384], profs: [{ name: [335, 350] }, { name: [352, 361] }, { name: [363, 371] }, { name: [373, 384] }] },
  "ax3.npc26": { class: [0, 4], level: [5, 7], save: [160, 163], list: [208, 304], profs: [{ name: [208, 220] }, { name: [222, 239] }, { name: [241, 258] }, { name: [260, 270] }, { name: [272, 279] }, { name: [281, 291] }, { name: [293, 304] }], perDay: [{ count: [314, 315], level: [316, 317] }, { count: [321, 322], level: [323, 324] }, { count: [328, 329], level: [330, 331] }, { count: [335, 336], level: [337, 338] }, { count: [342, 343], level: [344, 345] }], repertoire: [{ level: [361, 362], names: [[367, 380], [382, 394], [396, 409], [411, 417], [419, 432]] }, { level: [434, 435], names: [[440, 456], [458, 470], [472, 477], [479, 493], [495, 506]] }, { level: [508, 509], names: [[514, 526], [528, 536], [538, 552], [554, 567], [569, 600]] }, { level: [602, 603], names: [[608, 629], [631, 661], [663, 672], [674, 678], [680, 692]] }, { level: [694, 695], names: [[700, 717], [719, 728], [730, 760], [762, 775]] }] },
  "ax3.npc27": { class: [0, 4], level: [5, 6], save: [181, 183], list: [284, 418], profs: [{ name: [284, 303] }, { name: [305, 313], selection: [315, 318] }, { name: [321, 330], selection: [332, 349], rank: [351, 352] }, { name: [354, 363], selection: [365, 374] }, { name: [377, 385], selection: [387, 404] }, { name: [407, 418] }], perDay: [{ count: [428, 429], level: [430, 431] }, { count: [435, 436], level: [437, 438] }, { count: [442, 443], level: [444, 445] }, { count: [449, 450], level: [451, 452] }, { count: [456, 457], level: [458, 459] }], repertoire: [{ level: [475, 476], names: [[481, 489], [491, 503], [505, 518], [520, 534], [536, 553], [555, 569]] }, { level: [571, 572], names: [[577, 593], [595, 614], [616, 619], [621, 632], [634, 637], [639, 650]] }, { level: [652, 653], names: [[657, 669], [671, 682], [684, 696], [698, 708], [710, 729], [731, 740]] }, { level: [742, 743], names: [[748, 761], [763, 775], [777, 782], [784, 797], [799, 824]] }, { level: [826, 827], names: [[832, 842], [844, 861], [863, 875], [877, 885]] }] },
  "ax3.npc28": { class: [0, 4], level: [5, 6], save: [143, 145], list: [190, 281], profs: [{ name: [190, 197], rank: [198, 199] }, { name: [201, 220] }, { name: [222, 231], selection: [233, 244], rank: [246, 247] }, { name: [249, 260] }, { name: [262, 281] }], perDay: [{ count: [291, 292], level: [293, 294] }, { count: [298, 299], level: [300, 301] }, { count: [305, 306], level: [307, 308] }, { count: [312, 313], level: [314, 315] }], repertoire: [{ level: [331, 332], names: [[337, 349], [351, 356], [358, 369], [371, 385], [387, 407], [409, 423]] }, { level: [425, 426], names: [[431, 442], [444, 460], [462, 481], [483, 486], [488, 501], [503, 514]] }, { level: [516, 517], names: [[522, 534], [536, 549], [551, 563], [565, 578], [580, 589]] }, { level: [591, 592], names: [[597, 610], [612, 624], [626, 630], [632, 645], [647, 657]] }] },
  "ax3.npc29": { class: [0, 4], level: [5, 6], save: [136, 138], list: [176, 240], profs: [{ name: [176, 183] }, { name: [185, 204] }, { name: [206, 215], selection: [217, 226] }, { name: [229, 240] }], perDay: [{ count: [250, 251], level: [252, 253] }, { count: [257, 258], level: [259, 260] }, { count: [264, 265], level: [266, 267] }], repertoire: [{ level: [283, 284], names: [[289, 301], [303, 308], [310, 324]] }, { level: [326, 327], names: [[332, 343], [345, 361], [363, 382]] }, { level: [384, 385], names: [[390, 402], [404, 416]] }] },
  "ax3.npc30": { class: [0, 9], level: [21, 22], save: [138, 140], list: [184, 264], profs: [{ name: [184, 199] }, { name: [201, 214] }, { name: [216, 223] }, { name: [225, 235] }, { name: [237, 254] }, { name: [256, 264] }], perDay: [{ count: [274, 275], level: [276, 277] }, { count: [280, 281], level: [282, 283] }, { count: [287, 288], level: [289, 290] }, { count: [294, 295], level: [296, 297] }, { count: [301, 302], level: [303, 304] }] },
  "ax3.npc31": { class: [0, 11], level: [21, 22], save: [158, 160], list: [198, 274], profs: [{ name: [198, 212], selection: [214, 225] }, { name: [228, 239], selection: [241, 248] }, { name: [251, 260] }, { name: [262, 274] }], perDay: [{ count: [284, 285], level: [286, 287] }, { count: [291, 292], level: [293, 294] }, { count: [298, 299], level: [300, 301] }, { count: [305, 306], level: [307, 308] }, { count: [312, 313], level: [314, 315] }] },
  "ax3.npc32": { class: [0, 9], level: [20, 21], save: [135, 137], list: [198, 275], profs: [{ name: [198, 213] }, { name: [215, 234] }, { name: [236, 247], selection: [249, 261], rank: [263, 264] }, { name: [266, 274] }] },
  "ax3.npc33": { class: [0, 9], level: [19, 20], save: [135, 137], list: [180, 242], profs: [{ name: [180, 193] }, { name: [195, 206] }, { name: [208, 219], selection: [221, 228], rank: [230, 231] }, { name: [233, 242] }], perDay: [{ count: [252, 253], level: [254, 255] }, { count: [259, 260], level: [261, 262] }, { count: [266, 267], level: [268, 269] }, { count: [273, 274], level: [275, 276] }, { count: [280, 281], level: [282, 283] }] },
  "ax3.npc34": { class: [0, 6], ref: "def.class.crusader", level: [16, 17], save: [166, 168], list: [211, 270], profs: [{ name: [211, 220] }, { name: [222, 234] }, { name: [236, 246], selection: [248, 253], rank: [255, 256] }, { name: [258, 270] }] },
  "ax3.npc35": { class: [0, 6], ref: "def.class.crusader", level: [19, 20], save: [154, 156], list: [199, 262], profs: [{ name: [199, 215] }, { name: [217, 233] }, { name: [235, 250] }, { name: [252, 262] }], perDay: [{ count: [272, 273], level: [274, 275] }, { count: [279, 280], level: [281, 282] }, { count: [286, 287], level: [288, 289] }, { count: [293, 294], level: [295, 296] }] },
  "ax3.npc36": { class: [0, 7], level: [8, 9], save: [146, 148], list: [208, 306], profs: [{ name: [208, 215] }, { name: [217, 231], selection: [233, 248] }, { name: [251, 261] }, { name: [263, 282] }, { name: [284, 298] }, { name: [300, 306] }] },
  "ax3.npc37": { class: [0, 8], level: [9, 10], save: [138, 140], list: [239, 305], profs: [{ name: [239, 254] }, { name: [256, 269] }, { name: [271, 279] }, { name: [281, 289] }, { name: [291, 305] }] },
  "ax3.npc38": { class: [0, 7], level: [8, 9], save: [113, 115], list: [151, 199], profs: [{ name: [151, 165], selection: [167, 182] }, { name: [185, 199] }] },
  "ax3.npc39": { class: [0, 7], level: [8, 9], save: [106, 108], list: [145, 185], profs: [{ name: [145, 159], selection: [161, 176] }, { name: [179, 185] }] },
  "ax3.npc40": { class: [0, 8], level: [9, 10], save: [81, 83], list: [120, 150], profs: [{ name: [120, 136] }, { name: [138, 148], rank: [149, 150] }] },
  "ax3.npc41": { class: [0, 9], level: [10, 11], save: [120, 122], list: [159, 220], profs: [{ name: [159, 172] }, { name: [174, 188], selection: [190, 207] }, { name: [210, 220] }] },
  "ax3.npc42": { class: [4, 9], level: [10, 11], save: [124, 126], list: [245, 303], profs: [{ name: [245, 258] }, { name: [260, 269], selection: [271, 277] }, { name: [280, 290] }, { name: [292, 303] }], perDay: [{ count: [313, 314], level: [315, 316] }, { count: [320, 321], level: [322, 323] }] },
  "ax3.npc43": { class: [0, 7], level: [8, 9], save: [160, 162], list: [230, 306], profs: [{ name: [230, 239] }, { name: [241, 248] }, { name: [250, 259] }, { name: [261, 273] }, { name: [275, 285] }, { name: [287, 304], rank: [305, 306] }] },
  "ax3.npc44": { class: [0, 7], level: [8, 9], save: [160, 162], list: [235, 311], profs: [{ name: [235, 244] }, { name: [246, 253] }, { name: [255, 264] }, { name: [266, 278] }, { name: [280, 290] }, { name: [292, 309], rank: [310, 311] }] },
  "ax3.npc45": { class: [0, 4], level: [5, 6], save: [127, 129], list: [219, 284], profs: [{ name: [219, 226] }, { name: [228, 238] }, { name: [240, 251], selection: [253, 260] }, { name: [263, 269] }, { name: [271, 284] }] },
  "ax3.npc46": { class: [0, 12], level: [13, 14], save: [149, 151], list: [286, 365], profs: [{ name: [286, 301] }, { name: [303, 315] }, { name: [317, 328], selection: [330, 354] }, { name: [357, 365] }] },
  "ax3.npc47": { class: [0, 7], level: [8, 9], save: [140, 142], list: [249, 305], profs: [{ name: [249, 264] }, { name: [266, 275], selection: [277, 283] }, { name: [286, 295] }, { name: [297, 305] }], perDay: [{ count: [315, 316], level: [317, 318] }, { count: [322, 323], level: [324, 325] }], repertoire: [{ level: [341, 342], names: [[347, 359], [361, 369], [371, 391], [393, 410]] }, { level: [412, 413], names: [[418, 434], [436, 447], [449, 452]] }] },
  "ax3.npc48": { class: [0, 7], level: [8, 10], save: [181, 184], list: [310, 407], profs: [{ name: [310, 317] }, { name: [319, 328] }, { name: [330, 344], selection: [346, 361] }, { name: [364, 378] }, { name: [380, 397], rank: [398, 399] }, { name: [401, 407] }] },
  "ax3.npc49": { class: null, level: null, save: [111, 113], list: [154, 287], profs: [{ name: [154, 157], selection: [159, 178] }, { name: [181, 190] }, { name: [192, 201], selection: [203, 210] }, { name: [213, 224], selection: [226, 233] }, { name: [236, 246], selection: [248, 268] }, { name: [271, 277] }, { name: [279, 287] }] },
  "ax3.npc50": { class: [0, 4], level: [5, 6], save: [136, 138], list: [183, 300], profs: [{ name: [183, 202] }, { name: [204, 213] }, { name: [215, 224], selection: [226, 233] }, { name: [236, 253] }, { name: [255, 268] }, { name: [270, 287] }, { name: [289, 300] }], perDay: [{ count: [310, 311], level: [312, 313] }, { count: [317, 318], level: [319, 320] }, { count: [324, 325], level: [326, 327] }, { count: [331, 332], level: [333, 334] }], repertoire: [{ level: [350, 351], names: [[355, 367], [369, 374], [376, 389], [391, 405], [407, 427], [429, 443]] }, { level: [445, 446], names: [[451, 466], [468, 479], [481, 484], [486, 491], [493, 504]] }, { level: [506, 507], names: [[512, 524], [526, 534], [536, 547], [549, 561], [563, 572]] }, { level: [574, 575], names: [[580, 592], [594, 598], [600, 625]] }] },
  "ax3.npc51": { class: [0, 7], level: [8, 9], save: [178, 180], list: [253, 327], profs: [{ name: [253, 260] }, { name: [262, 276], selection: [278, 293] }, { name: [296, 306] }, { name: [308, 325], rank: [326, 327] }] },
  "ax3.npc52": { class: [0, 6], level: [8, 9], save: [197, 199], list: [429, 481], profs: [{ name: [429, 448] }, { name: [451, 460] }, { name: [462, 469], rank: [470, 471] }, { name: [473, 481] }], perDay: [{ count: [491, 492], level: [493, 494] }, { count: [498, 499], level: [500, 501] }, { count: [505, 506], level: [507, 508] }], repertoire: [{ level: [524, 525], names: [[530, 539], [541, 553], [555, 560], [562, 571], [573, 584], [587, 601]] }, { level: [603, 604], names: [[609, 612], [614, 628], [631, 636], [638, 650], [652, 662]] }, { level: [664, 665], names: [[670, 682], [684, 687], [689, 700], [702, 716]] }] },
  "ax3.npc53": { class: [0, 9], level: [10, 11], save: [278, 280], list: [533, 605], profs: [{ name: [533, 549] }, { name: [551, 565], selection: [567, 586] }, { name: [589, 595] }, { name: [597, 605] }] },
  "ax3.npc54": { class: [0, 9], level: [10, 11], save: [137, 139], list: [199, 244], profs: [{ name: [199, 208] }, { name: [210, 217] }, { name: [219, 234] }, { name: [236, 244] }] },
  "ax3.npc55": { class: [0, 14], level: [15, 16], save: [178, 181], list: [395, 478], profs: [{ name: [395, 408] }, { name: [410, 419], selection: [421, 428] }, { name: [431, 442] }, { name: [444, 455], selection: [456, 467], bare: true, rank: [469, 470] }, { name: [472, 478] }], perDay: [{ count: [488, 489], level: [490, 491] }, { count: [495, 496], level: [497, 498] }], repertoire: [{ level: [514, 515], names: [[520, 533], [535, 547], [549, 554]] }, { level: [556, 557], names: [[562, 578], [580, 592]] }] },
  "ax3.npc56": { class: [0, 6], level: [7, 8], save: [194, 196], list: [517, 599], profs: [{ name: [517, 531], selection: [533, 540] }, { name: [543, 550] }, { name: [552, 562] }, { name: [564, 578] }, { name: [580, 597], rank: [598, 599] }] },
  "ax3.npc57": { class: [0, 5], level: [6, 7], save: [190, 192], list: [410, 493], profs: [{ name: [410, 425], throw: [427, 428] }, { name: [432, 441] }, { name: [443, 452], selection: [454, 461] }, { name: [464, 471] }, { name: [473, 479] }, { name: [481, 493] }] },
  "ax3.npc58": { class: [0, 6], ref: "def.class.crusader", level: [7, 9], save: [161, 164], list: [208, 275], profs: [{ name: [208, 215] }, { name: [217, 226] }, { name: [228, 243] }, { name: [245, 255] }, { name: [257, 265] }, { name: [267, 275] }], perDay: [{ count: [285, 286], level: [287, 288] }, { count: [292, 293], level: [294, 295] }, { count: [299, 300], level: [301, 302] }, { count: [306, 307], level: [308, 309] }, { count: [313, 314], level: [315, 316] }] },
  "ax3.npc59": { class: [0, 7], level: [8, 9], save: [137, 139], list: [181, 211], profs: [{ name: [181, 190] }, { name: [192, 199] }, { name: [201, 211] }] },
  "ax3.npc60": { class: [0, 5], level: [6, 7], save: [141, 143], list: [174, 226], profs: [{ name: [174, 188], selection: [190, 201] }, { name: [204, 212] }, { name: [214, 226] }] },
  "ax3.npc61": { class: [0, 7], level: [8, 9], save: [93, 95], list: [135, 183], profs: [{ name: [135, 149], selection: [151, 166] }, { name: [169, 183] }] },
  "ax3.npc62": { class: [0, 7], level: [8, 9], save: [175, 177], list: [217, 246], profs: [{ name: [217, 231] }, { name: [233, 246] }] },
  "ax3.npc63": { class: [0, 4], level: [5, 6], save: [101, 103], list: [140, 181], profs: [{ name: [140, 147] }, { name: [149, 168] }, { name: [170, 181] }], perDay: [{ count: [191, 192], level: [193, 194] }, { count: [198, 199], level: [200, 201] }], repertoire: [{ level: [217, 218], names: [[223, 235], [237, 242], [244, 258]] }, { level: [260, 261], names: [[266, 269]] }] },
  "ax3.npc64": { class: [0, 7], level: [8, 9], save: [139, 141], list: [178, 223], profs: [{ name: [178, 192] }, { name: [194, 207] }, { name: [209, 223] }] },
  "ax3.npc65": { class: [0, 8], level: [9, 10], save: [128, 130], list: [160, 205], profs: [{ name: [160, 170], rank: [171, 172] }, { name: [174, 183] }, { name: [185, 193] }, { name: [195, 205] }] },
  "ax3.npc66": { class: [0, 17], level: [18, 19], save: [138, 141], list: [254, 338], profs: [{ name: [254, 259], selection: [261, 272], rank: [274, 275] }, { name: [277, 295] }, { name: [297, 303], selection: [305, 316] }, { name: [319, 336], rank: [337, 338] }] },
  "ax3.npc67": { class: [0, 4], level: [5, 6], save: [146, 148], list: [189, 253], profs: [{ name: [189, 196] }, { name: [198, 217] }, { name: [219, 228], selection: [230, 239] }, { name: [242, 253] }], perDay: [{ count: [263, 264], level: [265, 266] }] },
  "ax3.npc68": { class: [0, 4], level: [5, 6], save: [156, 158], list: [200, 254], profs: [{ name: [200, 212] }, { name: [214, 231], rank: [232, 233] }, { name: [235, 252], rank: [253, 254] }], perDay: [{ count: [264, 265], level: [266, 267] }, { count: [271, 272], level: [273, 274] }, { count: [278, 279], level: [280, 281] }], repertoire: [{ level: [297, 298], names: [[301, 314], [316, 329], [331, 351], [353, 359]] }, { level: [361, 362], names: [[365, 377], [379, 387], [389, 403], [405, 408]] }, { level: [410, 411], names: [[414, 426], [428, 431], [433, 447]] }] },
  "ax3.npc69": { class: [0, 4], level: [5, 6], save: [136, 138], list: [198, 274], profs: [{ name: [198, 217] }, { name: [219, 231] }, { name: [233, 242], selection: [244, 250] }, { name: [253, 264] }, { name: [266, 274] }], perDay: [{ count: [284, 285], level: [286, 287] }, { count: [291, 292], level: [293, 294] }, { count: [298, 299], level: [300, 301] }], repertoire: [{ level: [317, 318], names: [[321, 333], [335, 340], [342, 359], [361, 374]] }, { level: [376, 377], names: [[380, 396], [398, 410], [412, 428], [430, 446]] }, { level: [448, 449], names: [[452, 466], [468, 480], [482, 493]] }] },
  "ax3.npc70": { class: [0, 7], level: [8, 9], save: [130, 132], list: [167, 205], profs: [{ name: [167, 174] }, { name: [176, 182] }, { name: [184, 196], selection: [198, 204] }] },
  "ax3.npc71": { class: [0, 5], level: [6, 7], save: [127, 129], list: [304, 345], profs: [{ name: [304, 311] }, { name: [313, 322] }, { name: [324, 335] }, { name: [337, 345] }] },
  "ax3.npc72": { class: [0, 5], level: [6, 7], save: [124, 126], list: [313, 354], profs: [{ name: [313, 318], selection: [320, 331] }, { name: [334, 342] }, { name: [344, 354] }] },
  "ax3.npc73": { class: [0, 7], level: [8, 9], save: [120, 122], list: [159, 216], profs: [{ name: [159, 166] }, { name: [168, 182], selection: [184, 199] }, { name: [202, 216] }] },
  "ax3.npc74": { class: [0, 7], level: [8, 9], save: [127, 129], list: [167, 226], profs: [{ name: [167, 174] }, { name: [176, 190], selection: [192, 207] }, { name: [210, 224], rank: [225, 226] }] },
  "ax3.npc75": { class: null, level: null, save: [108, 110], list: [140, 170], profs: [{ name: [140, 151], selection: [153, 158] }, { name: [161, 170] }] },
  "ax3.npc76": { class: null, level: null, save: [138, 140], list: [181, 271], profs: [{ name: [181, 200] }, { name: [202, 211], selection: [213, 220], rank: [222, 223] }, { name: [225, 234], selection: [236, 246], rank: [248, 249] }, { name: [251, 261] }, { name: [263, 271] }] },
  "ax3.npc77": { class: null, level: null, save: [129, 131], list: [166, 264], profs: [{ name: [166, 173], rank: [174, 175] }, { name: [177, 196] }, { name: [198, 209] }, { name: [211, 230], rank: [231, 232] }, { name: [234, 243], selection: [245, 251], rank: [253, 254] }, { name: [256, 264] }] },
  "ax3.npc78": { class: [0, 7], level: [8, 9], save: [192, 194], list: [234, 303], profs: [{ name: [234, 249] }, { name: [251, 265], selection: [267, 286] }, { name: [289, 303] }] },
  "ax3.npc79": { class: [0, 7], level: [8, 9], save: [150, 152], list: [193, 240], profs: [{ name: [193, 208] }, { name: [210, 224] }, { name: [226, 240] }] },
};

/**
 * A person's row: its entry's own, else the one held here.
 * @param {unknown} id
 * @param {unknown} own the entry's `facts`
 * @returns {{class: number[]|null}|undefined}
 */
function rowOf(id, own) {
  const rows = /** @type {Record<string, {class: number[]|null}>} */ (ROWS);
  return /** @type {{class: number[]|null}|undefined} */ (own) ?? rows[String(id)];
}

/**
 * Whether a row states this person's facts, its proficiencies among them.
 * @param {unknown} id the person's cookbook id
 * @param {unknown} [own] the entry's own `facts`
 */
export const statesFacts = (id, own) => rowOf(id, own) !== undefined;

/**
 * What is wrong with one person's row against its executed line (`personFactsProblems`).
 * @param {unknown} id the person's cookbook id
 * @param {object} sl the executed statline
 * @param {unknown} [own] the entry's own `facts`
 * @returns {string[]|null} the problems, empty for a sound row; null for a person with no row
 */
export function personFactsRowProblems(id, sl, own) {
  const row = rowOf(id, own);
  if (row) return personFactsProblems(row, sl);
  return STATED.has(String(id)) ? ["the entry states no facts"] : null;
}

/**
 * The facts of one person from its line.
 * @param {object} c
 * @param {string} c.id the person's cookbook id
 * @param {object} c.sl the executed statline
 * @param {unknown} [c.own] the entry's own `facts`
 * @param {{resolve: Function, nameOf: Function}} c.lookup the library's answer for a printed proficiency, as `readProfCell` takes it
 * @returns {{class: {name: string, level: number}|null, save: string, unclassed: boolean, proficiencies: object[], perDay: Record<string, number>, repertoire: Array<{level: number, names: string[]}>}|null}
 *   null for a person this transform holds no row for, which the line's own reading answers; `unclassed` is a person
 *   whose row states no class and whose save is a normal person's. A fact that does not read is blank, and one
 *   blank note (`noteBlank`) names every such fact
 */
export function personFactsOf({ id, sl, lookup, own }) {
  const row = rowOf(id, own);
  if (!row) return null;
  const { blank, ...facts } = readPersonFacts(row, sl, lookup);
  if (blank.length) noteBlank(id, `${blank.join(", ")} not read at the stated positions, left blank`);
  // The row says whether there is a class: a class that did not read is not a person without one.
  return { ...facts, unclassed: row.class === null && SAVES[printKey(facts.save)]?.normal === true };
}
