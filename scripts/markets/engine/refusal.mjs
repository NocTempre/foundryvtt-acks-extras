/* global game */
/**
 * The shown text of an engine refusal and of an availability status. The
 * engine's codes are API and stay; a code whose only content is that a table
 * is not imported has no string, so the text is "" and the caller shows
 * nothing: no toast, no line.
 */
import { LANG } from "../constants.mjs";
import { reasonShown } from "../../lib/greyed.mjs";

/** Refusal codes that only say a table is not imported. `tablesUnloaded`, a table in the compendium that did not load, is not one: it has its line. */
const BLANK_REFUSALS = new Set(["tablesMissing", "noRates", "noCharacteristics", "printedMissing"]);

/** Refusals that state a fact, which no right click passes. */
const FACTS = new Set(["untradeable"]);

/**
 * The localized message for a refusal code, or "" for a code that only says a
 * table is not imported. A rule the Judge may pass (`passable`) says how.
 * @param {string} code - the engine's `error`
 * @param {object} [data] - the result, spread into the string's placeholders
 * @param {string} [scope] - `trade.error` or `identify.error`
 */
export function refusalText(code, data = {}, scope = "trade.error") {
  if (BLANK_REFUSALS.has(code)) return "";
  const text = game.i18n.format(`${LANG}.${scope}.${code}`, { remaining: 0, table: "", crowd: "", hold: "", ability: "", ...data });
  return data.passable ? reasonShown(text) : text;
}

/** The label of an availability answer, or "" where its tables are not imported. */
export function availabilityText(avail) {
  return avail.status === "tablesMissing" ? "" : game.i18n.format(`${LANG}.availability.${avail.status}`, avail);
}

/**
 * Why a rule greys a control before its press, as this seat reads it, or "" where nothing refuses it.
 * @param {object | null | undefined} rule - what the engine's own rule answered
 * @returns {string}
 */
export function whyShut(rule) {
  const { error } = /** @type {{error?: string}} */ (rule ?? {});
  return error ? refusalText(error, { ...rule, passable: !FACTS.has(error) }) : "";
}
