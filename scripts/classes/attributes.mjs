// @ts-check
/**
 * The attributes a class names as its key attributes and requirements: the six
 * scores, and the one relative word each list may hold (`LOWEST`, `ANY`), whose
 * score depends on the character. Every reader of either list goes through here.
 */
import { ATTRIBUTES } from "../lib/vocab.mjs";
import { LANG_PREFIX } from "./constants.mjs";

/** The key attribute that is whichever score is the character's lowest. */
export const LOWEST = "lowest";

/** The requirement any one score may meet. */
export const ANY = "any";

/** What a class's key attributes may name. */
export const KEY_ATTRIBUTES = Object.freeze({
  ...ATTRIBUTES,
  [LOWEST]: { get label() { return game.i18n.localize(`${LANG_PREFIX}.sheet.lowestScore`); } },
});

/** What a requirement row may name. */
export const REQUIREMENT_ATTRIBUTES = Object.freeze({
  ...ATTRIBUTES,
  [ANY]: { get label() { return game.i18n.localize(`${LANG_PREFIX}.sheet.anyScore`); } },
});

/**
 * A requirement row: the least a score, or any one score, may be.
 * @typedef {{attr: string, min: number|null}} Requirement
 */

/**
 * A class's key attributes as score keys, `LOWEST` read off the scores: every
 * score tied for lowest. A score that is no number is unknown and never lowest.
 * @param {Iterable<string>|null|undefined} keys
 * @param {Record<string, unknown>|null|undefined} scores attribute key → score
 * @returns {string[]}
 */
export function resolveKeyAttributes(keys, scores) {
  const named = [...(keys ?? [])];
  if (!named.includes(LOWEST)) return named;
  /** @type {{key: string, score: number}[]} */
  const known = [];
  for (const key of Object.keys(ATTRIBUTES)) {
    const score = scores?.[key];
    if (typeof score === "number" && Number.isFinite(score)) known.push({ key, score });
  }
  const low = Math.min(...known.map((k) => k.score));
  const lowest = known.filter((k) => k.score === low).map((k) => k.key);
  return [...new Set([...named.filter((key) => key !== LOWEST), ...lowest])];
}

/**
 * The least a class asks of each score: its requirement rows, and `floor` for
 * each key attribute (RR p. 14), one row to a score, the higher where both name
 * it. `LOWEST` asks it of every score, since none may be the one below it.
 * @param {{system?: {requirements?: Requirement[], keyAttributes?: Iterable<string>}}|null|undefined} classItem
 * @param {number|null} [floor] the least a key attribute may be (`keyAttributeFloor`); null asks nothing of them
 * @returns {Requirement[]}
 */
export function classMinimums(classItem, floor = null) {
  const typed = classItem?.system?.requirements ?? [];
  if (floor === null) return [...typed];
  const named = [...(classItem?.system?.keyAttributes ?? [])];
  const keyed = (named.includes(LOWEST) ? Object.keys(ATTRIBUTES) : named).map((attr) => ({ attr, min: floor }));
  return [
    ...typed.filter((row) => keyed.every((key) => key.attr !== row.attr || Number(row.min) >= key.min)),
    ...keyed.filter((key) => typed.every((row) => row.attr !== key.attr || Number(row.min) < key.min)),
  ];
}

/**
 * The `classMinimums` these scores do not meet. A score that is no number is
 * unknown, never zero: it fails nothing, and leaves an `ANY` row open.
 * @param {Parameters<typeof classMinimums>[0]} classItem
 * @param {Record<string, unknown>} scores attribute key → score
 * @param {number|null} [floor] as `classMinimums` takes it
 * @returns {Requirement[]}
 */
export function unmetRequirements(classItem, scores, floor = null) {
  return classMinimums(classItem, floor).filter(({ attr, min }) => {
    if (!attr || typeof min !== "number") return false;
    const asked = attr === ANY ? Object.keys(ATTRIBUTES) : [attr];
    return asked.every((key) => {
      const score = scores[key];
      return typeof score === "number" && score < min;
    });
  });
}

/**
 * Requirement rows as one line of text ("DEX 9, Any score 12").
 * @param {Requirement[]} rows
 * @returns {string}
 */
export const requirementsLine = (rows) => rows.map(({ attr, min }) => `${attr === ANY ? REQUIREMENT_ATTRIBUTES[ANY].label : attr.toUpperCase()} ${min}`).join(", ");
