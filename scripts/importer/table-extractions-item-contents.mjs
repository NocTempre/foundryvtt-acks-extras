// @ts-check
/**
 * Where a magic-item row of the Judges Journal or the Treasure Tome prints what
 * a scroll or a map holds, by raw table and row in the page's order. A place is
 * an index over the tokens of the stored cell (`hoardTokenRuns`,
 * `transforms/hoard-cells.mjs`), so the entries ship no figure of the page.
 * `n` is how many tokens the cell has and `noun` the span that names the item
 * (`plural` where its last letter only makes it many);
 * `levels` a scroll's spell levels, `ritual` the level of its ritual spell, or
 * true where the page names none; `types` the span of the treasure types a map leads to and
 * `times` how many of each; `count` how many items the row gives. A scroll
 * language marked `notArcane` is thrown again for an arcane scroll, and a clue's
 * `mask` is the list that says how it is hidden. `check-magic-item-tables.mjs`
 * holds every printing to them.
 */
const NOUN = { from: 0, to: 2 };

const levels = { noun: NOUN, levels: 2, n: 4 };
const ritual = { noun: NOUN, ritual: 2, n: 6 };
const rituals = { noun: NOUN, plural: true, count: 2, ritual: 3, n: 7 };
const map = { noun: NOUN, types: { from: 4, to: 5 }, n: 5 };
const mapOfTwo = { noun: NOUN, types: { from: 4, to: 6 }, n: 6 };
const maps = { noun: NOUN, plural: true, count: 2, times: 5, types: { from: 8, to: 9 }, n: 9 };
const coded = { mask: "clueCode" };
const clues = { b2: coded, b3: coded, b4: coded, b5: { mask: "clueConcealment" } };
const languages = { b3: { notArcane: true } };

/**
 * The same places for each row from `b<from>` to `b<to>`.
 * @param {{from: number, to: number}} span
 * @param {object} places
 * @returns {Record<string, object>}
 */
const rows = ({ from, to }, places) => Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => [`b${from + i}`, places]));

/** `{rawTable: {row: places}}`. */
export const CONTENT_SPANS = {
  scrollsRaw: rows({ from: 3, to: 13 }, levels),
  scrollsMoreRaw: { ...rows({ from: 0, to: 5 }, levels), b6: { noun: NOUN, ritual: true, n: 3 }, ...rows({ from: 7, to: 12 }, map) },
  heroicCommonRaw: { ...rows({ from: 28, to: 29 }, levels), b30: map },
  heroicUncommonMoreRaw: { ...rows({ from: 11, to: 18 }, levels), b20: map },
  heroicRareMoreRaw: { ...rows({ from: 16, to: 22 }, levels), ...rows({ from: 35, to: 37 }, map), b38: mapOfTwo },
  heroicVeryRareMoreRaw: { ...rows({ from: 3, to: 4 }, ritual), b5: rituals, b10: map, b11: mapOfTwo },
  heroicLegendaryRaw: { b36: ritual, ...rows({ from: 37, to: 38 }, rituals), ...rows({ from: 47, to: 48 }, maps) },
  scrollLanguagesRaw: languages,
  clueSpecificsRaw: clues,
  tomeScrolls1Raw: { ...rows({ from: 1, to: 2 }, levels), b3: map },
  tomeScrolls2Raw: { ...rows({ from: 5, to: 12 }, levels), b13: map },
  tomeScrolls3Raw: { ...rows({ from: 1, to: 7 }, levels), ...rows({ from: 8, to: 10 }, map) },
  tomeScrolls4Raw: { ...rows({ from: 1, to: 2 }, { ...ritual, ritual: 3 }), b3: mapOfTwo, b4: map, b5: mapOfTwo },
  tomeScrolls5Raw: { b0: { ...ritual, ritual: 3 }, ...rows({ from: 1, to: 3 }, { ...rituals, ritual: 4 }), b4: { noun: NOUN, times: 2, types: { from: 6, to: 7 }, n: 7 }, b5: { ...maps, types: { from: 9, to: 10 }, n: 10 } },
  tomeScrollLanguagesRaw: languages,
  tomeClueSpecificsRaw: clues,
};
