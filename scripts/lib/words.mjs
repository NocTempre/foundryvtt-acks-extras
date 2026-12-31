// @ts-check
/**
 * The words of the module's code-side lists. A list names its members and the
 * lang prefix they are written under; `lang/en.json` alone holds the words.
 * FOUNDRY-FREE and Node-importable: with no `game`, a word reads as its key.
 */

/**
 * A lang key's word, read when it is asked for; the key itself until lang has loaded.
 *
 * @param {string} key
 * @returns {string}
 */
export function wordOf(key) {
  /** @type {{i18n?: {localize?: (id: string) => string}} | undefined} */
  const client = typeof game === "undefined" ? undefined : game;
  return client?.i18n?.localize?.(key) ?? key;
}

/**
 * A stored value as the text it prints: a word or a figure, and nothing for anything else.
 * @param {unknown} value
 * @returns {string}
 */
export const printedText = (value) => (typeof value === "string" || typeof value === "number" ? String(value) : "");

/**
 * A list with a `label` on every member that reads `<prefix><member key>` at each use, so a list built before lang loads holds no stale word.
 *
 * @template {Record<string, object>} T
 * @param {string} prefix the members' lang prefix, its last dot included
 * @param {T} members
 * @returns {{[K in keyof T]: T[K] & {label: string}}}
 */
export function worded(prefix, members) {
  const list = /** @type {{[K in keyof T]: T[K] & {label: string}}} */ ({});
  for (const key of Object.keys(members)) Object.assign(list, { [key]: Object.defineProperty({ ...members[key] }, "label", { enumerable: true, get: () => wordOf(`${prefix}${key}`) }) });
  return list;
}
