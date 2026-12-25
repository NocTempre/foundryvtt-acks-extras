// @ts-check
/**
 * The row keys of a party's override boards that hold more than one throw a
 * body: which throw, and whose. A relayed press is held to the bodies its
 * sender may change by reading the key back (`mayEditKeyed`).
 */
import { mayEditThrow } from "./membership.mjs";
import { editedThrow, savedChange } from "../lib/throw-dialog.mjs";

/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdits} ThrowEdits */

/**
 * One row's key.
 * @param {string} what
 * @param {string} actorId
 */
export const keyOf = (what, actorId) => `${what}:${actorId}`;

/**
 * Whether this user may change the throw a key names: a body's own, by `mayEditThrow`.
 * @param {unknown} formation
 * @param {unknown} user
 * @returns {(key: string) => boolean}
 */
export const mayEditKeyed = (formation, user) => (key) => mayEditThrow(formation, user, key.slice(key.indexOf(":") + 1));

/**
 * One body's throw with its saved change and its edit applied, both named by the same id.
 * @param {ThrowEdits} edits
 * @param {string} id  the throw's, as its row's key and its saved change are named
 * @param {{id: string}} actor
 * @param {{modifier?: number, target: number|null}} figures  as worked out
 */
export const keyedThrow = (edits, id, actor, figures) => editedThrow(figures, edits[keyOf(id, actor.id)] ?? null, savedChange(actor, id));
