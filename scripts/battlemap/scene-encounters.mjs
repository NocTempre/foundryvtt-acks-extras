// @ts-check
/**
 * What a map says of encounters anywhere on it, read off its battlemap flag.
 * Pure: a wrong or missing value reads as nothing said.
 */
import { FLAG_BATTLEMAP, MODULE_ID } from "./constants.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";

/** @typedef {{getFlag?: (scope: string, key: string) => unknown}} FlagHolder */

/** The figures a map states for its encounters, named as an encounter zone names them. */
export const ENCOUNTER_FIGURES = Object.freeze(["dungeonLevel", "encounterEvery", "dayThrows", "nightThrows", "encounterTarget", "encounterTargetNight"]);

/**
 * One record of the map's flag, {} where there is none.
 * @param {FlagHolder | null | undefined} scene
 * @param {string} key
 * @returns {Record<string, unknown>}
 */
function record(scene, key) {
  const flag = scene?.getFlag?.(MODULE_ID, FLAG_BATTLEMAP);
  const held = isRecord(flag) ? flag[key] : null;
  return isRecord(held) ? held : {};
}

export const heldEncounters = (/** @type {FlagHolder | null | undefined} */ scene) => record(scene, "encounters");
export const heldIncidents = (/** @type {FlagHolder | null | undefined} */ scene) => record(scene, "incidents");

const whole = (/** @type {unknown} */ n) => Math.max(0, Math.trunc(Number(n)) || 0);
const text = (/** @type {unknown} */ held) => (typeof held === "string" ? held : "");

/**
 * What the map says of encounters, in an encounter zone's own field names, or
 * null where it says nothing. A city map's list is `sceneIncidents`, never
 * this. Checks by day or by night make its cadence End Day's.
 * @param {FlagHolder | null | undefined} scene
 * @returns {Record<string, unknown> | null}
 */
export function encountersOf(scene) {
  const held = heldEncounters(scene);
  const figures = Object.fromEntries(ENCOUNTER_FIGURES.map((key) => [key, whole(held[key])]));
  const tableUuid = text(held["tableUuid"]);
  const noRoll = held["noRoll"] === true;
  if (!tableUuid && !noRoll && Object.values(figures).every((n) => n === 0)) return null;
  return { ...figures, tableUuid, noRoll, tableRows: text(held["tableRows"]), journeyCadence: figures["dayThrows"] || figures["nightThrows"] ? "periods" : "" };
}

/** Whether a city map is marked "No roll" as a whole. */
export const cityIsQuiet = (/** @type {FlagHolder | null | undefined} */ scene) => heldIncidents(scene)["noRoll"] === true;
