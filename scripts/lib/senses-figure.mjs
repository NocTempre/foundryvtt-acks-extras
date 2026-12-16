// @ts-check
/* global game */
/**
 * The world figure that stores Night Vision's multiple and the shadowy and
 * default dark-sense reaches, from the `senses` document: the figure keeper
 * (`rules/figure-keeper.mjs`) recomputes it when a table is written and at the
 * first lowest-GM `ready` after an update, and `senses.mjs` reads it.
 * `module.mjs` imports this file for that registration alone. `senses.mjs`
 * owns the figure's id and setting, so this file imports it and never the
 * reverse. A reach the tables do not give stores null (`ABSENT.BLANK`): a null
 * member means "not imported", and the stored setting being null means "never
 * computed".
 */
import { MODULE_ID } from "./constants.mjs";
import { LIGHTLESS_DEFAULT_TABLE, NIGHT_VISION_TABLE, SENSES_DOC, SENSES_FIGURE, SETTING_SENSE_REACH, SHADOWY_SENSES_TABLE, senseTableFigures } from "./senses.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { WorldFigure } from "./rules/world-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/**
 * The world's setting store as this file registers into it: the module's own keys are not in Foundry's setting types.
 * @typedef {{register: (scope: string, key: string, data: object) => unknown}} SettingStore
 */

/** @returns {SettingStore} the game's settings */
const settingStore = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/** The three sense reaches. */
class SenseReachFigure extends WorldFigure {
  id = SENSES_FIGURE;

  version = 2;

  tables = { [SENSES_DOC]: [NIGHT_VISION_TABLE, SHADOWY_SENSES_TABLE, LIGHTLESS_DEFAULT_TABLE] };

  absent = ABSENT.BLANK;

  /** @override */
  install() {
    settingStore().register(MODULE_ID, SETTING_SENSE_REACH, { scope: "world", config: false, type: Object, default: {} });
  }

  /** @override */
  computeWorld() {
    return senseTableFigures();
  }
}

/** The sense figure, registered with the keeper. */
export const senseReach = figureKeeper.register(new SenseReachFigure());
