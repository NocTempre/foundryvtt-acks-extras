// @ts-check
/* global game */
/**
 * The world figure that stores the Disguise proficiency's figures, from the
 * `disguise` document: the figure keeper (`rules/figure-keeper.mjs`)
 * recomputes it when the table is written and at the first lowest-GM `ready`
 * after an update, and `disguise-rule.mjs` reads it. `module.mjs` imports this
 * file for that registration alone. `disguise-rule.mjs` owns the figure's id
 * and setting, so this file imports it and never the reverse. A table that is
 * not imported stores a null rule (`ABSENT.BLANK`), and the stored setting
 * being null means "never computed".
 */
import { MODULE_ID } from "./constants.mjs";
import { DISGUISE_DOC, DISGUISE_FIGURE, DISGUISE_TABLE, SETTING_DISGUISE_RULE, disguiseTableRule } from "./disguise-rule.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { WorldFigure } from "./rules/world-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/**
 * The world's setting store as this file registers into it: the module's own keys are not in Foundry's setting types.
 * @typedef {{register: (scope: string, key: string, data: object) => unknown}} SettingStore
 */

/** @returns {SettingStore} the game's settings */
const settingStore = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/** The four Disguise figures. */
class DisguiseRuleFigure extends WorldFigure {
  id = DISGUISE_FIGURE;

  version = 2;

  tables = { [DISGUISE_DOC]: [DISGUISE_TABLE] };

  absent = ABSENT.BLANK;

  /** @override */
  install() {
    settingStore().register(MODULE_ID, SETTING_DISGUISE_RULE, { scope: "world", config: false, type: Object, default: {} });
  }

  /** @override */
  computeWorld() {
    return { rule: disguiseTableRule() };
  }
}

/** The Disguise figure, registered with the keeper. */
export const disguiseRuleFigure = figureKeeper.register(new DisguiseRuleFigure());
