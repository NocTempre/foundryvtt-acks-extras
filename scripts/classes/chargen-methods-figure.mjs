// @ts-check
/* global game */
/**
 * The world figure storing the attribute methods a campaign may choose from,
 * as `{key, label}`, so the setting's choices fill without a table load.
 */
import { MODULE_ID } from "./constants.mjs";
import { CHARGEN_DOC, CHARGEN_METHODS_FIGURE, SETTING_CHARGEN_METHODS, variantChoices } from "./chargen-values.mjs";
import { syncMethodChoices } from "./stat-page.mjs";
import { ABSENT } from "../lib/rules/stored-figure.mjs";
import { WorldFigure } from "../lib/rules/world-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";

/**
 * The world's setting store as this file registers into it: the module's own keys are not in Foundry's setting types.
 * @typedef {{register: (scope: string, key: string, data: object) => unknown}} SettingStore
 */

/** @returns {SettingStore} the game's settings */
const settingStore = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/** The one-pool variants the Scores Generator offers beside the printed method. */
class ChargenMethodsFigure extends WorldFigure {
  id = CHARGEN_METHODS_FIGURE;

  version = 2;

  tables = { [CHARGEN_DOC]: ["variants"] };

  absent = ABSENT.BLANK;

  /** @override */
  install() {
    settingStore().register(MODULE_ID, SETTING_CHARGEN_METHODS, {
      scope: "world",
      config: false,
      type: Object,
      default: {},
      onChange: () => {
        syncMethodChoices();
      },
    });
  }

  /** @override */
  computeWorld() {
    return { methods: variantChoices() };
  }
}

/** The chargen methods figure, registered with the keeper. */
export const chargenMethods = figureKeeper.register(new ChargenMethodsFigure());
