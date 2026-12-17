// @ts-check
/* global game, globalThis */
/**
 * The radii a carried light entry stores. A light entry (an actor's
 * `flags["acks-extras"].lights`, or a formation record's `lights`) carries
 * `bright` and `dim` beside its `remaining`, written when the light is struck
 * (`struckLight`, `light.mjs`), so a reader of a carried light (the token's
 * emitted light, the column's, the sheets') reads the entry and never the
 * `light` table. A write to the table recomputes the radii of every existing
 * entry here, through the figure keeper (`rules/figure-keeper.mjs`): the
 * targets are the actors that carry a light plus one target for the formation
 * records, which are written through the formations feature's writer (reached
 * by the shared namespace, since lib does not import a feature). An entry's
 * radii depend on its type alone, so an actor's own update needs no recompute.
 * A kind the table does not give stores nulls (`ABSENT.BLANK`): a blank entry
 * emits nothing, and `remaining` is never touched here.
 * `module.mjs` imports this file for that registration alone.
 */
import { MODULE_ID } from "./constants.mjs";
import { FLAG_LIGHTS, LIGHT_DOC, LIGHT_TABLE, lightTableFigures } from "./light.mjs";
import { ABSENT, StoredFigure } from "./rules/stored-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { positiveFigure } from "./util.mjs";

/** @typedef {import("./rules/stored-figure.mjs").FigureDoc} FigureDoc */
/** @typedef {FigureDoc & {getFlag?: (scope: string, key: string) => unknown}} LightHolder A world actor that may carry lights. */
/** @typedef {{id: string, bright: number | null, dim: number | null}} Radii One entry's stored radii. */
/** @typedef {Record<string, Radii[]>} RecordRadii The radii of every formation record's entries, by formation id. */

/**
 * The formations feature's side of the seam, as published at `acksExtras.formation`.
 * @typedef {object} FormationLights
 * @property {() => Record<string, Array<Record<string, unknown>>>} lightRecords every formation's light entries, by formation id
 * @property {(radii: RecordRadii) => Promise<unknown>} storeLightRadii write radii onto the entries they name
 */

/** The one target that stands for every formation record's lights. */
const RECORDS = Object.freeze({ id: "formationLights", name: "the formations' lights", update: () => Promise.resolve() });

/** @returns {FormationLights | undefined} the formations feature's light seam, where it is loaded */
function formationLights() {
  const space = /** @type {{acksExtras?: {formation?: Partial<FormationLights>}}} */ (/** @type {unknown} */ (globalThis)).acksExtras;
  const api = space?.formation;
  return api?.lightRecords && api.storeLightRadii ? /** @type {FormationLights} */ (api) : undefined;
}

/**
 * @param {unknown} entry
 * @returns {entry is Record<string, unknown> & {id: string}}
 */
const isEntry = (entry) => isRecord(entry) && typeof entry["id"] === "string";

/**
 * The light entries an actor carries on its own flag.
 * @param {LightHolder} actor
 * @returns {Array<Record<string, unknown> & {id: string}>}
 */
function actorEntries(actor) {
  const value = actor.getFlag?.(MODULE_ID, FLAG_LIGHTS);
  return Array.isArray(value) ? value.filter(isEntry) : [];
}

/**
 * The radii entries store now.
 * @param {Array<Record<string, unknown> & {id: string}>} entries
 * @returns {Radii[]}
 */
const storedRadii = (entries) => entries.map((entry) => ({ id: entry.id, bright: positiveFigure(entry["bright"]), dim: positiveFigure(entry["dim"]) }));

/**
 * The radii the table gives each entry by its type.
 * @param {Array<Record<string, unknown> & {id: string}>} entries
 * @returns {Radii[]}
 */
const tableRadii = (entries) =>
  entries.map((entry) => {
    const { bright, dim } = lightTableFigures(entry["type"]);
    return { id: entry.id, bright, dim };
  });

/**
 * The entries with the radii a list names laid on the ones it names.
 * @param {Array<Record<string, unknown> & {id: string}>} entries
 * @param {Radii[]} radii
 * @returns {Array<Record<string, unknown> & {id: string}>}
 */
const withRadii = (entries, radii) =>
  entries.map((entry) => {
    const own = radii.find((candidate) => candidate.id === entry.id);
    return own ? { ...entry, bright: own.bright, dim: own.dim } : entry;
  });

/** The radii of every carried light entry. */
class CarriedLightFigure extends StoredFigure {
  id = "carriedLight";

  /** Starts at 2 so a world whose entries carry no radii has them stored once, at the first lowest-GM `ready`. */
  version = 2;

  tables = { [LIGHT_DOC]: [LIGHT_TABLE] };

  absent = ABSENT.BLANK;

  /**
   * @returns {Iterable<FigureDoc>} the actors that carry a light, and the formation records' target
   * @override
   */
  targets() {
    const actors = [...(game.actors ?? [])].filter((actor) => actorEntries(/** @type {LightHolder} */ (/** @type {unknown} */ (actor))).length > 0);
    return [.../** @type {LightHolder[]} */ (/** @type {unknown} */ (actors)), RECORDS];
  }

  /**
   * @param {LightHolder} doc
   * @returns {Radii[] | RecordRadii} what the table gives each entry the target carries
   * @override
   */
  compute(doc) {
    if (doc !== RECORDS) return tableRadii(actorEntries(doc));
    return this.#recordsOf(tableRadii);
  }

  /**
   * @param {LightHolder} doc
   * @returns {Radii[] | RecordRadii} the radii each entry the target carries stores
   * @override
   */
  read(doc) {
    if (doc !== RECORDS) return storedRadii(actorEntries(doc));
    return this.#recordsOf(storedRadii);
  }

  /**
   * @param {(entries: Array<Record<string, unknown> & {id: string}>) => Radii[]} radiiOf
   * @returns {RecordRadii} `radiiOf` of each formation record's entries, by formation id
   */
  #recordsOf(radiiOf) {
    /** @type {RecordRadii} */
    const radii = {};
    for (const [formationId, entries] of Object.entries(formationLights()?.lightRecords() ?? {})) radii[formationId] = radiiOf(entries.filter(isEntry));
    return radii;
  }

  /**
   * @param {LightHolder} doc
   * @param {Radii[] | RecordRadii} value
   * @returns {object | null} the actor's update that stores the radii on its entries, the records' radii as they stand, null where nothing differs
   * @override
   */
  update(doc, value) {
    if (!this.differs(doc, value)) return null;
    if (doc === RECORDS) return { records: value };
    const radii = /** @type {Radii[]} */ (value);
    return { flags: { [MODULE_ID]: { [FLAG_LIGHTS]: withRadii(actorEntries(doc), radii) } } };
  }

  /**
   * Write each target's radii: an actor's flag, and the formation records in one write through the formations feature.
   * @param {Array<[LightHolder, Radii[] | RecordRadii]>} pairs
   * @returns {Promise<number>} how many targets were written
   * @override
   */
  async store(pairs) {
    let written = 0;
    for (const [doc, value] of pairs) {
      try {
        const data = this.update(doc, value);
        if (!data) continue;
        if (doc === RECORDS) await formationLights()?.storeLightRadii(/** @type {RecordRadii} */ (value));
        else await doc.update(data);
        written++;
      } catch (error) {
        console.error(`${MODULE_ID} | the radii of ${doc.name ?? "a carried light"} could not be stored`, error);
      }
    }
    return written;
  }
}

/** The carried-light figure, registered with the keeper. */
export const carriedLight = figureKeeper.register(new CarriedLightFigure());
