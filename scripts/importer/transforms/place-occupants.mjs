// @ts-check
/**
 * Stage 2 transform: who stands in a keyed place, from its executed node and
 * the `occupantRefs` its row states: by an occupant's printed index, the
 * cookbook id of the creature it is, or null for one made from its own line. It
 * opens no book, matches no word and links nothing by name. A place whose prose
 * counts its creatures states each in `occupantsInText`: the creature's id, or the
 * entry whose stat line it is (`of`, by the line's `index`), and the span of its
 * count, none where the prose names just one, and its `note`. Somebody no stat
 * line stands for states the span of the name (`named`) and an `index` past the place's printed lines; with `of`, the same
 * somebody another place of the book names at that `index`; with `ref`, the entry that stands for them where the world holds it.
 * `occupantNotes`, as that `note`, states the span of the prose
 * that says when a creature is there: its chance, or what wakes it.
 */
import { statedLine } from "./line-figures.mjs";
import { amountOf, countRoll, descriptionText, spanText } from "../text-spans.mjs";

/** @typedef {{hp?: number, hpList?: number[], text?: string, proficiencies?: string[]}} Stats */
/** @typedef {{index: number, name: {text: string}, count: number|string|null, stats: Stats|null, ref: string|null, quantity: number|null, printed: string, formula: string, hp: number[], note: string}} Occupant */
/** @typedef {[number, number]} Span */
/** @typedef {{occupantRefs?: Record<string, string|null>, occupantCounts?: Record<string, Span|{text: Span}|{one: true}>, occupantNames?: Record<string, Span>, occupantNotes?: Record<string, Span>}} Stated */
/** @typedef {{fields?: {occupants?: Record<string, unknown>, description?: {text?: string}[]}}} PlaceNode */
/** @typedef {{ref?: string, of?: string, named?: Span, index?: number, line?: number, count?: Span, note?: Span}} TextOccupantRow `line`: the stat line of the place that prints this one's figures too */
/** @typedef {{ref: string, of: string, index: number, name: string, line?: number, quantity: number|null, formula: string, note: string}} TextOccupant */

/** @type {(id: string) => {place: string, index: string}|null} The place and printed index in the id a creature made from a room's own stat line is claimed under (`statLineCreature`). */
export function lineCreatureOf(id) {
  const at = id.lastIndexOf("-o");
  const place = id.slice(0, Math.max(at, 0));
  const index = id.slice(at + 2);
  return place && index && Number.isInteger(Number(index)) ? { place, index } : null;
}

