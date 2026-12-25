// @ts-check
/* global document, Hooks */
/**
 * An encounter zone's table as a socket on its sheet, over core's own three
 * fields for it, which stay in the form and are what is saved.
 */
import { drawTableFields } from "../lib/table-rows.mjs";
import { elementOf, makeLoc } from "../lib/util.mjs";
import { MODULE_ID } from "./constants.mjs";
import { encounterFacts } from "./encounter-use.mjs";
import { ENCOUNTER_ZONE_TYPE } from "./encounter-zone.mjs";

/** @typedef {{isEditable: boolean, document: {type: string, system: {tableUuid: string | null, noRoll: boolean, tableRows: string, dungeonLevel: number}}}} ZoneSheet */

const loc = makeLoc("ACKS-FORMATION");

/** Draw the socket on a zone's sheet; one that can't be edited, or that lacks a field, stays as core drew it. */
function drawOn(/** @type {ZoneSheet} */ { isEditable, document: zone }, /** @type {HTMLElement | null} */ root) {
  if (!isEditable || zone.type !== ENCOUNTER_ZONE_TYPE || !root) return;
  root.querySelector(".acks-extras-zone-table")?.remove();
  const field = (/** @type {string} */ key) => /** @type {HTMLInputElement | null} */ (root.querySelector(`[name="system.${key}"]`));
  const [uuid, noRoll, rows] = [field("tableUuid"), field("noRoll"), field("tableRows")];
  const first = uuid?.closest(".form-group");
  if (!uuid || !noRoll || !rows || !first) {
    console.warn(`${MODULE_ID} | encounter zone: no fields for the table socket`);
    return;
  }
  const place = document.createElement("div");
  place.className = "acks-extras-zone-table";
  first.before(place);
  for (const each of [uuid, noRoll, rows]) each.closest(".form-group")?.classList.add("hidden");
  const { system } = zone;
  drawTableFields(place, { uuid, noRoll, rows }, { uuid: system.tableUuid ?? "", noRoll: system.noRoll, rows: system.tableRows }, {
    legend: loc("ENCOUNTER_ZONE.FIELDS.tableUuid.label"),
    empty: loc("encounterUse.zoneEmpty"),
    facts: encounterFacts({ dungeonLevel: system.dungeonLevel }),
  });
}

/** Draw it whenever a behaviour's sheet is drawn, since ApplicationV2 replaces its parts. */
export const installZoneTableSocket = () => Hooks.on("renderRegionBehaviorConfig", (/** @type {unknown} */ app, /** @type {HTMLElement} */ element) => {
  drawOn(/** @type {ZoneSheet} */ (app), /** @type {HTMLElement | null} */ (elementOf(element)));
});
