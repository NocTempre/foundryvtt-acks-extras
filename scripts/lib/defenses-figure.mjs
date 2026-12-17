// @ts-check
/* global game */
/**
 * The world figure that stores resistance's two figures and their page, from
 * the `defenses` document: the figure keeper (`rules/figure-keeper.mjs`)
 * recomputes it when the table is written and at the first lowest-GM `ready`
 * after an update, and `defenses.mjs` reads it. `module.mjs` imports this file
 * for that registration alone. `defenses.mjs` owns the figure's id and setting,
 * so this file imports it and never the reverse. A figure the table does not
 * give stores null (`ABSENT.BLANK`): a null member means "not imported", and
 * the stored setting being null means "never computed".
 */
import { MODULE_ID } from "./constants.mjs";
import { DEFENSES_DOC, DEFENSES_FIGURE, RESISTANCE_TABLE, SETTING_RESISTANCE, resistanceTableFigures } from "./defenses.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { WorldFigure } from "./rules/world-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/**
 * The world's setting store as this file registers into it: the module's own keys are not in Foundry's setting types.
 * @typedef {{register: (scope: string, key: string, data: object) => unknown}} SettingStore
 */

/** @returns {SettingStore} the game's settings */
const settingStore = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/** Resistance's two figures. */
class ResistanceFigure extends WorldFigure {
  id = DEFENSES_FIGURE;

  version = 2;

  tables = { [DEFENSES_DOC]: [RESISTANCE_TABLE] };

  absent = ABSENT.BLANK;

  /** @override */
  install() {
    settingStore().register(MODULE_ID, SETTING_RESISTANCE, { scope: "world", config: false, type: Object, default: {} });
  }

  /** @override */
  computeWorld() {
    return resistanceTableFigures();
  }
}

/** The resistance figure, registered with the keeper. */
export const resistanceFigure = figureKeeper.register(new ResistanceFigure());