/** The cookbook ids of the places whose rows state every occupant. */
const STATED_PLACES = new Set([
  "oys.p1", "oys.p2", "oys.d1", "oys.d2", "oys.d3", "oys.d1-1", "oys.d1-2", "oys.d1-3", "oys.d1-4", "oys.d1-5",
  "oys.d1-6", "oys.d1-7", "oys.d1-8", "oys.d1-9", "oys.d1-10", "oys.d1-11", "oys.d1-12", "oys.d1-13",
  "oys.d1-14", "oys.d1-15", "oys.d1-16", "oys.d1-17", "oys.d1-18", "oys.d1-19", "oys.d2-1", "oys.d2-2",
  "oys.d2-3", "oys.d2-4", "oys.d2-5", "oys.d2-6", "oys.d2-7", "oys.d2-8", "oys.d2-9", "oys.d2-10",
  "oys.d2-11", "oys.d2-12", "oys.d2-13", "oys.d2-14", "oys.d2-15", "oys.d2-16", "oys.d2-17", "oys.d2-18",
  "oys.d2-19", "oys.d3-1", "oys.d3-2", "oys.d3-3", "oys.d3-4", "oys.d3-5", "oys.d3-6", "oys.d3-7",
  "oys.d3-8", "oys.d3-9", "oys.d3-10", "oys.d3-11", "oys.d3-12",
  "ax3.special11-7", "ax3.special25-1", "ax3.special25-2", "ax3.special25-4", "ax3.special25-6",
  "ax3.special11u", "ax3.special11u-1", "ax3.special11u-2", "ax3.special11u-3", "ax3.special11u-4",
  "ax3.special11u-5", "ax3.special11u-6", "ax3.special11u-7", "ax3.special11u-8-9", "ax3.special11u-10",
  "ax3.special11u-11", "ax3.special11u-12-13", "ax3.special13u", "ax3.special13u-1", "ax3.special13u-2",
  "ax3.special13u-3", "ax3.special13u-4", "ax3.special13u-5", "ax3.special13u-6", "ax3.special13u-7",
  "ax3.special13u-8", "ax3.special14u", "ax3.special14u-1", "ax3.special14u-2", "ax3.special14u-3",
  "ax3.special14u-4", "ax3.special14u-5", "ax3.special14u-6", "ax3.special20u", "ax3.special20u-1",
  "ax3.special20u-2", "ax3.special20u-3", "ax3.special20u-4", "ax3.special20u-5", "ax3.special20u-6",
  "ax3.special20u-7", "ax3.special20u-8", "ax3.special20u-9", "ax3.special20u-10", "ax3.special20u-11",
  "ax3.special20u-12", "ax3.special20u-13", "ax3.special25u", "ax3.special25u-1", "ax3.special25u-2",
  "ax3.special25u-3", "ax3.special25u-4", "ax3.special28u", "ax3.special28u-1", "ax3.special28u-2",
  "ax3.special28u-3", "ax3.special28u-4", "ax3.special36u", "ax3.special36u-1", "ax3.special36u-2",
  "ax3.special36u-3", "ax3.special36u-4", "ax3.special36u-5", "ax3.special36u-6", "ax3.special36u-7",
  "ax3.special36u-8", "ax3.special36u-9", "ax3.special36u-10", "ax3.special36u-11", "ax3.special36u-12",
  "ax3.special36u-13", "ax3.special45u", "ax3.special45u-1", "ax3.special45u-2", "ax3.special50u", "ax3.special50u-1",
  "ax3.special50u-2", "ax3.special50u-3", "ax3.special50u-4", "ax3.special50u-5", "ax3.special50u-6",
  "ax3.special50u-7", "ax3.special50u-8", "ax3.special50u-9", "ax3.special50u-10", "ax3.special50u-11",
  "ax3.special50u-12", "ax3.special50u-13", "ax3.special50u-14", "ax3.special50u-15", "ax3.special68u",
  "ax3.special68u-1", "ax3.special68u-2", "ax3.special68u-3", "ax3.special68u-4", "ax3.special68u-5",
  "ax3.special68u-6", "ax3.special68u-7", "ax3.special68u-8", "ax3.special68u-9", "ax3.special68u-10",
  "ax3.special69u", "ax3.special69u-1", "ax3.special69u-2", "ax3.special69u-3", "ax3.special69u-4",
  "ax3.special69u-5", "ax3.special69u-6", "ax3.special75u", "ax3.special75u-1", "ax3.special75u-2",
  "ax3.special75u-3", "ax3.special75u-4", "ax3.special75u-5", "ax3.special75u-6", "ax3.special75u-7",
  "ax3.special75u-8", "ax3.special75u-9", "ax3.special75u-10", "ax3.special75u-11", "ax3.special75u-12",
  "ax5.map1-A1", "ax5.map1-A2", "ax5.map1-A3", "ax5.map1-A6", "ax5.map1-A8", "ax5.map2-B2", "ax5.map2-B3", "ax5.map2-B7",
  "ax5.map3-C1", "ax5.map3-C2", "ax5.map3-C2A", "ax5.map3-C3", "ax5.map3-C4", "ax5.map3-C5", "ax5.map3-C6", "ax5.map3-ruin1", "ax5.map3-ruin2", "ax5.map3-ruin3",
  "ax5.map3-ruin4", "ax5.map3-ruin5", "ax5.map3-ruin6", "ax5.map3-ruin7", "ax5.map3-ruin8", "ax5.map3-ruin9", "ax5.map3-ruin10",
  "ax4.part1-2", "ax4.part1-4", "ax4.part1-5", "ax4.part1-9", "ax4.part1-15", "ax4.part1-16", "ax4.part2-18", "ax4.part2-19", "ax4.part2-20", "ax4.part2-22", "ax4.part3-23b",
  "ax6.areaA1", "ax6.areaA2", "ax6.areaA3", "ax6.areaA4", "ax6.areaA5", "ax6.areaA6", "ax6.areaA7", "ax6.areaA8", "ax6.areaA9", "ax6.areaA10",
  "ax6.areaA11", "ax6.areaA12", "ax6.areaA13", "ax6.areaA14", "ax6.areaA15", "ax6.areaA16", "ax6.areaA17", "ax6.areaA18", "ax6.areaA19",
  "ax6.areaA20", "ax6.areaA21", "ax6.areaA22", "ax6.areaA23", "ax6.areaA24", "ax6.areaA25", "ax6.areaA26", "ax6.areaA27", "ax6.areaA28",
  "ax6.areaA29", "ax6.areaB1", "ax6.areaB2", "ax6.areaB3", "ax6.areaB4", "ax6.areaB5", "ax6.areaB6", "ax6.areaB7", "ax6.areaB8", "ax6.areaB9",
  "ax6.areaB10", "ax6.areaB11", "ax6.areaB12", "ax6.areaB13", "ax6.areaB14", "ax6.areaB15", "ax6.areaB16", "ax6.areaB17", "ax6.areaC1", "ax6.areaC2",
  "ax6.areaC3", "ax6.areaC4", "ax6.areaC5", "ax6.areaC6", "ax6.areaC7", "ax6.areaC8", "ax6.areaC9", "ax6.areaC10", "ax6.areaC11", "ax6.areaC12",
  "ax6.areaC13", "ax6.areaC14", "ax6.areaC15", "ax6.areaC16", "ax6.areaC17", "ax6.areaC18", "ax6.areaC19", "ax6.areaC20",
  "ax2.locC11", "ax2.locD4", "ax2.locD5", "ax2.locD6a", "ax2.locD7", "ax2.locF4", "ax2.locF5", "ax2.locG2b",
  "ax2.locG12", "ax2.locG16", "ax2.locG25", "ax2.locH3d", "ax2.locH6", "ax2.locH12", "ax2.locH14",
  "ax2.locH21", "ax2.locH22", "ax2.locI7", "ax2.locD6c", "ax2.locF11", "ax2.locJ1", "ax2.locJ4", "ax2.locJ5",
  "ax2.locJ8", "ax2.locJ10", "ax2.locJ15", "ax2.locL14", "ax2.locL15", "ax2.locL16", "ax2.locL20", "ax2.locN5",
  "ax2.locN9", "ax2.locO2", "ax2.locP8b", "ax2.locP11", "ax2.locQ1", "ax2.locQ5", "ax2.locR3", "ax2.locS1",
  "ax2.locS2", "ax2.locS4", "ax2.locT2", "ax2.locD8", "ax2.locG21", "ax2.locJ2", "ax2.locK4", "ax2.locM11",
  "ax3.special11-1", "ax3.special11-4", "ax3.special36-3", "ax3.special50f1-7", "ax3.special50f1-1", "ax3.special11-2", "ax3.special25-3",
  "ax1.fort23b", "ax1.l1-72", "ax1.l1-73",
]);

