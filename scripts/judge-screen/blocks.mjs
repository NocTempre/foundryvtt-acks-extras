// @ts-check
/**
 * The pages of the Judges Screen Inserts: every table, boxed note and diagram of
 * pages 2 to 24 as a box in page points from the page's top left corner, with the
 * edges of its columns (`xs`) and lines (`ys`). The import reads by them and the
 * drawer draws by them.
 * Positions and neutral ids only: `p3b4` is the fifth block of page 3. What a
 * page prints is read from the Judge's own copy at import, by these positions
 * (`importer/page-cells.mjs`), into the `judgeScreen` tables. Pure.
 */
import { STATUS_RUNNING } from "../lib/constants.mjs";

/**
 * What a press on a line does: `line` shows it to the Judges, `band` rolls the table and
 * finds the line by its die band, `cols` the same where each column holds the bands,
 * `pair` rolls a line and a column, `any` draws a line of the pressed column, `mod` adds
 * the line's figure to the next throw, `auto` throws or rolls what the pressed cell
 * holds, `price` pays the line's price from the chosen character's purse, and `menu`
 * rolls every table of the page.
 * @typedef {"line" | "band" | "cols" | "pair" | "any" | "mod" | "auto" | "price" | "menu"} BlockMode
 */

/**
 * @typedef {object} Block
 * @property {string} id
 * @property {number[]} box left, top, width and height
 * @property {number[]} xs
 * @property {number[]} ys
 * @property {number[][]} [spans] the merged cells: line, column, how many lines and how many columns
 * @property {number[][]} [joins] the printed lines that go on with the one before them, which the page wrapped short of its box: line, column, and which of the cell's printed lines, counted from 0
 * @property {number[][]} [opens] the printed lines that start anew though the one before them is full, stated the same way
 * @property {string} [align] a letter for each column: `l`eft, `c`entre or `r`ight
 * @property {number[]} [again] lines past the first ones that are headings again
 * @property {boolean} [broken] each printed line of a cell is a line of its own, as in a list
 * @property {boolean} [tiles] a strip of numbers to press, drawn as tiles
 * @property {boolean} [art] a diagram, drawn from the import's own cut of the page
 * @property {number} head how many of the first lines are headings
 * @property {BlockMode} mode
 * @property {string} [tool] the module's own tool for the table (`tools.mjs`)
 * @property {boolean} [press] a press on a line runs the tool; otherwise only the heading does
 * @property {boolean} [multi] the pressed column alone is the roll's result
 * @property {boolean} [own] its throws are of what the thrower is proficient in, so a natural 20 makes them
 * @property {number[]} [holds] the lines a natural 2 is never better than and a natural 12 never worse than
 * @property {"head"} [figures] the modifiers stand in the last heading line, one to a column
 */

/** The size of a page, in points. */
export const PAGE_SIZE = Object.freeze({ width: 792, height: 612 });

/** The pages that hold tables; the first page of the file is its cover. */
export const PAGES = Object.freeze(Array.from({ length: 23 }, (_, i) => i + 2));

/** @typedef {Omit<Block, "box" | "xs" | "ys" | "spans" | "joins" | "opens" | "again" | "holds"> & {box: string, xs: string, ys: string, spans?: string, joins?: string, opens?: string, again?: string, holds?: string}} MapLine a block as the map states it: its positions as text, each merged cell parted by a comma */

