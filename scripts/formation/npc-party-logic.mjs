// @ts-check
/**
 * What a party of NPC adventurers is made of (JJ 259-260), worked out from the
 * imported tables and dice already thrown. No document and no dice here.
 */
import { bracketRow } from "../lib/tables.mjs";

/** @typedef {{name: string, min: number | null, max: number | null}} AlignmentRow */
/** @typedef {{id: number, min: number | null, max: number | null, shift: number}} LevelRow */
/** @typedef {{level: number, letter?: string, times: number | null} & Partial<Record<Rarity, string>>} CarriedRow */
/** @typedef {{countDice?: string, settlementFrom?: number | null, swapFor?: number | null, swapLower?: number | null, mountChance?: number | null, magicBy?: number | null}} Figures */
/** @typedef {{alignments: AlignmentRow[], levels: LevelRow[], carried: CarriedRow[], figures: Figures}} Tables */
/** @typedef {"common" | "uncommon" | "rare" | "veryRare" | "legendary"} Rarity */
/** @typedef {{level: number, classKey: string, alignment: string, master: number | null}} Npc `master` is the place in the party of the one it serves, null for nobody's henchman. */

/** How rare an item is, commonest first, as the item tables key it. */
export const RARITIES = Object.freeze(/** @type {Rarity[]} */ (["common", "uncommon", "rare", "veryRare", "legendary"]));

/** The lowest level a member of a party of adventurers holds. */
const FIRST = 1;

/** The most a table's rows cover, which is the die that is thrown on it; null with no row. */
export const dieOf = (/** @type {{max: number | null}[]} */ rows) => Math.max(0, ...rows.map(({ max }) => max ?? 0)) || null;

/**
 * An NPC's level: the party's base moved by the row the die lands on.
 * @param {LevelRow[]} rows
 * @param {number} base
 * @param {number} die
 * @returns {number}
 */
export const levelAt = (rows, base, die) => Math.max(FIRST, base + (/** @type {LevelRow | null | undefined} */ (bracketRow(rows, die))?.shift ?? 0));

/**
 * The alignments a member of a party may hold: the party's own and those one step from it.
 * @param {AlignmentRow[]} rows in order, lawful to chaotic
 * @param {string} name the party's
 * @returns {string[]}
 */
export function alignmentsNear(rows, name) {
  const at = rows.findIndex((row) => row.name === name);
  return at === -1 ? [name].filter(Boolean) : rows.slice(Math.max(0, at - 1), at + 2).map((row) => row.name);
}

/**
 * Some of a party's members given way to henchmen of the same class, a few levels lower.
 * The one of the highest level stays and leads them; the last made go first.
 * @param {Npc[]} party
 * @param {number} count how many give way
 * @param {Figures} figures
 * @returns {Npc[]}
 */
export function withHenchmen(party, count, { swapFor, swapLower }) {
  if (!swapFor || !swapLower || count < 1 || party.length === 0) return party;
  const most = Math.max(...party.map((npc) => npc.level));
  const lead = party.findIndex((npc) => npc.level === most);
  const out = new Set(party.filter((npc, i) => i !== lead && npc.level > swapLower).slice(-count));
  const stay = party.filter((npc) => !out.has(npc));
  const master = stay.findIndex((npc) => npc === party[lead]);
  return [...stay, ...[...out].flatMap((npc) => Array.from({ length: swapFor }, () => ({ ...npc, level: npc.level - swapLower, master })))];
}

/**
 * The figure a cell of the magic item table gives, and how it is thrown: a chance in a hundred of one item, dice, or a plain count.
 * @param {string | undefined} cell
 * @returns {{chance: number} | {dice: string} | {count: number}}
 */
export function itemsIn(cell) {
  const text = cell ?? "";
  const chance = /^(?<n>\d+)%$/u.exec(text)?.groups;
  if (chance) return { chance: Number(chance["n"]) };
  if (text.includes("d")) return { dice: text };
  return { count: Number(text) || 0 };
}

/**
 * How many of an NPC's magic items it has with it.
 * @param {number} owned
 * @param {number | null | undefined} by the share carried, one in so many; blank carries them all
 * @returns {number}
 */
export const carriedOf = (owned, by) => Math.max(0, Math.floor(by && by > 0 ? owned / by : owned));

/**
 * The row of what an NPC carries, the highest printed standing for any level past it.
 * @param {CarriedRow[]} rows
 * @param {number} level
 * @returns {CarriedRow | null}
 */
export const carriedRow = (rows, level) => rows.findLast((row) => row.level <= level) ?? null;
