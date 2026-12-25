// @ts-check
/**
 * What an actor's abilities add to the places of a chosen repertoire at each
 * level (Expanded Repertoire, RR p. 110), after stacking. A conditioned row, or
 * one that is not the holder's own, is not counted.
 */
import { cookbookId, itemCite } from "../lib/library.mjs";
import { consumedRows, resolveStacking, stackingPart } from "../lib/typed-modifiers.mjs";
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{label: string, value: number, cite: string}} PlacePart An ability's name, what it adds and its page. */
/** @typedef {{item: Item.Implementation, value: number | null, spec: {condition?: string, appliesTo?: string, stacksWith?: string[], notStacksWith?: string[]}}} PlaceRow */

/**
 * @param {Actor.Implementation} actor
 * @returns {PlacePart[]}
 */
export function repertoireParts(actor) {
  const rows = /** @type {PlaceRow[]} */ (/** @type {unknown} */ (consumedRows(actor, "repertoirePlaces")));
  const parts = rows
    .filter(({ spec, value }) => Boolean(value) && !spec.condition && (!spec.appliesTo || spec.appliesTo === "self"))
    .map(({ item, spec, value }) => {
      const extras = /** @type {{provides?: string[]} | undefined} */ (/** @type {unknown} */ (item.getFlag(MODULE_ID, "extras")));
      return stackingPart({ value: value ?? 0, label: item.name, cite: itemCite(/** @type {never} */ (item)), ref: { id: cookbookId(/** @type {never} */ (item)), provides: extras?.provides ?? [] }, stacksWith: spec.stacksWith ?? [], notStacksWith: spec.notStacksWith ?? [] });
    });
  const stacked = /** @type {{kept: PlacePart[]}} */ (/** @type {unknown} */ (resolveStacking(parts)));
  return stacked.kept.map(({ label, value, cite }) => ({ label, value, cite }));
}
