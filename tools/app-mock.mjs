// @ts-check
/** @typedef {Record<string, unknown>} Bag */

/** An application that draws nothing and counts its renders; `instances` lists every one made. */
export class CountedApplication {
  /** @type {CountedApplication[]} */
  static instances = [];

  /** @type {Bag} */
  static DEFAULT_OPTIONS = {};

  constructor(/** @type {Bag} */ options = {}) {
    const own = /** @type {typeof CountedApplication} */ (this.constructor);
    this.options = { ...own.DEFAULT_OPTIONS, ...options };
    this.rendered = 0;
    this.closed = false;
    this.element = { nodeType: 1, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => null };
    own.instances.push(this);
  }

  /** @returns {Promise<Bag>} */
  _prepareContext(/** @type {Bag} */ _options) { return Promise.resolve({}); }

  /** @returns {unknown} */
  _onFirstRender(/** @type {Bag} */ _context, /** @type {Bag} */ _options) { return null; }

  /** @returns {unknown} */
  _onRender(/** @type {Bag} */ _context, /** @type {Bag} */ _options) { return null; }

  /** @returns {unknown} */
  _onClose(/** @type {Bag} */ _options) { return null; }

  async render() {
    if (!this.rendered) await this._onFirstRender({}, {});
    this.rendered++;
    this.last = await this._prepareContext({});
    this._onRender({}, {});
  }

  /** @returns {Promise<void>} */
  close() {
    if (!this.closed) {
      this.closed = true;
      this._onClose({});
    }
    return Promise.resolve();
  }
}
