// @ts-check
/**
 * Stage 2 transform: who stands in a keyed place, from its executed node and
 * the `occupantRefs` its row states: by an occupant's printed index, the
 * cookbook id of the creature it is, or null for one made from its own line. It
 * opens no book, matches no word and links nothing by name. A place whose prose
 * counts its creatures states each in `occupantsInText`: the creature's id, or the
 * entry whose stat line it is (`of`, by the line's `index`), and the span of its
 * count, none where the prose names just one.
 */
import { amountOf, diceExpression } from "../text-spans.mjs";

/** @typedef {{hp?: number, hpList?: number[], text?: string, proficiencies?: string[]}} Stats */
/** @typedef {{index: number, name: {text: string}, count: number|string|null, stats: Stats|null, ref: string|null, quantity: number|null, printed: string, formula: string, hp: number[]}} Occupant */
/** @typedef {{occupantRefs?: Record<string, string|null>, occupantCounts?: Record<string, [number, number]>}} Stated */
/** @typedef {{ref?: string, of?: string, index?: number, count?: [number, number]}} TextOccupantRow */
/** @typedef {{ref: string, of: string, index: number, quantity: number|null, formula: string}} TextOccupant */

/** The cookbook ids of the places whose rows state every occupant. */
const STATED_PLACES = new Set([
  "oys.p1", "oys.p2", "oys.d1", "oys.d2", "oys.d3", "oys.d1-1", "oys.d1-2", "oys.d1-3", "oys.d1-4", "oys.d1-5",
  "oys.d1-6", "oys.d1-7", "oys.d1-8", "oys.d1-9", "oys.d1-10", "oys.d1-11", "oys.d1-12", "oys.d1-13",
  "oys.d1-14", "oys.d1-15", "oys.d1-16", "oys.d1-17", "oys.d1-18", "oys.d1-19", "oys.d2-1", "oys.d2-2",
  "oys.d2-3", "oys.d2-4", "oys.d2-5", "oys.d2-6", "oys.d2-7", "oys.d2-8", "oys.d2-9", "oys.d2-10",
  "oys.d2-11", "oys.d2-12", "oys.d2-13", "oys.d2-14", "oys.d2-15", "oys.d2-16", "oys.d2-17", "oys.d2-18",
  "oys.d2-19", "oys.d3-1", "oys.d3-2", "oys.d3-3", "oys.d3-4", "oys.d3-5", "oys.d3-6", "oys.d3-7",
  "oys.d3-8", "oys.d3-9", "oys.d3-10", "oys.d3-11", "oys.d3-12",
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
  "ax4.part1-5", "ax4.part1-9", "ax4.part1-15", "ax4.part1-16", "ax4.part2-18", "ax4.part2-19", "ax4.part2-20", "ax4.part2-22", "ax4.part3-23b",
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
 * A listed place's occupants in printed order, or null for a place not listed.
 * The quantity is the whole count printed, else how many hit point figures the
 * line lists; a count printed any other way is `printed`, its figure read where the row states
 * the span of one (`occupantCounts`), and `formula` where it is dice alone.
 * @param {string} id
 * @param {unknown} entry the cookbook entry
 * @param {{fields?: {occupants?: Record<string, unknown>}}} node the executed node
 * @returns {Occupant[]|null}
 */
export function placeOccupants(id, entry, node) {
  if (!STATED_PLACES.has(id)) return null;
  const { occupantRefs = {}, occupantCounts = {} } = /** @type {Stated} */ (entry);
  const parts = node.fields?.occupants ?? {};
  return Object.entries(occupantRefs).flatMap(([index, ref]) => {
    const name = /** @type {{text: string}|undefined} */ (parts[`${index}.name`]);
    if (!name?.text) return [];
    const stats = /** @type {Stats|null} */ (parts[`${index}.stats`] ?? null);
    const count = /** @type {number|string|null} */ (parts[`${index}.count`] ?? null);
    const hp = stats?.hpList ?? (stats?.hp === undefined ? [] : [stats.hp]);
    const printed = typeof count === "string" ? count.trim() : "";
    const formula = /** @type {string|null} */ (printed ? diceExpression(printed, 0, printed.length) : null) ?? "";
    const at = occupantCounts[index];
    const listed = !printed && hp.length > 1 ? hp.length : null;
    const stated = /** @type {number|null} */ (at ? amountOf(printed, at) : listed);
    const quantity = typeof count === "number" ? count : stated;
    return [{ index: Number(index), name, count, stats, ref, quantity, printed, formula, hp }];
  });
}

/**
 * The occupants, by printed index, whose stated count (`occupantCounts`) is no figure of the count printed.
 * @type {(id: string, entry: Stated, node: {fields?: {occupants?: Record<string, unknown>}}) => string[]}
 */
export const occupantCountProblems = (id, entry, node) => {
  const read = new Map((placeOccupants(id, entry, node) ?? []).map(({ index, quantity }) => [String(index), quantity]));
  return Object.keys(entry.occupantCounts ?? {}).filter((index) => !Number.isInteger(read.get(index)));
};

/**
 * The creatures a place's prose counts, as its row states them: a whole figure or count word is the quantity, dice the
 * formula. A row whose span holds neither is in `problems` by its index, and in no list.
 * @param {TextOccupantRow[]|undefined} rows
 * @param {string} text `descriptionText` of the executed description
 * @returns {{occupants: TextOccupant[], problems: string[]}}
 */
export function textOccupants(rows, text) {
  /** @type {TextOccupant[]} */
  const occupants = [];
  /** @type {string[]} */
  const problems = [];
  for (const [i, { ref = "", of = "", index = 0, count }] of (rows ?? []).entries()) {
    const formula = /** @type {string|null} */ (count ? diceExpression(text, count[0], count[1]) : null) ?? "";
    const one = count ? /** @type {number|null} */ (amountOf(text, count)) : 1;
    const n = formula ? null : one;
    if (formula || Number.isInteger(n)) occupants.push({ ref, of, index, quantity: n, formula });
    else problems.push(`occupant ${i} holds no count`);
  }
  return { occupants, problems };
}
