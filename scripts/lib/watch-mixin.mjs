/* global Hooks, foundry */
/**
 * A window that draws again when other documents change. The window lists the
 * hooks it watches as `[hook, test]` pairs; the mixin registers them with the
 * window's first render, folds a burst of matching changes into one render of
 * the window while it is open, and takes the hooks off when it closes.
 *
 * A window watching only its own document needs none of this: core redraws a
 * document sheet through the document's `apps`.
 */

/** How long a burst of watched changes settles before the one render, in milliseconds. A window with its own figure sets `static WATCH_SETTLE_MS`. */
export const WATCH_SETTLE_MS = 60;

/**
 * Watch hooks for a window. `Base` is a `HandlebarsApplicationMixin` over an
 * ApplicationV2. The window overrides `_watchList`, and where a render is not
 * the answer to a change, `_watchDraw` and `_watchLive`.
 */
export function WatchMixin(Base) {
  return class WatchApplication extends Base {
    /** The hook ids the window holds, as `[hook, id]`. */
    #hooks = [];

    /** The debounced draw a matching change calls, made when the watch starts. */
    #soon = null;

    /**
     * The hooks to watch, read once when the watch starts, so a test closes over
     * the window. An entry is `[hook, test, act]`: `test` is handed the hook's
     * arguments and answers whether the change matters (absent, every one does);
     * it may also note state the draw reads. `act` is absent to draw after the
     * settle, or `"close"` to close the window at once, for a document it shows
     * that is gone.
     * @returns {Array<[string, ((...args: any[]) => unknown)|null|undefined, ("close")?]>}
     */
    _watchList() {
      return [];
    }

    /** What a settled burst does while the window is live: draw again. */
    _watchDraw() {
      return this.render();
    }

    /** Whether the window is open to draw. */
    _watchLive() {
      return this.rendered;
    }

    /**
     * Register the watch; a second call does nothing until the window closes. The
     * first render calls it, and a window that must not miss a change made during
     * its first draw calls it earlier.
     */
    _watchStart() {
      if (this.#hooks.length) return;
      this.#soon ??= foundry.utils.debounce(() => {
        if (this._watchLive()) this._watchDraw();
      }, this.constructor.WATCH_SETTLE_MS ?? WATCH_SETTLE_MS);
      for (const [hook, test, act] of this._watchList()) {
        const respond = act === "close" ? () => this.close() : this.#soon;
        this.#hooks.push([hook, Hooks.on(hook, (...args) => {
          if (!test || test(...args)) respond();
        })]);
      }
    }

    /** @override */
    async _onFirstRender(context, options) {
      await super._onFirstRender?.(context, options);
      this._watchStart();
    }

    /** @override */
    async _onClose(options) {
      for (const [hook, id] of this.#hooks) Hooks.off(hook, id);
      this.#hooks = [];
      await super._onClose?.(options);
    }
  };
}
