// @ts-check
/**
 * Foundry's Collection as the importer's suites need it: a Map whose iteration yields its values.
 * @template K, V
 * @augments {Map<K, V>}
 */
export class Coll extends Map {
  /** @returns {MapIterator<V>} */
  // @ts-expect-error -- a Map iterates pairs; Foundry's Collection iterates values
  [Symbol.iterator]() {
    return this.values();
  }

  /** @type {(fn: (value: V) => unknown) => V|undefined} */
  find(fn) {
    return Array.from(this.values()).find(fn);
  }

  /** @type {(fn: (value: V) => unknown) => V[]} */
  filter(fn) {
    return Array.from(this.values()).filter(fn);
  }

  /** @type {(fn: (value: V) => unknown) => boolean} */
  some(fn) {
    return Array.from(this.values()).some(fn);
  }

  /**
   * @template T
   * @param {(value: V) => T} fn
   * @returns {T[]}
   */
  map(fn) {
    return Array.from(this.values()).map(fn);
  }
}
