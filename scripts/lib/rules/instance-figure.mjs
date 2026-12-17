// @ts-check
/* global game */
/**
 * A stored figure the instances of one document type carry (`stored-figure.mjs`,
 * `docs/lib/DECISIONS.md`, 2026-12-17): an actor stores the figure its readers
 * need under `flags["acks-extras"].<flagKey>`, computed from the rules tables
 * when it is created and again when a table is written, and a reader reads the
 * instance alone and never a table.
 *
 * A subclass declares what `StoredFigure` asks (`id`, `version`, `tables`,
 * `absent`) and:
 * - `documentName`: the world document type, `"Actor"`;
 * - `flagKey`: the key under the module's flags;
 * - `applies(doc)`: whether an instance of the type carries the figure;
 *
 * and defines `compute`. `targets` is the world collection filtered by
 * `applies`. The keeper (`figure-keeper.mjs`) stamps a new instance in its own
 * create at no extra write (`preCreate<Doc>`) when the tables are in hand, and
 * otherwise runs a pass on the one seat it picks. A value has the same members
 * every time (a blank member is `null`), since an update merges into the stored
 * object; a figure of arrays stores a whole array. Foundry-free but for `game`.
 */
import { MODULE_ID } from "../constants.mjs";
import { StoredFigure } from "./stored-figure.mjs";

/**
 * A world document an instance figure lives on.
 *
 * @typedef {import("./stored-figure.mjs").FigureDoc & {pack?: string | null, flags?: Record<string, Record<string, unknown> | undefined>, updateSource?: (data: object) => unknown}} InstanceDoc
 */

/**
 * The world's collections as this file reads them: `game.collections` is keyed by document name.
 * @typedef {{collections?: {get: (name: string) => Iterable<InstanceDoc> | undefined}}} CollectionStore
 */

/** The figure of the instances of one document type; see the file header. */
export class InstanceFigure extends StoredFigure {
  /** The world document type the figure lives on; a subclass sets it. */
  documentName = "";

  /** The key under `flags["acks-extras"]` the figure is stored at; a subclass sets it. */
  flagKey = "";

  /**
   * Whether `doc` carries the figure.
   * @param {InstanceDoc} _doc
   * @returns {boolean}
   */
  applies(_doc) {
    throw new Error(`InstanceFigure: ${this.constructor.name} does not define applies(doc)`);
  }

  /**
   * @returns {Iterable<InstanceDoc>} the world's documents of the type that `applies`
   * @override
   */
  targets() {
    const collection = /** @type {CollectionStore} */ (/** @type {unknown} */ (game)).collections?.get(this.documentName);
    return [...(collection ?? [])].filter((doc) => this.applies(doc));
  }

  /**
   * @param {InstanceDoc} doc
   * @returns {unknown} the figure `doc` stores, `undefined` where it stores none
   * @override
   */
  read(doc) {
    return doc?.flags?.[MODULE_ID]?.[this.flagKey];
  }

  /**
   * @param {InstanceDoc} doc
   * @param {unknown} value
   * @returns {object | null} the update that stores `value` (`undefined` removes it), null where `doc` already stores it
   * @override
   */
  update(doc, value) {
    if (!this.differs(doc, value)) return null;
    const key = value === undefined ? `-=${this.flagKey}` : this.flagKey;
    return { flags: { [MODULE_ID]: { [key]: value === undefined ? null : value } } };
  }
}
