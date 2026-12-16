// @ts-check
/**
 * The value at a dotted path in a plain object, or undefined where a segment is
 * missing or crosses a non-object. Foundry-free.
 *
 * @param {unknown} obj
 * @param {string | string[] | number | null | undefined} path  anything but an array reads as the dotted text of its string form
 * @returns {unknown}
 */
export function getPath(obj, path) {
  let at = obj;
  for (const part of Array.isArray(path) ? path : String(path).split(".")) {
    if (at === null || at === undefined || typeof at !== "object") return undefined;
    at = /** @type {Record<string, unknown>} */ (at)[part];
  }
  return at;
}

/**
 * Write a value at a dotted path on a plain object. Every segment but the last
 * must be a plain object: a missing, null, primitive or array intermediate is
 * REPLACED by a fresh object, so a write never throws on what a path crosses.
 * Pass the path as a dotted string or as its segments. Foundry-free.
 *
 * @template {object} T
 * @param {T} obj
 * @param {string | string[] | number | null | undefined} path  anything but an array reads as the dotted text of its string form
 * @param {unknown} value
 * @returns {T}
 */
export function setPath(obj, path, value) {
  const keys = Array.isArray(path) ? path : String(path).split(".");
  let cur = /** @type {Record<string, unknown>} */ (obj);
  for (const key of keys.slice(0, -1)) {
    const next = cur[key];
    if (next === null || typeof next !== "object" || Array.isArray(next)) cur[key] = {};
    cur = /** @type {Record<string, unknown>} */ (cur[key]);
  }
  cur[String(keys.at(-1))] = value;
  return obj;
}
