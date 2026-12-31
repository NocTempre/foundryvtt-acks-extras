// @ts-check
/** What `Document#update` does to a stand-in document, for the importer suites that repair one. */

/** @typedef {Record<string, unknown>} Data */

/** Core's forced deletion, as `foundry.data.operators` holds it. */
export class Deletion extends Object {}

/**
 * @param {unknown} value
 * @returns {value is Data}
 */
const isPlain = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Foundry's update semantics, as far as a repair uses them: a deep merge, `-=key` and a forced deletion a deletion.
 * @param {Data} target
 * @param {Data} patch
 */
export function applyUpdate(target, patch) {
  for (const [key, value] of Object.entries(patch)) {
    const at = target[key];
    if (key.startsWith("-=") || (value instanceof Deletion && !key.includes("."))) Reflect.deleteProperty(target, key.replace("-=", ""));
    else if (key.includes(".")) {
      const [head = "", ...rest] = key.split(".");
      target[head] ??= {};
      applyUpdate(/** @type {Data} */ (target[head]), { [rest.join(".")]: value });
    } else if (isPlain(value) && isPlain(at)) applyUpdate(at, value);
    else target[key] = structuredClone(value);
  }
}

/**
 * Writes one value at a dotted path, the objects on the way made where they are missing.
 * @param {Data} target
 * @param {string} path
 * @param {unknown} value
 */
export function setPath(target, path, value) {
  const keys = path.split(".");
  const last = keys.pop() ?? "";
  let at = target;
  for (const key of keys) {
    at[key] ??= {};
    at = /** @type {Data} */ (at[key]);
  }
  at[last] = value;
}

/**
 * Lays an update payload over a document, each path's value whole: no merge.
 * @param {Data} target
 * @param {Data} patch
 */
export function applyPatch(target, patch) {
  for (const [path, value] of Object.entries(patch)) setPath(target, path, value);
}

/**
 * A copy of stored data with an update payload laid over it.
 * @template {Data} T
 * @param {T} source
 * @param {Data} patch
 * @returns {T}
 */
export function applied(source, patch) {
  const out = structuredClone(source);
  applyPatch(out, structuredClone(patch));
  return out;
}
