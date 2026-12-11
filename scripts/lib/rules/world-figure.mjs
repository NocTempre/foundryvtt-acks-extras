/* global game */
/**
 * A stored figure whose one target is the world: a figure no document of the
 * world carries (a column's frontage, the rest interval, the day's ancillary
 * hours) stored in a world setting of its own, `figure<Id>`, that every seat
 * reads and the figure keeper (`figure-keeper.mjs`) alone writes. A subclass
 * declares `id`, `version`, `tables` and `absent` as `StoredFigure` says, and
 * defines `computeWorld()`, a plain object read from the tables.
 *
 * The setting holds `{}` until the first pass has run and `{value}` after it, so
 * `storedWorldFigure` answers null for a figure never computed, which is not
 * the same as a computed figure of blank members. There is one setting for a
 * figure, so a pass writes one value and needs no write lane. Foundry-free but
 * for `game.settings`, which a try/catch lets an offline suite read as null.
 * This file must not import `figure-keeper.mjs`, which imports the figures.
 */
import { MODULE_ID } from "../constants.mjs";
import { StoredFigure } from "./stored-figure.mjs";

/** The one target of a world figure. */
export const WORLD = Object.freeze({ id: "world", name: "the world" });

/** The setting key of the world figure `id`: `figure<Id>`. */
export const worldFigureKey = (id) => `figure${String(id).charAt(0).toUpperCase()}${String(id).slice(1)}`;

/**
 * The value the world figure `id` stores, or null where it was never computed
 * or no setting is registered to read.
 * @param {string} id
 * @returns {object|null}
 */
export function storedWorldFigure(id) {
  try {
    return game.settings.get(MODULE_ID, worldFigureKey(id))?.value ?? null;
  } catch {
    return null;
  }
}

/** The figure of the world; see the file header. */
export class WorldFigure extends StoredFigure {
  /**
   * Register the figure's setting; the keeper calls it once, at `init`. A
   * subclass registers `worldFigureKey(id)` itself, the key held in a string
   * constant, since the settings reference reads every registered key from
   * source: world scope, `config: false`, `type: Object`, `default: {}`.
   */
  install() {
    console.error(`${MODULE_ID} | ${this.constructor.name} registers no setting for the "${this.id}" figure`);
  }

  targets() {
    return [WORLD];
  }

  /** The figure's value, a plain object read from the tables the keeper has loaded. */
  computeWorld() {
    throw new Error(`WorldFigure: ${this.constructor.name} does not define computeWorld()`);
  }

  compute() {
    return this.computeWorld();
  }

  read() {
    return storedWorldFigure(this.id) ?? undefined;
  }

  update(_world, value) {
    return JSON.stringify(this.read() ?? null) === JSON.stringify(value ?? null) ? null : { value: value ?? null };
  }

  /** One setting write; resolves to 1 where it wrote, 0 where it failed or the value stood. */
  async store(pairs) {
    const [, value] = pairs[0] ?? [];
    try {
      const data = this.update(WORLD, value);
      if (!data) return 0;
      await game.settings.set(MODULE_ID, worldFigureKey(this.id), data);
      return 1;
    } catch (err) {
      console.error(`${MODULE_ID} | the "${this.id}" figure could not be stored`, err);
      return 0;
    }
  }
}
