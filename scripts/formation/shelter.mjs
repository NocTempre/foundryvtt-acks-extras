/**
 * What keeps the cold off a body: the one reader of an item's shelter reading.
 *
 * `sheltered` (provision-day.mjs, End day and the night's rest) and the item
 * sheet's Weather note both take `shelterOf`, so the sheet says what the camp
 * does. Only items of type `item` and `armor` are read; a weapon is never
 * clothing. The flag `flags["acks-extras"].shelter` is a Judge's word: true
 * counts, false never counts, and unset falls back to the item's name.
 * See docs/formation/MODEL.md, "The weather's toll", and docs/equipment/MODEL.md,
 * "Weather fields" (RR 277–279).
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/** The garments a name may carry for the name reading to count it, as whole words. */
export const SHELTER_WORDS = Object.freeze(["cloak", "fur", "parka", "blanket", "winter", "cold weather", "protective clothing"]);

/** The item types the reading looks at. */
const READ_TYPES = Object.freeze([ITEM_TYPE.item, ITEM_TYPE.armor]);

/** A letter or digit: a listed word inside a longer word is not that word. */
const WORD_CHAR = String.raw`[\p{L}\p{N}]`;

/** A listed word, whole, with an optional plural, anywhere in a name. */
const SHELTER_PATTERN = new RegExp(
  `(?<!${WORD_CHAR})(?:${SHELTER_WORDS.map((w) => w.replace(/\s+/g, String.raw`\s+`)).join("|")})s?(?!${WORD_CHAR})`,
  "iu",
);

/** The stored declaration, whichever way the document exposes its flags. */
const declaredOf = (item) => item?.getFlag?.(MODULE_ID, "shelter") ?? item?.flags?.[MODULE_ID]?.shelter;

/**
 * How an item reads for the cold.
 *
 * @param {object} item an Item document
 * @returns {{kind: "shelter"|"none", source: "hand"|"name"|null, word: string|null}|null}
 *   `kind` is whether it keeps the cold out, `source` what said so (`hand` the
 *   flag, `name` a listed word of the item's name, null where nothing did) and
 *   `word` the text of the name that matched. Null for an item type that is not read.
 */
export function shelterOf(item) {
  if (!READ_TYPES.includes(item?.type)) return null;
  const declared = declaredOf(item);
  if (declared === true) return { kind: "shelter", source: "hand", word: null };
  if (declared === false) return { kind: "none", source: "hand", word: null };
  const match = SHELTER_PATTERN.exec(String(item.name ?? ""));
  if (match) return { kind: "shelter", source: "name", word: match[0] };
  return { kind: "none", source: null, word: null };
}
