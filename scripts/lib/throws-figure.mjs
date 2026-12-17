// @ts-check
/* global game */
/**
 * The world figure that stores the throws' printed figures, from the `throws`
 * document: the natural-die edges, the size step of a saving throw and each
 * table's page. The figure keeper (`rules/figure-keeper.mjs`) recomputes it when
 * a table is written and at the first lowest-GM `ready` after an update, and
 * `throws.mjs` reads it. `module.mjs` imports this file for that registration
 * alone. `throws.mjs` owns the figure's id and setting, so this file imports it
 * and never the reverse. A figure the tables do not give stores null
 * (`ABSENT.BLANK`): a null member means "not imported", and the stored setting
 * being null means "never computed".
 */
import { MODULE_ID } from "./constants.mjs";
import { SETTING_THROW_EDGES, SIZE_STEP_TABLE, THROWS_DOC, THROWS_FIGURE, THROW_TABLE, throwTableFigures } from "./throws.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { WorldFigure } from "./rules/world-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/**
 * The world's setting store as this file registers into it: the module's own keys are not in Foundry's setting types.
 * @typedef {{register: (scope: string, key: string, data: object) => unknown}} SettingStore
 */

/** @returns {SettingStore} the game's settings */
const settingStore = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/** The natural-die edges and the size step. */
class ThrowEdgesFigure extends WorldFigure {
  id = THROWS_FIGURE;

  version = 2;

  tables = { [THROWS_DOC]: [THROW_TABLE, SIZE_STEP_TABLE] };

  absent = ABSENT.BLANK;

  /** @override */
  install() {
    settingStore().register(MODULE_ID, SETTING_THROW_EDGES, { scope: "world", config: false, type: Object, default: {} });
  }

  /** @override */
  computeWorld() {
    return throwTableFigures();
  }
}

/** The throws figure, registered with the keeper. */
export const throwEdges = figureKeeper.register(new ThrowEdgesFigure());