/**
 * What is wrong with a place's `occupantRefs`; null for a place not listed here.
 * @param {string} id
 * @param {Stated} entry the register row or cookbook entry
 * @param {Record<string, unknown>} fields the compiled instructions, keyed `occupants.<index>.<part>`
 * @returns {string[]|null}
 */
export function occupantRefProblems(id, { occupantRefs = {} }, fields) {
  if (!STATED_PLACES.has(id)) return null;
  const out = [];
  let printed = 0;
  while (fields[`occupants.${printed}.name`]) printed++;
  for (let i = 0; i < printed; i++) if (occupantRefs[i] === undefined) out.push(`occupant ${i} states no creature`);
  if (Object.keys(occupantRefs).length > printed) out.push("a creature is stated for no occupant");
  return out;
}

/**
 * The count an occupant's row states: dice alone as `formula`, sums and products of them too, else its figure. A `{text: span}` is read in the
 * prose, a bare span in the printed count, and `{one: true}` is one creature whose line lists several hit point figures.
 * @param {string} printed the count its line prints
 * @param {Span|{text: Span}|{one: true}|undefined} stands
 * @param {PlaceNode} node
 * @returns {{formula: string, figure: number|null}}
 */
function countAt(printed, stands, node) {
  if (stands && "one" in stands) return { formula: "", figure: 1 };
  const prose = stands && !Array.isArray(stands) ? stands.text : null;
  const from = prose ? descriptionText(node.fields?.description ?? []) : printed;
  const at = prose ?? /** @type {Span|undefined} */ (stands);
  // A count printed as a roll needs no span: the whole of it is the roll.
  const [start, end] = prose ?? [0, printed.length];
  const formula = (end ? countRoll(from, start, end) : null) ?? "";
  if (formula || !at) return { formula, figure: null };
  return { formula, figure: /** @type {number|null} */ (amountOf(from, at)) };
}

/** @type {(node: PlaceNode, span?: Span) => string} The words of the prose at a stated span, empty where none is stated. */
const wordsAt = (node, span) => (span && spanText(descriptionText(node.fields?.description ?? []), span)?.trim()) ?? "";

