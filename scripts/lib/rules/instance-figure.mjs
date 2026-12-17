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
 * otherwise runs a pass on the one seat it picks. An update replaces the stored
 * object whole, so a member a recompute no longer holds does not stay; a blank
 * member is `null`. Foundry-free but for `game`.
 *
 * `instanceFigure({...})` declares one such figure in a few lines, with no
 * class. A figure on `ChatMessage` stamps a card, and its `targets` are the
 * cards of its kind that carry no stamp, so a table write never rewrites a
 * posted card.
 */
import { MODULE_ID } from "../constants.mjs";
import { StoredFigure } from "./stored-figure.mjs";
import { replaced, unset } from "../util.mjs";
import { isRecord } from "../sheet-rows.mjs";

/**
 * A world document an instance figure lives on.
 *
 * @typedef {import("./stored-figure.mjs").FigureDoc & {type?: string, pack?: string | null, flags?: Record<string, Record<string, unknown> | undefined>, updateSource?: (data: object) => unknown}} InstanceDoc
 */

/**
 * The world's collections as this file reads them: `game.collections` is keyed by document name.
 * @typedef {{collections?: {get: (name: string) => Iterable<InstanceDoc> | undefined}}} CollectionStore
 */

/**
 * The figure `doc` stores at `flagKey` under the module's flags, null where it stores none. Takes any value, so a reader's caller holding an untyped document needs no cast.
 * @param {unknown} doc
 * @param {string} flagKey
 * @returns {Record<string, unknown> | null}
 */
export function storedFigure(doc, flagKey) {
  const flags = isRecord(doc) ? doc["flags"] : null;
  const mine = isRecord(flags) ? flags[MODULE_ID] : null;
  const stored = isRecord(mine) ? mine[flagKey] : null;
  return isRecord(stored) ? stored : null;
}

/** The document type whose stamp is written once, at its creation: a posted card is never rewritten by a table write. */
const STAMPED_ONCE = "ChatMessage";

/** The figure of the instances of one document type; see the file header. */
export class InstanceFigure extends StoredFigure {
  /** The world document type the figure lives on; a subclass sets it. */
  documentName = "";

  /** The key under `flags["acks-extras"]` the figure is stored at; a subclass sets it. */
  flagKey = "";

  /**
   * Whether `doc` carries the figure; a subclass says which documents do, and by default none does.
   * @param {InstanceDoc} _doc
   * @returns {boolean}
   */
  applies(_doc) {
    return false;
  }

  /**
   * @returns {Iterable<InstanceDoc>} the world's documents of the type that `applies`
   * @override
   */
  targets() {
    const collection = /** @type {CollectionStore} */ (/** @type {unknown} */ (game)).collections?.get(this.documentName);
    const kind = [...(collection ?? [])].filter((doc) => this.applies(doc));
    return this.documentName === STAMPED_ONCE ? kind.filter((doc) => this.read(doc) === undefined) : kind;
  }

  /**
   * @param {InstanceDoc} doc
   * @returns {unknown} the figure `doc` stores, `undefined` where it stores none
   * @override
   */
  read(doc) {
    return doc.flags?.[MODULE_ID]?.[this.flagKey];
  }

  /**
   * @param {InstanceDoc} doc
   * @param {unknown} value
   * @returns {object | null} the update that stores `value` whole (`undefined` removes it), null where `doc` already stores it
   * @override
   */
  update(doc, value) {
    if (!this.differs(doc, value)) return null;
    return { flags: { [MODULE_ID]: { [this.flagKey]: value === undefined ? unset() : replaced(value) } } };
  }
}

/**
 * What `instanceFigure` takes: the keeper's declarations (`id`, `version`,
 * `tables`, `absent`), the document and flag the figure lives at, and the two
 * functions of a figure.
 * @typedef {object} InstanceDeclaration
 * @property {string} id
 * @property {number} version
 * @property {string} documentName
 * @property {string} flagKey
 * @property {(doc: InstanceDoc) => boolean} applies
 * @property {Record<string, string[]>} tables
 * @property {string} absent one of `ABSENT`
 * @property {string[]} [after] the figures whose stored value `compute` reads (`figure-keeper.mjs`)
 * @property {(doc: InstanceDoc) => unknown} compute
 */

/** @typedef {InstanceFigure & {id: string, version: number, tables: Record<string, string[]>, absent: string, after?: string[]}} DeclaredFigure */

/**
 * The instance figure a declaration describes, for `figureKeeper.register`.
 * @param {InstanceDeclaration} declaration
 * @returns {DeclaredFigure}
 */
export function instanceFigure(declaration) {
  const { id, version, documentName, flagKey, applies, tables, absent, after, compute } = declaration;
  return Object.assign(new InstanceFigure(), { id, version, documentName, flagKey, tables, absent, applies, compute, ...(after && { after }) });
}