/** @type {MapLine[]} */
const MAP = [
  // Page 2
  { id: "p2b0", box: "16 55 760 168", xs: "16 91 151 209 261 300 341 503 619 774", ys: "71 97 108 120 131 142 154 165 176 188 199 210 222", align: "lccccclll", head: 1, mode: "line", tool: "animalSheet", press: true },
  { id: "p2b1", box: "16 226 468 212", xs: "16 157 196 254 307 351 373 431 482", ys: "242 267 279 290 301 313 324 335 347 358 369 381 392 403 415 426 437", align: "lccccccr", head: 1, mode: "line", tool: "vehicleSheet", press: true },
  { id: "p2b2", box: "495 226 281 158", xs: "495 571 774", ys: "242 257 269 280 300 321 332 352 373 384", head: 1, mode: "line", joins: "3 1 1" },
  { id: "p2b3", box: "16 441 468 84", xs: "16 72 219 351 482", ys: "457 473 493 505 525", align: "rlll", head: 1, mode: "line", tool: "mount", press: true, joins: "1 1 1, 3 3 1" },
  { id: "p2b4", box: "496 397 284 197", xs: "496 780", ys: "397 413 423 433 461 471 490 500 527 563 594", head: 0, mode: "line", joins: "3 0 1, 3 0 2, 5 0 1, 7 0 1, 7 0 2, 8 0 1, 8 0 2, 8 0 3, 9 0 1" },
  { id: "p2b5", box: "16 528 468 71", xs: "16 92 219 482", ys: "544 560 571 582 593", align: "rll", head: 1, mode: "line", tool: "boardVehicle", press: true },
  // Page 3
  { id: "p3b0", box: "16 54 256 132", xs: "16 36 93 269", ys: "70 86 106 126 165 185", spans: "0 0 1 2", align: "cll", head: 1, mode: "line", tool: "fight", press: true },
  { id: "p3b1", box: "280 54 496 164", xs: "280 346 452 559 667 774", ys: "70 86 101 130 159 188 217", spans: "0 0 2 1, 0 1 1 4", align: "rllll", head: 2, mode: "auto", tool: "surprise", broken: true },
  { id: "p3b2", box: "16 190 256 199", xs: "16 94 269", ys: "205 221 260 280 318 348 359 388", head: 1, mode: "line", joins: "6 1 2" },
  { id: "p3b3", box: "280 223 496 112", xs: "280 451 522 774", ys: "239 255 266 278 289 300 312 323 334", head: 1, mode: "mod" },
  { id: "p3b4", box: "280 340 302 169", xs: "280 331 382 579", ys: "356 382 411 440 461 481 501", align: "ccl", head: 1, mode: "band", tool: "morale", joins: "4 2 1, 5 1 1" },
  { id: "p3b5", box: "16 393 256 114", xs: "16 117 269", ys: "409 425 454 501", head: 1, mode: "line", joins: "2 0 1, 2 1 3" },
  { id: "p3b6", box: "588 340 188 169", xs: "588 715 774", ys: "356 372 384 405 417 438 449 461 482 501", spans: "8 0 1 2", head: 1, mode: "mod", tool: "morale", joins: "2 0 1, 4 0 1" },
  { id: "p3b7", box: "12 513 768 92", xs: "16 72.4 131.3 190.2 249.1 308 366.9 425.8 484.7 543.6 602.5 661.4 720.3 779", ys: "544 594", align: "ccccccccccccc", head: 0, mode: "line", tool: "initiative", press: true, tiles: true },
  // Page 4
  { id: "p4b0", box: "16 53 257 226", xs: "16 64 108 144 180 234 270", ys: "69 85 96 108 119 130 142 153 164 176 187 198 210 221 232 244 255 266 278", align: "cccccc", head: 1, mode: "auto", tool: "saves", own: true },
  { id: "p4b1", box: "279 50 244 320", xs: "279 328 371 425 469 519", ys: "69 95 106 118 129 140 152 163 174 186 197 208 220 231 242 254 265 276 288 299 310 322 333 344 363", spans: "23 0 1 5", align: "ccccc", head: 1, mode: "auto", tool: "attack", own: true },
  { id: "p4b2", box: "279 371 244 64", xs: "279 523", ys: "371 435", head: 0, mode: "line", joins: "0 0 4" },
  { id: "p4b3", box: "16 280 257 111", xs: "16 64 108 144 180 234 270", ys: "295 311 323 334 345 357 368 379 390", align: "cccccc", head: 1, mode: "auto", tool: "saves", own: true },
  { id: "p4b4", box: "16 392 257 112", xs: "16 64 108 144 180 234 270", ys: "408 424 435 446 458 469 480 492 503", align: "cccccc", head: 1, mode: "auto", tool: "saves", own: true },
  { id: "p4b5", box: "16 505 257 89", xs: "16 64 108 144 180 234 270", ys: "521 537 548 560 571 582 593", align: "cccccc", head: 1, mode: "auto", tool: "saves", own: true },
  { id: "p4b6", box: "529 53 247 258", xs: "529 621 672 723 774", ys: "69 95 107 118 130 141 152 164 175 186 198 209 220 232 243 254 266 277 288 300 311", spans: "0 0 2 1", align: "lccc", head: 2, mode: "mod", figures: "head" },
  { id: "p4b7", box: "529 316 247 119", xs: "529 586 774", ys: "332 350 374 388 403 435", align: "lc", head: 1, mode: "auto" },
  { id: "p4b8", box: "280 435 496 161", xs: "280 357 386 416 446 476 506 535 565 595 625 654 684 714 744 774", ys: "451 467 483 494 506 517 528 540 551 562 574 585 595", spans: "0 0 2 1, 0 1 1 14, 11 0 1 15", align: "lcccccccccccccc", head: 2, mode: "auto", own: true },
  // Page 5
  { id: "p5b0", box: "16 60 760 476", xs: "16 52 194 260 774", ys: "76 101 113 133 153 165 176 187 199 210 221 233 244 255 267 278 289 301 321 342 353 373 394 405 416 446 457 468 488 500 520", spans: "1 0 10 1, 11 0 7 1, 18 0 12 1", align: "crcl", head: 1, mode: "line", tool: "declare", press: true, joins: "18 0 1, 21 3 1, 24 3 1, 24 3 2" },
  { id: "p5b1", box: "16 522 400 12", xs: "16 416", ys: "522 534", head: 0, mode: "line" },
  // Page 6
  { id: "p6b0", box: "16 56 760 267", xs: "16 88 173 240 395 520 774", ys: "72 98 128 149 169 189 210 230 241 262 282 311 323", head: 1, mode: "line", tool: "maneuver", press: true, joins: "2 1 1, 4 4 1, 9 4 1, 10 2 2" },
  { id: "p6b1", box: "16 324 242 270", xs: "16 88 217 262", ys: "340 355 367 378 389 400 412 423 435 446 457 469 480 491 503 514 526 537 548 560 571 582 593", spans: "0 1 1 2, 1 1 1 2, 3 0 3 1, 6 0 6 1, 16 0 5 1, 21 1 1 2", align: "llc", head: 1, mode: "mod", tool: "mortalWounds" },
  { id: "p6b2", box: "259 323 340 178", xs: "255 317 482 598", ys: "340 365 377 398 415 435 457 478 490", align: "ccl", head: 1, mode: "band", tool: "mortalWounds", joins: "2 1 1, 4 1 1, 5 2 1, 6 2 1" },
  { id: "p6b3", box: "259 504 340 90", xs: "255 598", ys: "507 514 526 537 548 560 571 582 593", head: 0, mode: "line", tool: "bedRest", press: true },
  { id: "p6b4", box: "603 324 173 270", xs: "603 660 703 774", ys: "340 354 364 374 384 394 404 414 424 433 443 453 463 473 483 493 503 513 523 533 543 553 563 573 583 593", align: "ccc", head: 1, mode: "line", tool: "rewards", press: true },
  { id: "p6b5", box: "259 490 340 13", xs: "259 599", ys: "490 503", head: 0, mode: "line" },
  // Page 7
  { id: "p7b0", box: "16 58 274 90", xs: "16 290", ys: "64 80 96 108 119 130 141", head: 1, mode: "line", tool: "partyDungeon" },
  { id: "p7b1", box: "288 61 348 81", xs: "288 398 486 556 635", ys: "64 80 96 108 119 130 141", spans: "0 0 1 4", align: "rccc", head: 2, mode: "line", tool: "pace", press: true },
  { id: "p7b2", box: "641 54 135 94", xs: "641 774", ys: "70 86 147", head: 1, mode: "line", tool: "restTurn", press: true, joins: "1 0 1" },
  { id: "p7b3", box: "16 147 416 111", xs: "16 210 281 356 429", ys: "163 188 200 211 222 234 245 258", spans: "6 0 1 4", align: "rccc", head: 1, mode: "line", tool: "listen" },
  { id: "p7b4", box: "436 147 340 111", xs: "436 523 643 774", ys: "163 178 190 201 212 224 235 246 258", align: "rll", head: 1, mode: "auto", tool: "traps" },
  { id: "p7b5", box: "16 261 567 111", xs: "16 159 280 430 581", ys: "277 292 304 315 326 338 349 360 372", align: "rlll", head: 1, mode: "auto", tool: "search" },
  { id: "p7b6", box: "16 373 560 113", xs: "16 247 278 312 463", ys: "391 406 418 429 440 452 463 474 486", align: "rccl", head: 1, mode: "line", tool: "door", press: true },
  { id: "p7b7", box: "16 486 560 102", xs: "16 116 167 247 368 446", ys: "486 502 513 525 536 547 559 571 583", align: "rllll", head: 1, mode: "line", tool: "door", press: true },
  { id: "p7b8", box: "590 261 186 75", xs: "590 618 774", ys: "277 292 313 324 335", spans: "0 0 1 2, 1 0 1 2", head: 1, mode: "band", joins: "1 0 1" },
  { id: "p7b9", box: "590 336 186 77", xs: "590 644 694 774", ys: "351 367 378 390 401 412", head: 1, mode: "band" },
  { id: "p7b10", box: "590 413 186 66", xs: "590 774", ys: "429 444 456 467 478", align: "c", head: 1, mode: "auto", tool: "encounter" },
  { id: "p7b11", box: "590 479 186 104", xs: "590 774", ys: "494 510 531 542 562 582", head: 1, mode: "line", tool: "door", press: true, joins: "3 0 1" },
  // Page 8
  { id: "p8b0", box: "16 52 539 142", xs: "16 154 273 408 553", ys: "69 85 96 108 119 130 142 162 182 194", align: "rlll", head: 1, mode: "auto", tool: "crossing" },
  { id: "p8b1", box: "16 194 539 121", xs: "16 154 273 408 553", ys: "194 206 217 228 240 251 262 283 303 314", align: "rlll", head: 2, mode: "auto", tool: "crossing" },
  { id: "p8b2", box: "16 319 369 196", xs: "16 49 82 114 149 197 253 292 327 383", ys: "335 351 363 374 386 398 410 421 433 445 456 468 480 492 503 515", align: "ccccccccc", head: 1, mode: "auto", tool: "thiefSkills", own: true },
  { id: "p8b3", box: "16 517 369 77", xs: "16 82 149 197 383", ys: "532 548 560 571 582 593", head: 1, mode: "line", tool: "light", press: true },
  { id: "p8b4", box: "560 57 216 139", xs: "560 640 774", ys: "78 94 114 125 146 184 195", spans: "0 0 1 2", align: "rl", head: 1, mode: "line", tool: "crossing", joins: "1 1 1, 4 1 1, 4 1 2, 4 1 3" },
  { id: "p8b5", box: "560 197 216 118", xs: "560 776", ys: "197 217 228 247 267 287 315", head: 0, mode: "line", tool: "drowning", press: true, joins: "2 0 1, 3 0 1, 4 0 1" },
  { id: "p8b6", box: "390 324 168 192", xs: "390 558", ys: "338 375 422 469 516", head: 0, mode: "line", tool: "running", press: true, joins: "0 0 1, 0 0 2, 0 0 3, 1 0 2, 1 0 3, 1 0 4, 2 0 1, 2 0 2, 2 0 3, 2 0 4, 3 0 1, 3 0 2" },
  { id: "p8b7", box: "560 324 220 186", xs: "560 645 774", ys: "340 356 367 378 390 401 412 451 471 509", spans: "0 0 1 2", align: "rl", head: 1, mode: "line", tool: "crossing", joins: "6 1 1, 6 1 2, 6 1 3, 7 1 1, 8 1 1" },
  { id: "p8b8", box: "389 517 387 55", xs: "389 457 561 652 774", ys: "533 549 560 572", align: "rlcl", head: 1, mode: "auto", tool: "crossing" },
  // Page 9
  { id: "p9b0", box: "16 51 400 198", xs: "16 77 136 194 252 413", ys: "67 102 114 125 136 148 159 170 182 193 204 216 227 238 249", spans: "13 0 1 5", align: "ccccl", head: 1, mode: "line", tool: "partyTravel", joins: "0 4 1" },
  { id: "p9b1", box: "424 51 352 66", xs: "424 471 580 673 774", ys: "67 82 94 105 116", align: "rccl", head: 1, mode: "line", tool: "partyTravel" },
  { id: "p9b2", box: "424 117 352 132", xs: "424 521 582 650 713 774", ys: "132 158 170 181 192 204 215 226 238 249", spans: "8 0 1 5", align: "lcccc", head: 1, mode: "auto", tool: "encounter" },
  { id: "p9b3", box: "578 249 198 54", xs: "578 650 702 737 774", ys: "265 280 292 303", head: 1, mode: "line", tool: "partyCamp" },
  { id: "p9b4", box: "16 250 559 111", xs: "16 573", ys: "265 281 292 304 315 326 338 349 360", head: 1, mode: "line", tool: "nightRest", press: true },
  { id: "p9b5", box: "16 362 559 233", xs: "16 130 189 251 335 372 413 454 496 532 573", ys: "376 389 401 412 424 435 446 458 469 480 492 503 514 526 537 549 560 571 583 594", spans: "0 0 2 1, 0 1 2 1, 0 2 2 1, 0 3 2 1, 0 4 1 5, 0 9 2 1", align: "rccccccccc", head: 2, mode: "auto", tool: "navigation" },
  { id: "p9b6", box: "575 306 203 225", xs: "573 665 774", ys: "326 338 349 361 372 383 395 406 417 424 440 451 458 474 485 492 508 519 526", spans: "0 0 1 2", align: "lc", head: 1, mode: "auto", tool: "searchHex" },
  { id: "p9b7", box: "575 531 203 67", xs: "575 778", ys: "531 556 564 572 580 598", head: 0, mode: "mod" },
  // Page 10
  { id: "p10b0", box: "16 58 430 188", xs: "16 101 179 271 444", ys: "74 90 110 139 169 207 245", head: 1, mode: "auto", tool: "forage", joins: "2 3 1" },
  { id: "p10b1", box: "457 63 323 214", xs: "457 502 590 679 774", ys: "79 95 106 118 129 140 152 163 174 186 197 208 220 231 276", spans: "13 0 1 4", align: "clll", head: 1, mode: "band", multi: true },
  { id: "p10b2", box: "16 247 430 110", xs: "16 106 170 444", ys: "263 279 290 302 313 324 336 356", align: "rcl", head: 1, mode: "mod", tool: "encounter", joins: "6 2 1" },
  { id: "p10b3", box: "16 360 430 100", xs: "16 119 199 281 362 444", ys: "376 392 403 414 426 437 448 460", head: 1, mode: "line", tool: "encounter" },
  { id: "p10b4", box: "455 280 321 100", xs: "455 500 654 774", ys: "295 311 322 334 345 357 368 379", align: "cll", head: 1, mode: "band" },
  { id: "p10b5", box: "455 382 321 78", xs: "455 541 591 654 716 774", ys: "398 414 426 437 448 460", align: "rcccc", head: 1, mode: "cols" },
  { id: "p10b6", box: "455 476 321 118", xs: "455 776", ys: "483 507 519 531 543 567 591", head: 0, mode: "auto" },
  { id: "p10b7", box: "16 463 430 131", xs: "16 119 183 253 320 388 444", ys: "478 514 526 537 548 560 571 582 593", align: "lccccc", head: 1, mode: "cols" },
  // Page 11
  { id: "p11b0", box: "400 60 376 365", xs: "400 448 537 635 697 774", ys: "76 101 113 124 135 147 158 169 181 192 203 215 226 237 249 260 271 283 294 306 317 328 340 351 362 374 385 396", align: "cllll", head: 1, mode: "band", tool: "weather", multi: true },
  { id: "p11b1", box: "16 60 378 364", xs: "16 36 80 391", ys: "76 91 130 168 197 209 220 249 288 326 346 385 423", spans: "0 0 1 2, 1 0 3 1, 4 0 6 1, 10 0 2 1", align: "cll", head: 1, mode: "line", tool: "condition", press: true, joins: "6 2 2, 7 2 1, 8 2 2, 11 2 2" },
  { id: "p11b2", box: "16 426 760 156", xs: "16 84 216 479 774", ys: "441 457 486 507 518 530 541 561 581", head: 1, mode: "line", tool: "condition", press: true },
  { id: "p11b3", box: "400 404 376 21", xs: "400 776", ys: "404 414 425", head: 0, mode: "line" },
  // Page 12
  { id: "p12b0", box: "16 57 508 288", xs: "16 90 119 149 173 200 227 256 282 306 329 354 375 395 434 456 482 522", ys: "73 98 117 128 140 151 162 174 185 196 208 219 230 242 253 265 276 287 299 310 321 333 344", spans: "0 0 2 1, 0 1 1 3, 0 4 1 3, 0 7 1 4, 0 11 1 2, 0 13 2 1, 0 14 2 1, 0 15 2 1, 0 16 2 1", align: "rcccccccccccccccr", head: 2, mode: "line", tool: "vehicleSheet", press: true },
  { id: "p12b1", box: "16 348 362 116", xs: "16 53 105 146 186 238 375", ys: "364 390 401 413 424 435 447 458", align: "clllll", head: 1, mode: "band", tool: "wind" },
  { id: "p12b2", box: "385 348 139 134", xs: "385 421 522", ys: "364 380 391 403 414 425 437 448 459 471 482", align: "cl", head: 1, mode: "band", tool: "wind" },
  { id: "p12b3", box: "16 480 362 104", xs: "16 115 178 248 314 375", ys: "496 522 533 545 556 567 579", align: "rcccc", head: 1, mode: "line", tool: "vesselTravel" },
  { id: "p12b4", box: "548 58 228 200", xs: "548 776", ys: "58 258", head: 0, mode: "line", tool: "vesselTravel", press: true, art: true },
  { id: "p12b5", box: "548 259 228 226", xs: "548 776", ys: "259 485", head: 0, mode: "line", tool: "vesselTravel", press: true, art: true },
  { id: "p12b6", box: "386 490 389 90", xs: "386 775", ys: "490 515 535 555 580", head: 0, mode: "line", tool: "vesselTravel", press: true, joins: "1 0 1, 2 0 1" },
  // Page 13
  { id: "p13b0", box: "14 57 137 184", xs: "14 151", ys: "57 241", head: 0, mode: "line", tool: "vesselTravel", press: true, art: true },
  { id: "p13b1", box: "155 57 167 184", xs: "155 322", ys: "57 241", head: 0, mode: "line", tool: "vesselTravel", press: true, art: true },
  { id: "p13b2", box: "342 57 185 185", xs: "342 527", ys: "57 242", head: 0, mode: "line", tool: "vesselTravel", press: true, art: true },
  { id: "p13b3", box: "534 57 242 144", xs: "534 624 674 724 774", ys: "73 98 110 121 132 144 155 166 178 189 200", align: "rccc", head: 1, mode: "line" },
  { id: "p13b4", box: "16 243 508 100", xs: "16 141 239 333 428 522", ys: "259 274 286 297 308 320 331 342", head: 1, mode: "line", tool: "encounter" },
  { id: "p13b5", box: "16 347 128 250", xs: "16 85 142", ys: "362 388 400 411 422 434 445 456 468 479 490 502 513 524 536 547 558 570 596", spans: "17 0 1 2", align: "cc", head: 1, mode: "line", tool: "vehicleSheet", press: true, joins: "0 0 1" },
  { id: "p13b6", box: "150 347 430 108", xs: "150 255 302 374 445 513 577", ys: "362 398 410 421 432 444 455", align: "lccccc", head: 1, mode: "cols" },
  { id: "p13b7", box: "587 347 189 144", xs: "587 668 774", ys: "362 378 391 403 416 428 441 453 466 478 491", align: "cl", head: 1, mode: "auto" },
  { id: "p13b8", box: "150 457 338 78", xs: "150 240 292 366 423 485", ys: "473 489 500 511 523 534", align: "lcccc", head: 1, mode: "cols" },
  { id: "p13b9", box: "587 494 189 100", xs: "587 690 774", ys: "510 526 537 548 560 571 582 594", head: 1, mode: "auto" },
  { id: "p13b10", box: "534 208 242 125", xs: "534 776", ys: "208 333", head: 0, mode: "line", art: true },
  { id: "p13b11", box: "151 541 336 55", xs: "151 487", ys: "541 557 567 578 596", head: 0, mode: "line" },
  { id: "p13b12", box: "492 460 87 135", xs: "492 579", ys: "460 595", head: 0, mode: "line", joins: "0 0 4, 0 0 8, 0 0 11" },
  // Page 14
  { id: "p14b0", box: "16 58 188 88", xs: "16 64 130 201", ys: "74 100 111 122 134 145", align: "ccc", head: 1, mode: "line", tool: "armies" },
  { id: "p14b1", box: "209 58 212 88", xs: "209 294 366 419", ys: "74 100 111 122 134 145", head: 1, mode: "line", tool: "armies" },
  { id: "p14b2", box: "16 146 211 100", xs: "16 155 226", ys: "161 177 188 200 211 222 234 245", align: "rl", head: 1, mode: "line", tool: "armies" },
  { id: "p14b3", box: "16 249 211 76", xs: "16 227", ys: "254 264 283 302 325", head: 0, mode: "line", tool: "battle", press: true, joins: "2 0 1, 3 0 1" },
  { id: "p14b4", box: "426 58 350 82", xs: "426 505 590 676 774", ys: "74 90 105 117 128 139", spans: "0 0 2 1, 0 1 1 3", head: 2, mode: "line", tool: "battle", press: true },
  { id: "p14b5", box: "233 145 186 89", xs: "233 341 417", ys: "161 177 188 200 211 222 233", align: "lc", head: 1, mode: "line", tool: "armies" },
  { id: "p14b6", box: "16 328 163 88", xs: "16 108 177", ys: "344 359 371 382 393 405 416", align: "cl", head: 1, mode: "band", tool: "battle" },
  { id: "p14b7", box: "233 241 186 84", xs: "233 296 356 416", ys: "257 274 290 308 324", align: "ccc", head: 0, mode: "line", tool: "battle", press: true },
  { id: "p14b8", box: "16 420 403 183", xs: "16 298 417", ys: "435 451 463 484 495 506 518 529 540 552 564 575 586 598", spans: "1 0 1 2, 9 0 1 2", align: "lc", head: 1, mode: "mod", tool: "battle", joins: "2 1 1" },
  { id: "p14b9", box: "426 144 350 82", xs: "426 505 590 676 774", ys: "160 176 191 203 214 225", spans: "0 0 2 1, 0 1 1 3", head: 2, mode: "line", tool: "battle", press: true },
  { id: "p14b10", box: "426 229 350 87", xs: "426 487 585 660 774", ys: "245 261 277 288 299 311", spans: "0 0 2 1, 0 1 1 3", head: 2, mode: "line", tool: "battle", press: true },
  { id: "p14b11", box: "426 420 350 88", xs: "426 564 673 774", ys: "435 451 462 474 485 496 508", head: 1, mode: "line", tool: "pillage", press: true },
  { id: "p14b12", box: "426 318 350 89", xs: "426 537 642 774", ys: "334 350 361 372 384 395 406", head: 1, mode: "auto", tool: "pillage" },
  { id: "p14b13", box: "186 328 232 77", xs: "186 296 417", ys: "344 359 371 382 393 405", head: 1, mode: "auto", tool: "battle" },
  { id: "p14b14", box: "426 510 350 78", xs: "426 673 774", ys: "526 542 553 564 576 587", align: "lc", head: 1, mode: "mod", tool: "battle" },
  // Page 15
  { id: "p15b0", box: "16 65 370 466", xs: "16 337 384", ys: "81 97 109 120 132 143 154 166 177 189 200 212 223 234 246 258 269 281 293 304 315 327 338 349 361 373 384 395 407 418 430 441 452 464 476 487 507 519 530", spans: "1 0 1 2, 8 0 1 2, 13 0 1 2, 16 0 1 2, 23 0 1 2, 32 0 1 2", align: "lc", head: 1, mode: "mod", tool: "recon" },
  { id: "p15b1", box: "394 65 166 89", xs: "394 480 557", ys: "81 97 108 119 131 142 153", align: "cc", head: 1, mode: "band", tool: "recon" },
  { id: "p15b2", box: "18 541 376 39", xs: "18 394", ys: "541 580", head: 0, mode: "line" },
  { id: "p15b3", box: "394 160 382 316", xs: "394 456 558 660 774", ys: "176 192 214 297 371 437 475", spans: "0 1 1 3", align: "lccc", head: 2, mode: "line", broken: true, joins: "1 0 1, 2 1 5, 2 2 5, 2 3 5, 3 2 5, 3 3 5, 4 1 1, 4 3 5, 5 1 1, 5 2 1" },
  { id: "p15b4", box: "567 65 209 88", xs: "567 672 774", ys: "81 107 118 129 141 152", align: "lc", head: 1, mode: "line", tool: "recon" },
  { id: "p15b5", box: "396 483 384 97", xs: "396 780", ys: "483 580", head: 0, mode: "line", joins: "0 0 3, 0 0 5, 0 0 6" },
  // Page 16
  { id: "p16b0", box: "208 56 568 276", xs: "208 347 534 774", ys: "72 90 121 152 193 233 264 287 309 331", head: 1, mode: "any", joins: "1 0 1, 1 0 2, 1 1 2, 2 0 2, 3 0 1, 3 2 2, 4 0 1, 4 0 2, 4 1 1, 6 0 1, 8 2 1" },
  { id: "p16b1", box: "416 336 360 258", xs: "416 479 499 519 543 564 585 606 628 649 670 691 712 733 752 774", ys: "352 367 412 423 435 446 457 469 480 491 503 514 526 537 548 560 571 582 594", spans: "0 0 2 1, 0 1 1 14", align: "lcccccccccccccc", head: 2, mode: "line", tool: "siege", press: true, joins: "0 0 2" },
  { id: "p16b2", box: "16 426 393 170", xs: "16 102 171 237 289 344 407", ys: "442 466 477 489 500 511 523 534 545 557 568", align: "lccccc", head: 1, mode: "auto", tool: "siege", joins: "0 1 1" },
  { id: "p16b3", box: "208 336 201 87", xs: "208 359 407", ys: "352 377 389 400 411 423", align: "lc", head: 1, mode: "line", tool: "siege" },
  { id: "p16b4", box: "16 234 186 190", xs: "16 138 200", ys: "250 265 277 288 299 311 322 333 345 356 367 379 390 401 413 424", align: "lc", head: 1, mode: "line", tool: "siege", press: true },
  { id: "p16b5", box: "16 147 186 85", xs: "16 200", ys: "163 175 186 198 209 220 231", align: "c", head: 1, mode: "line", tool: "siege" },
  { id: "p16b6", box: "16 56 186 89", xs: "16 102 200", ys: "72 88 99 110 122 133 144", align: "cc", head: 1, mode: "band" },
  { id: "p16b7", box: "16 572 393 22", xs: "16 409", ys: "572 594", head: 0, mode: "line" },
  // Page 17
  { id: "p17b0", box: "16 55 408 100", xs: "16 88 144 199 255 311 366 422", ys: "71 87 98 110 121 132 144 155", align: "lcccccc", head: 1, mode: "line", tool: "shop", press: true },
  { id: "p17b1", box: "436 55 340 110", xs: "436 553 692 774", ys: "71 97 108 120 131 142 154 164", spans: "6 0 1 3", align: "rlc", head: 1, mode: "auto", tool: "townEncounter" },
  { id: "p17b2", box: "16 182 314 121", xs: "16 72 165 261 327", ys: "198 224 235 246 258 269 280 292 302", spans: "7 0 1 4", align: "cccc", head: 1, mode: "line", tool: "guildhouse", press: true },
  { id: "p17b3", box: "16 308 314 146", xs: "16 175 327", ys: "325 340 352 363 374 386 397 408 420 431 442 454", head: 1, mode: "line", tool: "guildhouse", press: true },
  { id: "p17b4", box: "16 502 314 85", xs: "16 114 327", ys: "519 534 546 557 586", head: 1, mode: "line", tool: "guildhouse", press: true },
  { id: "p17b5", box: "337 182 439 84", xs: "337 428 585 774", ys: "198 214 243 254 265", spans: "3 0 1 3", align: "rll", head: 1, mode: "line", tool: "partyCity", press: true, broken: true },
  { id: "p17b6", box: "337 273 439 314", xs: "337 471 513 557 598 646 688 732 774", ys: "289 305 316 328 339 350 362 373 386 398 409 420 432 443 454 466 477 488 500 511 522 534 545 556 568 586", spans: "24 0 1 8", align: "lccccccc", head: 1, mode: "line", tool: "recruit", press: true, again: "7" },
  { id: "p17b7", box: "16 157 408 22", xs: "16 424", ys: "157 168 179", head: 0, mode: "line" },
  { id: "p17b8", box: "16 457 314 40", xs: "16 330", ys: "457 477 497", head: 0, mode: "line", joins: "0 0 1" },
  // Page 18
  { id: "p18b0", box: "16 52 589 88", xs: "16 134 193 253 312 372 432 491 602", ys: "68 83 95 106 117 129 140", align: "lccccccc", head: 1, mode: "line", tool: "recruit", press: true },
  { id: "p18b1", box: "16 142 440 134", xs: "16 71 134 212 288 361 403 453", ys: "157 173 185 196 207 219 230 241 253 264 275", spans: "9 0 1 7", align: "ccccccc", head: 1, mode: "pair" },
  { id: "p18b2", box: "464 142 141 110", xs: "464 491 603", ys: "157 183 195 206 217 229 240 251", spans: "0 0 1 2", align: "cc", head: 1, mode: "line", tool: "recruit", press: true },
  { id: "p18b3", box: "16 277 317 112", xs: "16 83 124 166 207 248 289 330", ys: "293 309 320 331 343 354 365 377 388", align: "rcccccc", head: 1, mode: "line", tool: "recruit", press: true },
  { id: "p18b4", box: "16 389 277 112", xs: "16 81 290", ys: "405 421 432 443 455 466 477 489 500", align: "rl", head: 1, mode: "line" },
  { id: "p18b5", box: "464 253 141 81", xs: "464 538 603", ys: "269 284 296 308 321 334", align: "cc", head: 1, mode: "band" },
  { id: "p18b6", box: "338 277 118 109", xs: "338 380 453", ys: "303 329 340 351 363 374 385", align: "cc", head: 1, mode: "band", tool: "hiring" },
  { id: "p18b7", box: "299 389 206 84", xs: "299 368 502", ys: "405 421 432 452 472", head: 1, mode: "mod", tool: "recruit", joins: "2 1 1, 3 1 1" },
  { id: "p18b8", box: "16 501 206 93", xs: "16 141 220", ys: "517 532 544 564 593", head: 1, mode: "mod", tool: "hiring", joins: "3 0 1" },
  { id: "p18b9", box: "229 501 276 64", xs: "229 307 372 437 502", ys: "517 542 554 565", align: "cccc", head: 1, mode: "mod", tool: "hiring", figures: "head" },
  { id: "p18b10", box: "618 56 158 182", xs: "618 776", ys: "71 91 102 113 124 134 145 156 185 216 238", head: 0, mode: "mod", tool: "loyalty", joins: "0 0 1, 7 0 1, 7 0 2, 8 0 1, 8 0 2" },
  { id: "p18b11", box: "618 238 158 100", xs: "617 692 774", ys: "239 255 281 292 303 315 326 337", spans: "0 0 1 2", align: "cc", head: 2, mode: "band", tool: "loyalty", holds: "3 5" }, // RR 166
  { id: "p18b12", box: "513 406 132 188", xs: "513 645", ys: "420 449 477 506 526 555 584", head: 0, mode: "mod", tool: "loyalty", joins: "0 0 1, 0 0 2, 1 0 1, 1 0 2, 2 0 1, 2 0 2, 4 0 1, 4 0 2, 5 0 1" },
  { id: "p18b13", box: "644 406 132 188", xs: "644 718 774", ys: "411 426 442 454 465 476 594", spans: "0 0 1 2, 5 0 1 2", align: "cl", head: 2, mode: "band", tool: "obedience", joins: "5 0 1, 5 0 3, 5 0 6", opens: "5 0 9" },
  { id: "p18b14", box: "513 349 262 50", xs: "513 775", ys: "349 399", head: 0, mode: "line", tool: "recruit", press: true },
  // Page 19
  { id: "p19b0", box: "16 54 270 99", xs: "16 68 159 284", ys: "70 96 107 118 130 141 152", align: "ccc", head: 1, mode: "band", tool: "reaction", holds: "2 4" }, // RR 286
  { id: "p19b1", box: "292 54 149 89", xs: "292 345 439", ys: "70 86 97 108 120 131 142", align: "cc", head: 1, mode: "line", tool: "influence" },
  { id: "p19b2", box: "16 154 270 224", xs: "16 48 159 284", ys: "169 185 196 208 219 230 242 253 264 276 287 298 310 321 333 344 355 367 378", spans: "0 0 1 2, 2 0 3 1, 5 0 5 1, 10 0 8 1", align: "clc", head: 1, mode: "mod", tool: "influence" },
  { id: "p19b3", box: "569 54 207 82", xs: "569 622 676 729 774", ys: "70 86 101 113 124 135", spans: "0 0 2 1, 0 1 1 3, 4 0 1 4", align: "cccc", head: 2, mode: "mod", tool: "influence", figures: "head" },
  { id: "p19b4", box: "569 136 207 264", xs: "569 607 676 774", ys: "152 167 179 190 202 213 224 236 247 258 270 281 292 304 315 326 338 349 360 372 383 394", spans: "0 0 1 2, 1 0 9 1, 10 0 3 1, 13 0 8 1", align: "clc", head: 1, mode: "mod", tool: "influence" },
  { id: "p19b5", box: "292 144 271 235", xs: "292 325 512 560", ys: "158 174 185 196 208 219 230 242 253 264 276 287 298 310 321 333 344 355 367 378", spans: "0 0 1 2, 1 0 2 1, 4 0 7 1, 11 0 8 1", align: "clc", head: 1, mode: "mod", tool: "influence" },
  { id: "p19b6", box: "16 379 328 220", xs: "16 260 342", ys: "395 411 423 435 446 458 470 482 494 506 517 529 541 553 564 576 588 599", align: "lc", head: 1, mode: "mod", tool: "domainMonth" },
  { id: "p19b7", box: "446 54 116 82", xs: "446 478 560", ys: "70 86 97 108 120 131", spans: "0 0 1 2", align: "cc", head: 1, mode: "line" },
  { id: "p19b8", box: "352 379 212 87", xs: "352 438 560", ys: "395 410 421 432 443 454 465", align: "cc", head: 1, mode: "band", tool: "domainMonth", holds: "1 5" }, // RR 348
  { id: "p19b9", box: "352 469 212 130", xs: "352 438 560", ys: "484 500 511 522 533 544 555 566 577 588 599", align: "cc", head: 1, mode: "line", tool: "domainSheet", press: true },
  { id: "p19b10", box: "569 412 207 188", xs: "569 696 774", ys: "428 454 465 477 488 499 511 522 533 554 565 576 588 599", align: "lc", head: 1, mode: "mod", tool: "domainMonth", joins: "8 0 1" },
  // Page 20
  { id: "p20b0", box: "16 58 760 134", xs: "16 197 423 697 774", ys: "74 90 101 112 124 135 146 158 169 180 191", spans: "9 0 1 4", align: "rllc", head: 1, mode: "line", tool: "identify", press: true },
  { id: "p20b1", box: "16 200 349 258", xs: "16 273 362", ys: "216 232 243 255 266 277 289 300 311 323 334 346 357 368 380 391 402 414 425 436 448 458", spans: "20 0 1 2", align: "lr", head: 1, mode: "line", tool: "magicServices", press: true },
  { id: "p20b2", box: "375 200 401 187", xs: "375 446 492 539 586 633 680 727 774", ys: "216 232 243 255 266 277 289 300 311 323 334 346 357 368 387", spans: "13 0 1 8", align: "rccccccc", head: 1, mode: "line", tool: "magicServices", press: true },
  { id: "p20b3", box: "375 392 401 66", xs: "375 431 500 570 638 708 774", ys: "408 424 435 447 458", align: "cccccc", head: 1, mode: "line", tool: "magicServices", press: true },
  { id: "p20b4", box: "375 466 401 130", xs: "375 475 521 570 620 673 721 774", ys: "482 498 509 520 532 543 554 566", align: "lcccccc", head: 1, mode: "line", tool: "magicItems", press: true },
  { id: "p20b5", box: "16 466 348 123", xs: "16 110 152 190 233 277 320 362", ys: "482 498 509 520 532 543 554 566 577 588", align: "rcccccc", head: 1, mode: "line", tool: "magicItems", press: true },
  { id: "p20b6", box: "375 570 401 22", xs: "375 776", ys: "570 592", head: 0, mode: "line" },
  // Page 21
  { id: "p21b0", box: "447 58 329 198", xs: "447 703 774", ys: "74 90 101 112 124 135 146 158 169 189 201 212 223 235 255", align: "lc", head: 1, mode: "mod", tool: "venture" },
  { id: "p21b1", box: "16 58 424 128", xs: "16 57 106 156 218 295 372 437", ys: "74 107 118 130 141 152 164 175 186", spans: "7 0 1 7", align: "ccccccc", head: 1, mode: "line", tool: "market", press: true },
  { id: "p21b2", box: "17 194 191 90", xs: "17 208", ys: "194 208 228 239 258 269 284", head: 0, mode: "line", tool: "venture", press: true, joins: "1 0 1" },
  { id: "p21b3", box: "210 194 228 106", xs: "210 438", ys: "194 243 254 265 285 300", head: 0, mode: "line", tool: "venture", press: true, joins: "3 0 1" },
  { id: "p21b4", box: "16 293 424 97", xs: "16 114 222 330 437", ys: "307 333 344 355 367 378 389", align: "cccc", head: 1, mode: "band", multi: true, holds: "1 5" }, // RR 376, 379
  { id: "p21b5", box: "18 400 181 126", xs: "18 199", ys: "400 413 433 453 472 492 526", head: 0, mode: "line", joins: "1 0 1, 2 0 1, 3 0 1, 4 0 1" },
  { id: "p21b6", box: "201 400 187 126", xs: "201 388", ys: "400 413 424 444 463 483 526", head: 0, mode: "line", tool: "venture", press: true },
  { id: "p21b7", box: "16 528 208 66", xs: "16 80 152 221", ys: "544 560 571 582 593", align: "ccc", head: 1, mode: "line", tool: "venture", press: true },
  { id: "p21b8", box: "231 533 158 61", xs: "231 389", ys: "533 553 564 594", head: 0, mode: "line", tool: "venture", press: true, joins: "2 0 1" },
  { id: "p21b9", box: "447 297 329 99", xs: "447 558 673 774", ys: "313 328 340 351 362 374 385 396", spans: "6 0 1 3", align: "ccc", head: 1, mode: "line", tool: "venture", press: true },
  { id: "p21b10", box: "398 404 378 190", xs: "398 518 578 642 714 774", ys: "420 436 447 458 470 481 492 504 515 526 538 549 560 572 583 593", spans: "14 0 1 5", align: "rcccc", head: 1, mode: "line", tool: "venture", press: true },
  { id: "p21b11", box: "447 259 329 36", xs: "447 776", ys: "259 295", head: 0, mode: "line", tool: "venture", press: true, art: true },
  // Page 22
  { id: "p22b0", box: "16 57 760 392", xs: "16 152 246 313 380 446 512 577 642 708 774", ys: "73 88 100 111 122 134 145 156 168 179 190 202 213 224 236 247 259 270 281 293 304 316 327 339 350 361 373 384 395 407 418 429 448", spans: "31 0 1 10", align: "lccccccccc", head: 1, mode: "line", tool: "merchandise", press: true, again: "20" },
  { id: "p22b1", box: "16 458 188 106", xs: "16 204", ys: "458 564", head: 0, mode: "line", tool: "venture", press: true },
  { id: "p22b2", box: "207 457 245 137", xs: "207 452", ys: "457 594", head: 0, mode: "line", tool: "venture", press: true },
  { id: "p22b3", box: "451 457 325 137", xs: "451 776", ys: "459 483 507 531 555 579", head: 0, mode: "line", tool: "venture", press: true, joins: "4 0 1" },
  // Page 23
  { id: "p23b0", box: "16 53 490 133", xs: "16 104 504", ys: "68 84 96 107 118 130 141 152 164 175 185", spans: "9 0 1 2", head: 1, mode: "auto" },
  { id: "p23b1", box: "512 53 264 259", xs: "512 738 774", ys: "69 85 96 107 119 130 141 153 164 175 187 198 209 221 232 243 255 266 277 289 300 311", align: "lc", head: 1, mode: "price" },
  { id: "p23b2", box: "16 187 177 111", xs: "16 140 191", ys: "202 218 230 241 252 264 275 286 298", head: 1, mode: "price" },
  { id: "p23b3", box: "198 187 308 113", xs: "198 247 504", ys: "202 218 239 259 279 300", align: "cl", head: 1, mode: "band" },
  { id: "p23b4", box: "16 300 490 294", xs: "16 52 451 504", ys: "315 340 351 362 374 385 396 408 419 430 442 453 464 476 487 498 519 539 550 562 573 593", align: "clc", head: 1, mode: "band", joins: "15 1 1, 16 1 1, 20 1 1" },
  { id: "p23b5", box: "512 312 264 282", xs: "512 738 774", ys: "328 344 355 367 378 389 401 412 423 435 446 457 469 480 491 503 514 526 537 548 560 571 582 593", align: "lc", head: 1, mode: "price" },
  // Page 24
  { id: "p24b0", box: "16 56 760 15", xs: "16 776", ys: "56 71", head: 0, mode: "menu" },
  { id: "p24b1", box: "16 72 353 154", xs: "16 72 369", ys: "73 89 100 112 123 134 146 157 168 180 191 203 214 226", align: "cl", head: 1, mode: "band" },
  { id: "p24b2", box: "367 72 409 154", xs: "367 774", ys: "73 89 100 112 123 134 146 157 168 180 191 203 214 226", head: 1, mode: "band" },
  { id: "p24b3", box: "16 232 353 156", xs: "16 72 369", ys: "235 251 262 274 285 296 308 319 330 342 353 365 376 388", align: "cl", head: 1, mode: "band" },
  { id: "p24b4", box: "367 232 409 156", xs: "367 774", ys: "235 251 262 274 285 296 308 319 330 342 353 365 376 388", head: 1, mode: "band" },
  { id: "p24b5", box: "16 394 353 156", xs: "16 72 369", ys: "397 413 424 436 447 458 470 481 492 504 515 527 538 550", align: "cl", head: 1, mode: "band" },
  { id: "p24b6", box: "367 394 409 156", xs: "367 774", ys: "397 413 424 436 447 458 470 481 492 504 515 527 538 550", head: 1, mode: "band" },
];

