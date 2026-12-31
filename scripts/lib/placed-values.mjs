// @ts-check
/**
 * What stands at a place of a text: `{as, at, to}`, half-open characters read as
 * a kind of `KINDS`. A place ships no figure and no word; both come from the
 * text of the reader's own page.
 */
import { COUNT_WORDS, byPrintKey, printKey } from "./printed-words.mjs";
import { glyphTypes } from "./damage-glyphs.mjs";
import { DAMAGE_TYPES } from "./vocab.mjs";

/** @typedef {{as: string, at: number, to: number}} Place */
/** @typedef {{[field: string]: Tree}} Fields */
/** @typedef {{pairs: [Place, Tree][]}} Pairs */
/** @typedef {Array<Tree>} Trees */
/** @typedef {Place | Trees | Pairs | Fields} Tree what a value is made of */
/** @typedef {(label: string) => string} Slug */

/**
 * The words of the prose that stand for a value of the module's own, by kind.
 * @type {Record<string, Map<string, unknown>>}
 */
export const WORDS = Object.freeze({
  count: COUNT_WORDS,
  ordinal: byPrintKey({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 }),
  times: byPrintKey({ twice: 2, double: 2, thrice: 3, triple: 3 }),
  share: byPrintKey({ half: 1 / 2 }),
  flag: byPrintKey({ "per hit die": true }),
  none: byPrintKey({ none: true }),
  size: byPrintKey({ "small": "small", "man-sized": "man", "large": "large", "huge": "huge", "gigantic": "gigantic", "colossal": "colossal" }),
  damageType: byPrintKey(Object.fromEntries(Object.keys(DAMAGE_TYPES).map((type) => [type, type]))),
  damage: byPrintKey({ "by weapon": "By weapon", "by wpn.": "By weapon", "weapon": "By weapon" }),
  unit: byPrintKey({ st: "stone", stone: "stone", hp: "hitPoints" }),
  colour: byPrintKey({
    black: "#3a3a3a", charcoal: "#464646", grey: "#8c8c8c", gray: "#8c8c8c", slate: "#708090",
    white: "#f2f2f2", ivory: "#f5f0dc", pearl: "#eae0c8", snow: "#f7f7f7", cloud: "#e8e8ee",
    red: "#b22222", flaming: "#c43419", crimson: "#a51c1c", orange: "#d2691e", burnt: "#b35a1f",
    copper: "#b87333", sandy: "#c9a86a", brown: "#8b5a2b", taupe: "#7a6a58", liver: "#674c47",
    purple: "#6a4a7a", green: "#3f7a3f", moss: "#5d7d46", olive: "#6b6b3a", forest: "#2e5d34",
    blue: "#3a5f9e", sky: "#6fa8dc", cerulean: "#2a7fbf", teal: "#2f7f7a", sea: "#3f8f80",
    bronze: "#cd7f32", silver: "#c0c0c0", electrum: "#d8d4b8", gold: "#d4af37", yellow: "#d4b23a",
  }),
  role: byPrintKey({ "warrior": "standard", "champion": "champion", "champions": "champion", "sub-chieftain": "subChieftain", "sub-chieftains": "subChieftain", "chieftain": "chieftain", "chieftains": "chieftain", "shaman": "shaman", "shamans": "shaman", "witch doctor": "witchDoctor", "witch doctors": "witchDoctor" }),
});

/**
 * The role a printed rank word names, or null.
 * @type {(word: string|null|undefined) => string|null}
 */
export const roleNamed = (word) => /** @type {string|undefined} */ (WORDS["role"]?.get(printKey(word))) ?? null;

/**
 * Whether a printed cell says it holds nothing.
 * @type {(cell: string|null|undefined) => boolean}
 */
export const saysNone = (cell) => WORDS["none"]?.has(printKey(cell)) ?? false;

/**
 * The unit a printed word measures in, or null.
 * @type {(word: string|null|undefined) => string|null}
 */
export const unitNamed = (word) => /** @type {string|undefined} */ (WORDS["unit"]?.get(printKey(word))) ?? null;

/**
 * The module's own marker for the damage of whatever is wielded, where a printed damage says that, or null.
 * @type {(word: string|null|undefined) => string|null}
 */
export const wieldedNamed = (word) => /** @type {string|undefined} */ (WORDS["damage"]?.get(printKey(word))) ?? null;

/**
 * A figure, with the sign it prints.
 * @param {string} text
 */
const figure = (text) => {
  const digits = text.replaceAll(/[\s,]/gu, "").replace(/^[−–]/u, "-");
  return /^[-+]?\d+$/u.test(digits) ? Number(digits) : undefined;
};

/**
 * How each kind of place is read: `int` a figure and its sign, `dice` a die as
 * printed without its spacing, `fraction` one number over another, `word` the words in lower case, `printed` the
 * words as the page sets them, `slug` a row's key, `joined` one the page breaks
 * in two, `types` the damage types its
 * icons stand for, `cite` a book's short name and a page, and each kind of
 * `WORDS` the value of the word that stands there.
 * @type {Record<string, (text: string, slug: Slug) => unknown>}
 */
const KINDS = Object.freeze({
  int: figure,
  dice: (text) => text.replaceAll(/\s+/gu, ""),
  fraction: (text) => {
    const [over, under] = text.split("/").map(Number);
    return over && under ? over / under : undefined;
  },
  word: (text) => text.toLowerCase(),
  printed: (text) => text,
  slug: (text, slug) => slug(text),
  joined: (text, slug) => slug(text.replaceAll(" ", "")),
  types: glyphTypes,
  cite: (text) => {
    const parts = text.split(" ");
    return parts.length > 1 ? `${parts.at(0)} p.${parts.at(-1)}` : undefined;
  },
  ...Object.fromEntries(Object.entries(WORDS).map(([kind, table]) => [kind, (/** @type {string} */ text) => table.get(printKey(text))])),
});

/**
 * The value a node makes of the text; undefined where a place in it does not read.
 * @param {Tree} node
 * @param {string} text
 * @param {Slug} slug
 * @returns {unknown}
 */
export function valueOf(node, text, slug) {
  if (isPlace(node)) return KINDS[node.as]?.(text.slice(node.at, node.to), slug);
  if (Array.isArray(node)) {
    const list = node.map((item) => valueOf(item, text, slug));
    return list.includes(undefined) ? undefined : list;
  }
  const { pairs } = /** @type {{pairs?: [Place, Tree][]}} */ (node);
  const fields = pairs
    ? pairs.map(([name, value]) => [valueOf(name, text, slug), valueOf(value, text, slug)])
    : Object.entries(node).map(([name, value]) => [name, valueOf(value, text, slug)]);
  return fields.flat().includes(undefined) ? undefined : Object.fromEntries(fields);
}

/**
 * @param {Tree} node
 * @returns {node is Place}
 */
const isPlace = (node) => "as" in node && typeof node.as === "string";

/**
 * What stands at one place of a text; undefined where nothing of its kind does.
 * @param {Place} place
 * @param {string} text
 */
export const placedValue = (place, text) => valueOf(place, text, String);
