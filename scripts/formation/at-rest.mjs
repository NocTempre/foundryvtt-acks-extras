/**
 * The figures the formation's objects read at rest, as the world stores them:
 * the column's three frontage figures and the rest interval (`formationAtRest`),
 * and the day's ancillary hours (`expeditionAtRest`), each recomputed from the
 * rules tables by the figure keeper (`at-rest-figures.mjs`) and read here
 * without a table read. A reader at rest (a column's spacing, a fresh day's
 * slots, a rest check) never loads a table for them.
 *
 * Until the keeper has computed a figure, the stored value is null. Then a
 * reader answers from the table where it is in hand (`inHand`, which starts no
 * load), and answers null where it is not: `known` says which. A WRITER at rest
 * (a trail's bound, a fresh day's slots stored in a record, an environment
 * sweep) writes nothing derived from a figure that is not `known`, since the
 * null stands for "not computed yet" and not for "not imported". A command has
 * its tables in hand, so the table answers.
 *
 * Imports only lib leaves, so `constants.mjs` and every reader of it may import
 * this file without a cycle.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { inHand, optTable } from "../lib/tables.mjs";
import { positiveFigure } from "../lib/util.mjs";
import { storedWorldFigure } from "../lib/rules/world-figure.mjs";
import { LIGHT_SENSE_SETTINGS } from "../lib/token-sync.mjs";
import { FORMATION_DOC_ID } from "../importer/formation-binding.mjs";
import { EXPEDITION_TABLE, TRAVEL_DOC, expeditionFigures } from "../lib/movement-scales.mjs";

/** The id of the figure that stores the formation figures. */
export const FORMATION_FIGURE = "formationAtRest";

/** The id of the figure that stores the expedition figures. */
export const EXPEDITION_FIGURE = "expeditionAtRest";

/** The `formation` tables the stored formation figure reads, each a figure of its own name. */
export const FORMATION_AT_REST_KEYS = Object.freeze(["marchFrontageFeet", "wideFrontageFeet", "rankIntervalFeet", "restInterval"]);

/** The setting of the formation figure, `worldFigureKey(FORMATION_FIGURE)` written out. */
export const SETTING_FORMATION_AT_REST = "figureFormationAtRest";

/** The setting of the expedition figure, `worldFigureKey(EXPEDITION_FIGURE)` written out. */
export const SETTING_EXPEDITION_AT_REST = "figureExpeditionAtRest";

/** The full keys of the stored figures a column or a day reads, as a `createSetting`/`updateSetting` hook names them: the two above and the light and sense figures (`lib/token-sync.mjs`). */
export const AT_REST_SETTINGS = Object.freeze([...[SETTING_FORMATION_AT_REST, SETTING_EXPEDITION_AT_REST].map((key) => `${MODULE_ID}.${key}`), ...LIGHT_SENSE_SETTINGS]);

/**
 * One stored formation figure: a positive number, or null where the table is
 * not imported (computed) or the figure has not been computed and its table is
 * not in hand.
 * @param {typeof FORMATION_AT_REST_KEYS[number]} key
 * @returns {number|null}
 */
export function atRestFormation(key) {
  const stored = storedWorldFigure(FORMATION_FIGURE);
  if (stored) return stored[key] ?? null;
  return inHand(FORMATION_DOC_ID, [key]) ? positiveFigure(optTable(FORMATION_DOC_ID, key)) : null;
}

/** Whether the formation figures are computed, or their tables are in hand: a null `atRestFormation` then means "not imported". */
export function atRestFormationKnown() {
  return Boolean(storedWorldFigure(FORMATION_FIGURE)) || inHand(FORMATION_DOC_ID, FORMATION_AT_REST_KEYS);
}

/** The ancillary hours of a day, stored as the expedition table gives them, or null; read as `atRestFormation` is. */
export function atRestAncillaryHours() {
  const stored = storedWorldFigure(EXPEDITION_FIGURE);
  if (stored) return stored.ancillaryHours ?? null;
  return inHand(TRAVEL_DOC, [EXPEDITION_TABLE]) ? expeditionFigures().ancillaryHours : null;
}

/** Whether the ancillary hours are computed, or their table is in hand. */
export function atRestAncillaryKnown() {
  return Boolean(storedWorldFigure(EXPEDITION_FIGURE)) || inHand(TRAVEL_DOC, [EXPEDITION_TABLE]);
}
