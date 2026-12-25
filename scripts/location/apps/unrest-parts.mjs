// @ts-check
/* global foundry */
/** What the pages of the unrest window share: the row a control stands in, the rooms their lists offer, and how a figure is read. */
import { LOCATION_TYPE } from "../constants.mjs";
import { allPlaces } from "../../lib/place.mjs";
import { descendantUuids } from "../../lib/place-logic.mjs";
import { docOf, numOrNull } from "../../lib/util.mjs";
import { LAIR } from "../unrest/fields.mjs";
import { whoIn } from "../unrest/store.mjs";

/** @typedef {import("../unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("../unrest/fields.mjs").Lair} Lair */
/** @typedef {{documentName?: string, type?: string, name?: string, uuid?: string}} Dropped */
/** @typedef {{part: string, at: string, key: string, index: string, sub: string}} FieldName the parts of a field's name: the list, the row, its part, which of them, the figure */
/** @typedef {{uuid: string, name: string, img: string, caption: string}} Offered */
/** @typedef {{id: string, uuid: string, name: string, line: string, img: string}} ListRow a row of `unrest-list.hbs` */

export const isActor = (/** @type {object} */ doc) => /** @type {Dropped} */ (doc).documentName === "Actor";
export const isPlace = (/** @type {object} */ doc) => /** @type {Dropped} */ (doc).type === LOCATION_TYPE;
/** A figure as typed, never under zero; null for a blank. */
export const number = (/** @type {unknown} */ value) => {
  const n = numOrNull(value);
  return n === null ? null : Math.max(0, n);
};
/** The id of the row a control stands in. */
export const idAt = (/** @type {HTMLElement} */ target) => /** @type {HTMLElement | null} */ (target.closest("[data-id]"))?.dataset["id"] ?? "";
/** The picture of a document, "" for none. */
export const imgOf = (/** @type {string} */ uuid) => /** @type {{img?: string} | null} */ (docOf(uuid))?.img ?? "";

/**
 * A lair nothing is stated of.
 * @param {string} uuid
 * @returns {Lair}
 */
export const blankLair = (uuid) => ({ id: foundry.utils.randomID(), uuid, name: "", who: "", minds: null, way: "", feet: null, needs: null, needsFor: "", state: LAIR.asleep });

/**
 * The rooms of a place, in the order of their names, each with who it holds.
 * @param {UnrestPlace} place
 * @returns {Offered[]}
 */
export const placesIn = (place) => [...descendantUuids(place.uuid, /** @type {Parameters<typeof descendantUuids>[1]} */ (/** @type {unknown} */ (allPlaces())))].flatMap((uuid) => {
  const room = /** @type {{name: string, img?: string} | null} */ (docOf(uuid));
  return room ? [{ uuid, name: room.name, img: room.img ?? "", caption: whoIn(blankLair(uuid)) }] : [];
}).toSorted((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

/**
 * The rooms of a place that hold somebody.
 * @param {UnrestPlace} place
 */
export const roomsIn = (place) => placesIn(place).filter(({ caption }) => caption);
