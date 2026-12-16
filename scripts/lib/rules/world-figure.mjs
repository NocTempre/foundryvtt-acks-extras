// @ts-check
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

/** @typedef {import("./stored-figure.mjs").FigureDoc} FigureDoc */

/** @typedef {import("./stored-figure.mjs").FigureDeclared} FigureDeclared */

/**
 * The world's setting store as this file reads it: the module's own keys are not in Foundry's setting types.
 * @typedef {object} SettingStore
 * @property {(scope: string, key: string) => unknown} get
 * @property {(scope: string, key: string, value: unknown) => Promise<unknown>} set
 */

/** @returns {SettingStore} the game's settings */
function settingStore() {
  return /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));
}

/**
 * The one target of a world figure. It is no document: a world figure is stored
 * through `WorldFigure#store`, so its `update` is never the write.
 * @type {Readonly<FigureDoc>}
 */
export const WORLD = Object.freeze({
  id: "world",
  name: "the world",
  update: () => Promise.reject(new Error("a world figure is stored through its setting, not through a document")),
});

/**
 * The setting key of the world figure `id`: `figure<Id>`.
 * @param {string} id
 * @returns {string}
 */
export const worldFigureKey = (id) => `figure${id.charAt(0).toUpperCase()}${id.slice(1)}`;

/**
 * The value the world figure `id` stores, or null where it was never computed
 * or no setting is registered to read.
 * @param {string} id
 * @returns {object|null}
 */
export function storedWorldFigure(id) {
  try {
    const stored = settingStore().get(MODULE_ID, worldFigureKey(id));
    return /** @type {{value?: object | null} | null | undefined} */ (stored)?.value ?? null;
  } catch {
    return null;
  }
}

/** The figure of the world; see the file header. */
export class WorldFigure extends StoredFigure {
  /**
   * The id the subclass declares.
   * @returns {string}
   */
  #figureId() {
    return /** @type {StoredFigure & FigureDeclared} */ (/** @type {unknown} */ (this)).id;
  }

  /**
   * Register the figure's setting; the keeper calls it once, at `init`. A
   * subclass registers `worldFigureKey(id)` itself, the key held in a string
   * constant, since the settings reference reads every registered key from
   * source: world scope, `config: false`, `type: Object`, `default: {}`.
   */
  install() {
    console.error(`${MODULE_ID} | ${this.constructor.name} registers no setting for the "${this.#figureId()}" figure`);
  }

  /** @returns {Iterable<FigureDoc>} the world, the figure's one target */
  targets() {
    return [WORLD];
  }

  // eslint-disable-next-line jsdoc/require-returns-check -- abstract: the base throws and a subclass returns the figure
  /**
   * The figure's value, a plain object read from the tables the keeper has loaded.
   * @returns {object}
   */
  computeWorld() {
    throw new Error(`WorldFigure: ${this.constructor.name} does not define computeWorld()`);
  }

  /** @returns {object} the figure's value */
  compute() {
    return this.computeWorld();
  }

  /** @returns {object | undefined} the stored value, absent before the first pass */
  read() {
    return storedWorldFigure(this.#figureId()) ?? undefined;
  }

  /**
   * @param {FigureDoc} _world
   * @param {unknown} value
   * @returns {{value: unknown} | null} the setting's new content, null where it already holds the value
   */
  update(_world, value) {
    return JSON.stringify(this.read() ?? null) === JSON.stringify(value ?? null) ? null : { value: value ?? null };
  }

  /**
   * One setting write; resolves to 1 where it wrote, 0 where it failed or the value stood.
   * @param {Array<[FigureDoc, unknown]>} pairs
   * @returns {Promise<number>}
   */
  async store(pairs) {
    const value = pairs.at(0)?.[1];
    try {
      const data = this.update(WORLD, value);
      if (!data) return 0;
      await settingStore().set(MODULE_ID, worldFigureKey(this.#figureId()), data);
      return 1;
    } catch (err) {
      console.error(`${MODULE_ID} | the "${this.#figureId()}" figure could not be stored`, err);
      return 0;
    }
  }
}
