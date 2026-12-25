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
    if (key.startsWith("-=") || value instanceof Deletion) Reflect.deleteProperty(target, key.replace("-=", ""));
    else if (key.includes(".")) {
      const [head = "", ...rest] = key.split(".");
      target[head] ??= {};
      applyUpdate(/** @type {Data} */ (target[head]), { [rest.join(".")]: value });
    } else if (isPlain(value) && isPlain(at)) applyUpdate(at, value);
    else target[key] = structuredClone(value);
  }
}