/**
 * A listed place's occupants in printed order, or null for a place not listed.
 * The quantity is the whole count printed, else how many hit point figures the
 * line lists; a count printed any other way is `printed`, its figure read where the row states
 * the span of one (`occupantCounts`, `{text: span}` where the prose prints it), and `formula` where it is a roll.
 * `occupantNames` states the span of the name within a label that prints more.
 * @param {string} id
 * @param {unknown} entry the cookbook entry
 * @param {PlaceNode} node the executed node
 * @returns {Occupant[]|null}
 */
export function placeOccupants(id, entry, node) {
  if (!STATED_PLACES.has(id)) return null;
  const { occupantRefs = {}, occupantCounts = {}, occupantNames = {}, occupantNotes = {} } = /** @type {Stated} */ (entry);
  const parts = node.fields?.occupants ?? {};
  return Object.entries(occupantRefs).flatMap(([index, ref]) => {
    const label = /** @type {{text: string}|undefined} */ (parts[`${index}.name`]);
    if (!label?.text) return [];
    const name = { ...label, text: label.text.slice(...(occupantNames[index] ?? [])).trim() || label.text };
    const stats = /** @type {Stats|null} */ (parts[`${index}.stats`] ?? null);
    const count = /** @type {number|string|null} */ (parts[`${index}.count`] ?? null);
    // Counted by the line as its entry states it, like the creature made from it.
    const { hpList, hp: one } = /** @type {Stats} */ (stats ? statedLine(entry, index, stats, id) : {});
    const hp = hpList ?? (one === undefined ? [] : [one]);
    const printed = typeof count === "string" ? count.trim() : "";
    const { formula, figure } = countAt(printed, occupantCounts[index], node);
    const quantity = typeof count === "number" ? count : (figure ?? (printed || hp.length < 2 ? null : hp.length));
    const note = wordsAt(node, occupantNotes[index]);
    return [{ index: Number(index), name, count, stats, ref, quantity, printed, formula, hp, note }];
  });
}

/**
 * The occupants, by printed index, whose stated count (`occupantCounts`) is no figure of the count printed.
 * @type {(id: string, entry: Stated, node: PlaceNode) => string[]}
 */
export const occupantCountProblems = (id, entry, node) => {
  const read = new Map((placeOccupants(id, entry, node) ?? []).map(({ index, quantity, formula }) => [String(index), Number.isInteger(quantity) || Boolean(formula)]));
  return Object.keys(entry.occupantCounts ?? {}).filter((index) => !read.get(index));
};

/**
 * The occupants, by printed index, whose stated condition (`occupantNotes`) holds no words of the prose.
 * @type {(id: string, entry: Stated, node: PlaceNode) => string[]}
 */
export const occupantNoteProblems = (id, entry, node) => {
  const read = new Map((placeOccupants(id, entry, node) ?? []).map(({ index, note }) => [String(index), note]));
  return Object.keys(entry.occupantNotes ?? {}).filter((index) => !read.get(index));
};

/**
 * The creatures a place's prose counts, as its row states them: a whole figure or count word is the quantity, dice the
 * formula, and `note` says when they are there. A row whose span holds neither is in `problems` by its index, and in no list.
 * @param {TextOccupantRow[]|undefined} rows
 * @param {string} text `descriptionText` of the executed description
 * @returns {{occupants: TextOccupant[], problems: string[]}}
 */
export function textOccupants(rows, text) {
  /** @type {TextOccupant[]} */
  const occupants = [];
  /** @type {string[]} */
  const problems = [];
  for (const [i, { ref = "", of = "", named, index = 0, line, count, note }] of (rows ?? []).entries()) {
    const formula = (count ? countRoll(text, count[0], count[1]) : null) ?? "";
    const one = count ? /** @type {number|null} */ (amountOf(text, count)) : 1;
    const n = formula ? null : one;
    const [said = "", name = ""] = [note, named].map((span) => (span ? (spanText(text, span)?.trim() ?? "") : ""));
    if (note && !said) problems.push(`occupant ${i} holds no words in its note`);
    if (named && !name) problems.push(`occupant ${i} holds no words in its name`);
    if (formula || Number.isInteger(n)) occupants.push({ ref, of, index, name, ...(line === undefined ? {} : { line }), quantity: n, formula, note: said });
    else problems.push(`occupant ${i} holds no count`);
  }
  return { occupants, problems };
}
