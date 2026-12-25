// @ts-check
/* global document, foundry, game */
/**
 * A map's own encounters, on the scene's settings: the table that answers
 * anywhere on it no zone does, whether nothing is rolled on it, and the figures
 * of the check. A city map's is its incident list, read by range with what it
 * adds after dark and the band it hands to the district the party is in.
 * Every control is named for its flag, so the scene config's own Save writes them.
 */
import { MODULE_ID, FLAG_BATTLEMAP, LANG_PREFIX } from "./constants.mjs";
import { sceneSetup } from "./scene-setup.mjs";
import { encounterFacts } from "../formation/encounter-use.mjs";
import { drawTableFields } from "../lib/table-rows.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { ENCOUNTER_FIGURES, heldEncounters, heldIncidents } from "./scene-encounters.mjs";

/** @typedef {import("./scene-encounters.mjs").FlagHolder} FlagHolder */

const SCENE_CONFIG_PREFIX = `${LANG_PREFIX}.sceneConfig`;
const loc = makeLoc(SCENE_CONFIG_PREFIX);

/** The form name a battlemap flag field is submitted under, the path core's own Save writes it to. */
export const setupField = (/** @type {string} */ key) => `flags.${MODULE_ID}.${FLAG_BATTLEMAP}.${key}`;

/** The figures a map's travel system has no use for. */
const UNREAD = Object.freeze({ journey: ["encounterEvery", "dungeonLevel"], other: ["dayThrows", "nightThrows"] });

const figureField = (/** @type {{name: string, label: string, value: unknown, hint?: string, min?: string}} */ { name, label, value, hint = "", min = "0" }) =>
  `<label class="acks-extras-battlemap-figure"${hint ? ` data-tooltip-text="${esc(hint)}"` : ""}>${esc(label)}
    <input type="number"${min ? ` min="${min}"` : ""} step="1" name="${setupField(name)}" value="${Number(value) || ""}"></label>`;

/** The figures of a map that is no city, an encounter zone's own by name and by label. */
function encounterFigures(/** @type {Record<string, unknown>} */ held, /** @type {boolean} */ journey) {
  const unread = journey ? UNREAD.journey : UNREAD.other;
  return ENCOUNTER_FIGURES.filter((key) => !unread.includes(key)).map((key) => {
    const field = `ACKS-FORMATION.ENCOUNTER_ZONE.FIELDS.${key}`;
    return figureField({ name: `encounters.${key}`, label: game.i18n.localize(`${field}.label`), hint: game.i18n.localize(`${field}.hint`), value: held[key] });
  });
}

/** The figures of a city's list; a blank one submits null, which `sceneIncidents` reads as silent. */
const incidentFigures = (/** @type {Record<string, unknown>} */ held) => [
  figureField({ name: "incidents.afterDark", label: loc("incidentAfterDark"), value: held["afterDark"], min: "" }),
  figureField({ name: "incidents.bandFrom", label: loc("incidentBand"), value: held["bandFrom"], min: "1" }),
  figureField({ name: "incidents.bandTo", label: loc("incidentBandTo"), value: held["bandTo"], min: "1" }),
];

/**
 * The row of a map's own table: the socket, over the hidden fields it is saved by, and the figures.
 * @param {FlagHolder} scene
 */
export function sceneTableRow(scene) {
  const { mapSystem } = /** @type {{mapSystem: string | null}} */ (sceneSetup(scene));
  const city = mapSystem === "settlement";
  const record = city ? "incidents" : "encounters";
  const held = city ? heldIncidents(scene) : heldEncounters(scene);
  const text = (/** @type {string} */ key) => (typeof held[key] === "string" ? held[key] : "");
  const choice = { uuid: text("tableUuid"), noRoll: held["noRoll"] === true, rows: text("tableRows") };
  const figures = city ? incidentFigures(held) : encounterFigures(held, mapSystem === "journey");
  const row = document.createElement("div");
  row.className = "acks-extras-battlemap-row acks-extras-battlemap-encounters";
  const drawn = foundry.utils.parseHTML(`<div><div class="hidden">
      <document-tags name="${setupField(`${record}.tableUuid`)}" type="RollTable" single value="${esc(choice.uuid)}"></document-tags>
      <input type="checkbox" name="${setupField(`${record}.noRoll`)}"${choice.noRoll ? " checked" : ""}>
      <input type="text" name="${setupField(`${record}.tableRows`)}" value="${esc(choice.rows)}">
    </div>
    <div data-table-choice></div>
    <div class="acks-extras-battlemap-figures">${figures.join("")}</div>
    <p class="hint">${esc(loc(`${record}Hint`))}</p></div>`);
  row.replaceChildren(.../** @type {HTMLElement} */ (drawn).childNodes);
  const [uuid, noRoll, rows] = /** @type {HTMLInputElement[]} */ ([...row.querySelectorAll(".hidden > *")]);
  const place = /** @type {HTMLElement | null} */ (row.querySelector("[data-table-choice]"));
  if (place && uuid && noRoll) {
    // A city's list is read by range with its after-dark figure, so no rows of it are assigned.
    drawTableFields(place, { uuid, noRoll, rows: rows ?? null }, choice, { legend: loc(record), empty: loc(`${record}Empty`), facts: city ? null : encounterFacts() });
  }
  return row;
}
