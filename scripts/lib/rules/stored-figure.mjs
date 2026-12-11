/**
 * A figure an object at rest stores, computed from rules tables by an update
 * and never by the reader (`docs/lib/DECISIONS.md`, 2026-12-11): the base class
 * a feature subclasses to say where one figure lives, what recomputes it and
 * what a pass does when the tables are gone. `FigureKeeper`
 * (`figure-keeper.mjs`) runs the passes; an update that stores the figure for
 * its own reason (an entry, a toggle) stores it through the figure's own
 * `update`, so the update and the keeper agree on where it lives.
 *
 * A subclass declares, as properties or getters:
 * - `id`: a stable string, the key of the figure's mark;
 * - `version`: an integer, starting at 1 and raised when `compute` changes
 *   meaning, so a module update recomputes what the old code stored;
 * - `tables`: `{docId: [tableId, …]}`, the tables whose write recomputes it. It
 *   only filters the write signal and names what "the compendium holds the
 *   tables" means;
 * - `absent`: what a pass does where the rules compendium holds none of
 *   `tables` (Remove ALL imports), one of `ABSENT`;
 * - `set` (optional): the `RuleSet` whose documents `compute` reads; by default
 *   the documents named in `tables`.
 *
 * and defines `targets`, `compute`, `read` and `update`. Foundry-free.
 */
import { RuleSet } from "./rule-set.mjs";

/**
 * What a pass does for a figure when the rules compendium holds none of its
 * tables. `strip`: remove the stored figure from every target that carries one.
 * `keep`: leave every stored figure as it stands. `blank`: compute from the
 * blank reads and store the result, for a figure that is one part of a larger
 * stored object (the loadout effect) and is never removed whole.
 */
export const ABSENT = Object.freeze({ STRIP: "strip", KEEP: "keep", BLANK: "blank" });

/** Throw for a method a subclass must define. */
const abstract = (figure, name) => {
  throw new Error(`StoredFigure: ${figure.constructor.name} does not define ${name}`);
};

/**
 * The abstract figure. `compute` answers `undefined` for a target the figure
 * does not apply to, which a pass leaves alone; it answers an empty value (`{}`)
 * where the figure applies and is empty, so a stale stored one is replaced.
 */
export class StoredFigure {
  /** @type {RuleSet|undefined} */
  #set;

  /** The rules documents `compute` reads: the documents of `tables`, unless the subclass names its own. */
  get set() {
    this.#set ??= RuleSet.of(Object.keys(this.tables ?? {}), this.id);
    return this.#set;
  }

  /** The world documents the figure lives on, as an array or iterable; read again at every pass. */
  targets() {
    return abstract(this, "targets()");
  }

  /**
   * The figure `doc` should store, read from the tables synchronously (the
   * keeper has loaded the set), or `undefined` where the figure does not apply
   * to it.
   */
  compute(doc) {
    return abstract(this, "compute(doc)");
  }

  /** The figure `doc` stores now, or `undefined` where it stores none. */
  read(doc) {
    return abstract(this, "read(doc)");
  }

  /**
   * The update data that stores `value` on `doc` (core's own field where core
   * has one that means the figure, else `flags["acks-extras"]`), or null where
   * `doc` already stores it. `value` `undefined` is the update that removes the
   * figure. Pure: it writes nothing, so an update that writes for another
   * reason merges it into its own write.
   */
  update(doc, value) {
    return abstract(this, "update(doc, value)");
  }

  /** Awaited once at the start of a pass, after the set loads and before any `compute`; for what `compute` needs beyond the tables. */
  async prepare() {}

  /** Whether `doc`'s stored figure differs from `value`; by default a comparison of `read(doc)` with it, `undefined` and absent alike. */
  differs(doc, value) {
    return JSON.stringify(this.read(doc) ?? null) !== JSON.stringify(value ?? null);
  }

  /**
   * Store the figures a pass found differing. `pairs` is `[[doc, value], …]`; by
   * default each is one `doc.update(this.update(doc, value))`, and a throwing
   * one is logged and blocks no other. A figure that writes through something
   * other than one document's update (an effect created or deleted, a batch per
   * parent) overrides it. Resolves to how many targets it wrote.
   * @param {Array<[object, unknown]>} pairs
   * @returns {Promise<number>}
   */
  async store(pairs) {
    let written = 0;
    for (const [doc, value] of pairs) {
      try {
        const data = this.update(doc, value);
        if (!data) continue;
        await doc.update(data);
        written++;
      } catch (err) {
        console.error(`acks-extras | the "${this.id}" figure could not be stored on ${doc?.name ?? doc?.id ?? "a document"}`, err);
      }
    }
    return written;
  }
}
