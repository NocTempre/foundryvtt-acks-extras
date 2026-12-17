// @ts-check
/**
 * A value two parts of one render share, built once for the render. A window
 * holds one per shared piece of work and reads it with `_rulesShared`.
 * @template T
 * @public
 */
export class RenderMemo {
  /** @type {{serial: number, value: T} | null} */
  #held = null;

  /**
   * The value of render `serial`, built by `compute` the first time it is asked for in that render.
   * @param {number} serial the window's render count
   * @param {() => T} compute
   * @returns {T}
   */
  get(serial, compute) {
    if (this.#held?.serial !== serial) this.#held = { serial, value: compute() };
    return this.#held.value;
  }
}
