// @ts-check
/**
 * Which item a row of a rolled list stands for. A row and an item's heading
 * print one name in several ways: a list of potions leaves "Potion of" out where
 * the heading has it, or the other way round, and a row adds a count, a mark, or
 * how strong the find is. Each of those is tried in turn, and only among the
 * items of the row's own kind, so a potion never finds a ring. Foundry-free.
 */
import { itemKey } from "./printed-name.mjs";
import { plainArmOf, withoutNotes } from "../magic-items/rolled-item.mjs";

/** The namespace of the items made from the lists' own rows, which no page describes. */
export const ROW_ITEMS = "def.magicrow";

/** The nouns an item's kind is printed by, before "of", by its category; the first is the one a name without any takes. */
const NOUNS = Object.freeze({ potions: ["Potion", "Oil"], rings: ["Ring"], scrolls: ["Scroll"] });

/** How strong the find is, after the name: a bonus and what follows, or a word after a comma. */
const STRENGTH = /\s*(?:[,.]\s*\p{L}|[+−–]\s*\d).*$/u;

/**
 * @typedef {{item?: string, ref?: string | null, arms?: object, holds?: {name?: string}, sub?: Band[], [key: string]: unknown}} Band
 * @typedef {Record<string, string | null>} Index an entry's id by its key, and by `categoryKey`
 */

/**
 * The key an item of one category is held under beside its plain one.
 * @param {string} category
 * @param {string} key
 */
export const categoryKey = (category, key) => `${category}:${key}`;

/**
 * File an entry under a key and under its category's, null where another entry holds one already.
 * @param {Index} index
 * @param {unknown} category
 * @param {unknown} key
 * @param {unknown} id
 */
export function fileKey(index, category, key, id) {
  const [own, name] = [String(id), String(key)];
  for (const at of [name, ...(typeof category === "string" ? [categoryKey(category, name)] : [])]) index[at] = Object.hasOwn(index, at) && index[at] !== own ? null : own;
}

/**
 * The category a row's items are of: its list's, or for a list of mixed kinds the one its noun names.
 * @param {string} column the list's own id
 * @param {string} name
 * @returns {string} "" where neither says
 */
function categoryOf(column, name) {
  const own = column.replace(/\d+$/u, "");
  if (Object.hasOwn(NOUNS, own)) return own;
  // ratchet-ok: the noun one printed name shares with another, to compare the two; nothing read here is stored
  return Object.entries(NOUNS).find(([, nouns]) => nouns.some((noun) => name.startsWith(`${noun} of `)))?.[0] ?? "";
}

/**
 * A name without its kind's noun.
 * @param {string} name
 * @param {string} category
 */
export function withoutNoun(name, category) {
  // ratchet-ok: the noun one printed name shares with another, to compare the two; nothing read here is stored
  const noun = /** @type {Record<string, readonly string[]>} */ (NOUNS)[category]?.find((word) => name.startsWith(`${word} of `));
  return noun ? name.slice(`${noun} of `.length) : name;
}

/**
 * The names to look a row up by, the nearest to the print first.
 * @param {string} name
 * @param {string} category
 * @returns {string[]}
 */
function namesOf(name, category) {
  const bare = withoutNotes(name);
  const [first = ""] = bare.split(" ", 1);
  const singular = first.endsWith("s") ? [bare.replace(first, first.slice(0, -1))] : [];
  const nouns = /** @type {Record<string, readonly string[]>} */ (NOUNS)[category] ?? [];
  const spelled = (/** @type {string} */ text) => [text, withoutNoun(text, category), ...nouns.map((noun) => `${noun} of ${text}`)];
  return [name, ...spelled(bare), ...singular, ...spelled(bare.replace(STRENGTH, ""))];
}

/**
 * The id of the item a row names, or null where none does or two alike do.
 * @param {string} name
 * @param {string} column
 * @param {Index} index
 * @returns {string | null | undefined} undefined where no name is known
 */
function idOf(name, column, index) {
  const category = categoryOf(column, name);
  for (const spelling of namesOf(name, category)) {
    const key = itemKey(spelling);
    const at = category ? categoryKey(category, key) : key;
    if (key && Object.hasOwn(index, at)) return index[at] ?? null;
  }
  return undefined;
}

/**
 * The id of the item made for a row that names an arm by its bonus alone, or null.
 * @param {Band} band
 */
function plainArmId(band) {
  const arm = band.arms && band.item ? plainArmOf(band.item) : null;
  if (!arm) return null;
  const words = [arm.noun.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "-"), arm.bonus, ...(arm.foe ? ["foe", arm.bonus + arm.foe] : [])];
  return `${ROW_ITEMS}.arm-${words.join("-")}`;
}

/**
 * The bands with `ref` on every leaf band and inner band: the id of the item the
 * row names (a scroll or a map by the name it holds alone), of the one made for a
 * plain arm, else null. A tail's outer band carries none.
 * @param {Band[]} bands
 * @param {Index} [index]
 * @param {string} [column] the list's own id, which says what kind of item it holds
 * @returns {Band[]}
 */
export function linkBands(bands, index = {}, column = "") {
  const link = (/** @type {Band} */ band) => {
    const found = [band.holds?.name, band.item].map((name) => (name ? idOf(name, column, index) : undefined)).find((id) => id !== undefined);
    return { ...band, ref: found ?? plainArmId(band) };
  };
  return bands.map((band) => (band.sub ? { ...band, sub: band.sub.map(link) } : link(band)));
}
