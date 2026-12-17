// @ts-check
/* global game */
/**
 * The world figure that stores the monster load rule, the default attribute
 * score and the load rule's page, read from the `monsters` document's
 * `loadRule` and `defaultScore` tables. The figure keeper recomputes it when
 * one of them is written and at the first lowest-GM `ready` after an update;
 * `load-rule.mjs` reads it where the tables are not in hand. `module.mjs`
 * imports this file for that registration alone. A table not imported stores
 * null members.
 */
import { MODULE_ID } from "./constants.mjs";
import { LOAD_DOC, LOAD_FIGURE, LOAD_TABLES, SETTING_MONSTER_AT_REST, loadFigureFromTables } from "./load-rule.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { WorldFigure } from "./rules/world-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/**
 * The world's setting store as this file registers into it: the module's own keys are not in Foundry's setting types.
 * @typedef {{register: (scope: string, key: string, data: object) => unknown}} SettingStore
 */

/** The load rule and the default score. */
class MonsterAtRestFigure extends WorldFigure {
  id = LOAD_FIGURE;

  version = 1;

  tables = { [LOAD_DOC]: [...LOAD_TABLES] };

  absent = ABSENT.BLANK;

  /** @override */
  install() {
    const settings = /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));
    settings.register(MODULE_ID, SETTING_MONSTER_AT_REST, { scope: "world", config: false, type: Object, default: {} });
  }

  /** @override */
  computeWorld() {
    return loadFigureFromTables();
  }
}

/** The monster-at-rest figure, registered with the keeper. */
export const monsterAtRest = figureKeeper.register(new MonsterAtRestFigure());
