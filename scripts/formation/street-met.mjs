// @ts-check
/* global Hooks */
/**
 * What a city's street throw does with what it met: the creatures are offered
 * to the Judge on a card of their own, and the street's card has a button that
 * opens the encounter board to choose another encounter.
 */
import { ENCOUNTER_DRAWN } from "./constants.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";

/** @typedef {{entry?: string | null, fault?: string, results?: unknown[]}} Incident `results` are the table rows it ended on, where they are known */

const loc = makeLoc("ACKS-FORMATION");

/** The button on a street's card that opens the encounter board (`encounter-street.mjs`); none without a party. */
export const chooseLine = (/** @type {{id: string} | null} */ formation) => (formation
  ? `<button type="button" class="acks-extras-street-choose" data-formation-id="${esc(formation.id)}">${loc("settlement.card.choose")}</button>`
  : "");

/**
 * Offer the creatures each incident names, counted, on a card of their own (`encounter-lines-run.mjs`).
 * @param {object | null} formation
 * @param {(Incident | null)[]} incidents
 */
export function tellMet(formation, incidents) {
  if (!formation) return;
  const hooks = /** @type {{callAll: (name: string, data: object) => unknown}} */ (/** @type {unknown} */ (Hooks));
  for (const incident of incidents) {
    const { entry, fault, results = [] } = incident ?? {};
    if (!entry || fault) continue;
    hooks.callAll(ENCOUNTER_DRAWN, { formation, results: results.length > 0 ? results : [{ name: "", description: entry }], distance: null, base: "" });
  }
}
