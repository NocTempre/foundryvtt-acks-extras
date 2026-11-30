/**
 * The printed figures of the attribute-generation procedure and of the
 * starting-template roll, read off the reader's own page and never shipped.
 * What they mean lives in the classes feature's `chargen-values.mjs`.
 *
 * Every figure is the capture of a pattern whose surrounding words are the
 * anchor, so a reading that does not land costs its own key and nothing beside
 * it; the consumers treat any gap as no rule. Each group of the standard method
 * is read by its pool, the number of attributes it claims (a number word, or the
 * position of the last attribute it names) and the floor under it. The last
 * group names no count: it is every attribute the others leave.
 */

/**
 * The standard method (RR 14): three groups, the first two with a floor.
 *
 * `lastSlotN` is the position of the last attribute group N claims, which the
 * consumer turns into a count by subtracting the attributes before it.
 */
const STANDARD_METHOD = Object.freeze({
  shape: "proseValues",
  book: "rr",
  printedPage: 14,
  locate: "determined by rolling randomly",
  values: [
    { key: "pool1", findRe: "roll (\\d+d\\d+);", group: 1, take: "dice" },
    { key: "count1", findRe: "pick (\\w+) attribute and roll", group: 1, take: "wordInt" },
    { key: "floor1", findRe: "less than (\\d+), increase", group: 1, take: "int" },
    { key: "pool2", findRe: "roll (\\d+d\\d+) for each;", group: 1, take: "dice" },
    { key: "lastSlot2", findRe: "pick [^;.]*\\b(first|second|third|fourth|fifth|sixth) attribute and roll", group: 1, take: "ordinalWord" },
    { key: "floor2", findRe: "less than (\\d+), increase", group: 1, take: "int", occurrence: 2 },
    { key: "pool3", findRe: "roll (\\d+d\\d+) for each of the", group: 1, take: "dice" },
  ],
});

/**
 * The Judges Journal's one-pool options (JJ 387), in the order the page lists
 * them. Each is a row of two values, `nameN` (the heading's own word) and
 * `poolN` (the pool it rolls for every attribute); the recipe names neither the
 * options nor how many the page offers beyond the slots read here, and the
 * consumer's keys are the ordinals (`chargen-values.mjs`).
 */
const VARIANT_ANCHOR = "generating ([a-z ]+?) characters the players roll";
const variantRow = (n) => [
  { key: `name${n}`, findRe: VARIANT_ANCHOR, group: 1, take: "printed", occurrence: n },
  { key: `pool${n}`, findRe: `${VARIANT_ANCHOR} (\\d+d\\d+)`, group: 2, take: "dice", occurrence: n },
];
const VARIANT_POOLS = Object.freeze({
  shape: "proseValues",
  book: "jj",
  printedPage: 387,
  locate: "attribute generation methods",
  values: [1, 2, 3].flatMap(variantRow),
});

/** The die a class's starting-template table is rolled with (RR 13). */
const TEMPLATE_DIE = Object.freeze({
  shape: "proseValues",
  book: "rr",
  printedPage: 13,
  locate: "to determine your character’s starting template",
  values: [{ key: "die", findRe: "and roll (\\d+d\\d+) on the table", group: 1, take: "dice" }],
});

/** The `chargen` document: the standard method, the variants and the template die. */
export const CHARGEN_TABLES = Object.freeze({
  source: { book: "ACKS II Revised Rulebook; ACKS II Judges Journal", pages: "RR 13-14; JJ 387" },
  tables: { standard: STANDARD_METHOD, variants: VARIANT_POOLS, templateDie: TEMPLATE_DIE },
});
