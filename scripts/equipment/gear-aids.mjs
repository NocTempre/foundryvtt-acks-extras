// @ts-check
/**
 * What the gear somebody carries adds to a proficiency's throw (RR pp. 143-145).
 *
 * A row of the `gearAids` table names a piece by the words an item's name holds.
 * A holy book or a fine instrument is read off the pack as the throw is made and
 * joins it as a record's part does (`rollModsOf`); of several that help one
 * throw the best counts. A surgical saw is used by hand (`herbs.mjs`), since
 * which wound it is for is not on the sheet.
 */
import { hasStock, isPhysical } from "../lib/item-model.mjs";
import { gearCite, gearRule, GEAR_TABLES } from "./gear-rules-figure.mjs";

/** @typedef {import("./gear-rules-figure.mjs").GearAid} GearAid */
/** @typedef {{effect: null, id: null, label: string, cite: string, sourceAlignment: null, part: {on: string, key: string, ref: string, value: number}}} ThrowEntry */

/** The proficiency each kind of help reaches, by its capability. */
const THROWN_WITH = Object.freeze({ theology: "kw:theology", performance: "kw:performance" });

/**
 * The words of a name, in lower case.
 * @param {string} name
 * @returns {string[]}
 */
const wordsOf = (name) => name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * The row an item's name answers to: every word of the row's piece is in it, and the row with the most words wins.
 * @param {GearAid[]} rows
 * @param {string} name
 * @returns {GearAid | null}
 */
export function aidNamed(rows, name) {
  const said = new Set(wordsOf(name));
  const hits = rows.filter(({ gear }) => wordsOf(gear).length > 0 && wordsOf(gear).every((word) => said.has(word)));
  return hits.toSorted((a, b) => wordsOf(b.gear).length - wordsOf(a.gear).length)[0] ?? null;
}

/**
 * What an actor's gear adds to its throws, as `rollModsOf` shapes an entry. Reads the figures the actor stores.
 * @param {unknown} holder an actor
 * @returns {ThrowEntry[]}
 */
export function gearAidEntries(holder) {
  const rows = gearRule("aids", holder) ?? [];
  if (rows.length === 0) return [];
  const { items } = /** @type {{items?: Iterable<{name: string}>}} */ (holder);
  const carried = [...(items ?? [])].flatMap((item) => {
    const row = isPhysical(item) && hasStock(item) ? aidNamed(rows, item.name) : null;
    return row ? [{ label: item.name, row }] : [];
  });
  const cite = gearCite(GEAR_TABLES.aids, holder) ?? "";
  return Object.entries(THROWN_WITH).flatMap(([helps, ref]) => {
    const [best] = carried.filter(({ row }) => row.helps === helps).toSorted((a, b) => b.row.bonus - a.row.bonus);
    return best ? [{ effect: null, id: null, label: best.label, cite, sourceAlignment: null, part: { on: "throw", key: `gear:${helps}`, ref, value: best.row.bonus } }] : [];
  });
}