/**
 * @param {string} text
 * @returns {number[]}
 */
const points = (text) => text.split(" ").map(Number);

/** @type {readonly Block[]} */
export const BLOCKS = Object.freeze(MAP.map(({ box, xs, ys, spans, joins, opens, again, holds, ...block }) => ({
  ...block,
  box: points(box),
  xs: points(xs),
  ys: points(ys),
  ...(spans === undefined ? {} : { spans: spans.split(", ").map(points) }),
  ...(joins === undefined ? {} : { joins: joins.split(", ").map(points) }),
  ...(opens === undefined ? {} : { opens: opens.split(", ").map(points) }),
  ...(again === undefined ? {} : { again: points(again) }),
  ...(holds === undefined ? {} : { holds: points(holds) }),
})));

/** @type {ReadonlyMap<string, Block>} */
const BY_ID = new Map(BLOCKS.map((block) => [block.id, block]));

/**
 * The page a block stands on.
 * @param {Block} block
 * @returns {number}
 */
export const pageOf = (block) => Number(block.id.slice(1, block.id.indexOf("b")));

/**
 * The number a reader finds a page by: the inserts count from the page after the cover.
 * @param {number} page its place in the file
 */
export const folioOf = (page) => page - 1;

/**
 * @param {string} id
 * @returns {Block | null}
 */
