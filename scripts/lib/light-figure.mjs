// @ts-check
/* global game */
/**
 * The world figure that stores each light kind's `{bright, dim, turns}`, from
 * the `light` document: the figure keeper (`rules/figure-keeper.mjs`)
 * recomputes it when the table is written and at the first lowest-GM `ready`
 * after an update, and `light.mjs` reads it. `module.mjs` imports this file
 * for that registration alone. `light.mjs` owns the figure's id and setting, so
 * this file imports it and never the reverse. A kind the table does not give
 * stores nulls (`ABSENT.BLANK`): a null member means "not imported", and the
 * stored setting being null means "never computed". The figure carries the
 * table's page under `cites`, so a tooltip's cite loads no table.
 */
import { MODULE_ID } from "./constants.mjs";
import { LIGHT_DOC, LIGHT_FIGURE, LIGHT_KINDS, LIGHT_TABLE, SETTING_LIGHT_KINDS, lightTableCite, lightTableFigures } from "./light.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { WorldFigure } from "./rules/world-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/**
 * The world's setting store as this file registers into it: the module's own keys are not in Foundry's setting types.
 * @typedef {{register: (scope: string, key: string, data: object) => unknown}} SettingStore
 */

/** @returns {SettingStore} the game's settings */
const settingStore = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/** The stored shape's version: the keeper recomputes a figure stored at an older one once, which gives it its `cites`. */
const FIGURE_VERSION = 3;

/** The light figure of every kind. */
class LightKindsFigure extends WorldFigure {
  id = LIGHT_FIGURE;

  version = FIGURE_VERSION;

  tables = { [LIGHT_DOC]: [LIGHT_TABLE] };

  absent = ABSENT.BLANK;

  /** @override */
  install() {
    settingStore().register(MODULE_ID, SETTING_LIGHT_KINDS, { scope: "world", config: false, type: Object, default: {} });
  }

  /** @override */
  computeWorld() {
    return { ...Object.fromEntries(LIGHT_KINDS.map((kind) => [kind, lightTableFigures(kind)])), cites: { [LIGHT_TABLE]: lightTableCite() } };
  }
}

/** The light figure, registered with the keeper. */
export const lightKinds = figureKeeper.register(new LightKindsFigure());
