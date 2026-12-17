// @ts-check
import { readMark, readsSince } from "../tables.mjs";

/**
 * A value two parts of one render share, built once for the render. A window
 * holds one per shared piece of work and reads it with `_rulesShared`. A value
 * is not kept once a read of a pending table has been logged since its compute
 * began, so the next part builds it again and meets the same read.
 * @template T
 * @public
 */
export class RenderMemo {
  /** @type {{serial: number, mark: number, value: T} | null} */
  #held = null;

  /**
   * The value of render `serial`, built by `compute` the first time it is asked for in that render.
   * @param {number} serial the window's render count
   * @param {() => T} compute
   * @returns {T}
   */
  get(serial, compute) {
    const held = this.#held;
    if (held?.serial === serial && readsSince(held.mark).length === 0) return held.value;
    const mark = readMark();
    const value = compute();
    this.#held = { serial, mark, value };
    return value;
  }
}
