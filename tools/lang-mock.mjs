// @ts-check
/**
 * The English client's words for a suite: `lang/en.json` as `game.i18n`
 * answers it, for the module's own lists (`scripts/lib/words.mjs`).
 */
import EN from "../lang/en.json" with { type: "json" };

/** @type {Map<string, string>} */
export const ENGLISH = new Map();
for (const [key, word] of Object.entries(EN)) if (typeof word === "string") ENGLISH.set(key, word);

/**
 * A key's English word where it is one of a list's, else the key itself, as a suite's own stand-in answers.
 *
 * @param {string} key
 * @returns {string}
 */
export const listWord = (key) => (/\.(?:enum|recipe\.role|alignment|tone|wear)\./u.test(key) ? ENGLISH.get(key) ?? key : key);

/**
 * `game.i18n.format` for a suite that reads the importer's notices: one of those in English, its placeholders filled, and any other key as `other` answers it.
 *
 * @param {string} key
 * @param {Record<string, unknown>} data
 * @param {(key: string, data: Record<string, unknown>) => string} other
 * @returns {string}
 */
export const noticeWord = (key, data, other) => (key.startsWith("ACKS-IMPORTER.notice.") ? (ENGLISH.get(key) ?? key).replaceAll(/\{\w+\}/gu, (slot) => String(data[slot.slice(1, -1)])) : other(key, data));

/**
 * A key's text where the file holds it, flat or in a nested block; undefined for a key it does not hold.
 *
 * @param {unknown} asked
 * @returns {string | undefined}
 */
export function langText(asked) {
  const key = String(asked);
  /** @type {Record<string, unknown>} */
  const words = EN;
  return /** @type {string | undefined} */ (key in words ? words[key] : key.split(".").reduce((/** @type {unknown} */ at, part) => (/** @type {Record<string, unknown> | undefined} */ (at))?.[part], words));
}
