// @ts-check
/* global game */
/**
 * The world setting that plays a rule by its erratum where a book disagrees
 * with itself (`docs/importer/ERRATA.md`). Off, the written rule applies. A
 * misprint with one right reading is read past at import and never asks here.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { escape as esc, makeLoc } from "./util.mjs";

const loc = makeLoc(LANG_PREFIX);

/** @typedef {{id: string, says: string}} Erratum its entry in `docs/importer/ERRATA.md`, and what the written rule gives, localized */

/** World setting: whether rules are played by their errata. */
export const SETTING_ERRATA = "useErrata";

/**
 * Whether the world plays by the errata.
 * @returns {boolean}
 */
export function errataOn() {
  const settings = /** @type {{get: (scope: string, key: string) => unknown}} */ (game.settings);
  return settings.get(MODULE_ID, SETTING_ERRATA) === true;
}

/**
 * The mark of a figure an erratum gave: the same chip wherever the figure
 * stands, its hover saying what the written rule gives and which entry it is.
 * @param {Erratum} erratum
 * @returns {string} HTML
 */
export const errataMark = ({ id, says }) =>
  `<span class="acks-extras-frame__chip is-errata" data-tooltip-text="${esc(`${says} ${loc("errata.entry", { id })}`)}">${esc(loc("errata.mark"))}</span>`;