export const blockOf = (id) => BY_ID.get(id) ?? null;

/**
 * The blocks of one page, in the map's order.
 * @param {number} page
 * @returns {Block[]}
 */
export const blocksOn = (page) => BLOCKS.filter((block) => pageOf(block) === page);

/** @typedef {{block: Block, row: number, col: number}} Spot a cell of a block, lines and columns counted from 0, headings included */

/**
 * A spot's key, as a saved change is kept under it.
 * @param {Spot} spot
 * @returns {string}
 */
export const spotKey = ({ block, row, col }) => `${block.id}.${row}.${col}`;

/**
 * The spot a key names, or null.
 * @param {string} key
 * @returns {Spot | null}
 */
export function spotOf(key) {
  const { id = "", row, col } = /^(?<id>[^.]+)\.(?<row>-?\d+)\.(?<col>\d+)$/u.exec(key)?.groups ?? {};
  const block = blockOf(id);
  return block ? { block, row: Number(row), col: Number(col) } : null;
}

/**
 * @param {Block} block
 * @returns {boolean} whether it is a diagram with no tool behind it, which holds no line to post
 */
export const isPicture = ({ art, tool }) => art === true && tool === undefined;

/** A press above a block's first line: its printed title. */
export const TITLE_ROW = -1;

/** What an action of the round leaves on whoever takes it, by its line. */
export const ACTION_CONDITIONS = Object.freeze(/** @type {Record<number, string>} */ ({ 2: "charging", 7: STATUS_RUNNING, 9: "retreating", 16: "withdrawing", 20: "defending" }));

/**
 * Whether a spot is the title or a heading line of its block.
 * @param {Spot} spot
 * @returns {boolean}
 */
export const isHeading = ({ block, row }) => row < block.head;

/**
 * Whether a press is on one cell of a block, and not on its whole line.
 * @param {Block} block
 * @returns {boolean}
 */
export const byCell = ({ mode, multi, figures, tiles }) => ["auto", "cols", "pair", "any"].includes(mode) || multi === true || figures !== undefined || tiles === true;
