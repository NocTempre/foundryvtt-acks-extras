// @ts-check
/* global game */
/**
 * The world figure that stores the carrying figures, from three documents: the
 * weight of a man-sized body (`capacity`), how many magic rings one wearer
 * benefits from (`wearSlots`) and the carriers listed under each retrieval cost
 * (`gearAccess`), each with where it came from. The figure keeper
 * (`rules/figure-keeper.mjs`) recomputes it when one of the tables is written
 * and at the first lowest-GM `ready` after an update; `capacity.mjs` and
 * `vocab.mjs` read it. `module.mjs` imports this file for that registration
 * alone. `vocab.mjs` owns the figure's id and setting, so this file imports it
 * and never the reverse. A table that is not imported stores a null figure
 * (`ABSENT.BLANK`): a null member means "not imported", and the stored setting
 * being null means "never computed".
 */
import { MODULE_ID } from "./constants.mjs";
import { CAPACITY_DOC, RIDER_BODY_TABLE, riderBodyTableFigure } from "./capacity.mjs";
import { CARRY_FIGURE, GEAR_ACCESS_DOC, RETRIEVAL_TABLE, RING_CAPACITY_TABLE, SETTING_CARRY_RULES, WEAR_SLOTS_DOC, retrievalTableFigure, ringCapacityTableFigure } from "./vocab.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { WorldFigure } from "./rules/world-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/**
 * The world's setting store as this file registers into it: the module's own keys are not in Foundry's setting types.
 * @typedef {{register: (scope: string, key: string, data: object) => unknown}} SettingStore
 */

/** @returns {SettingStore} the game's settings */
const settingStore = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/** The man-sized body, the ring capacity and the retrieval words. */
class CarryRulesFigure extends WorldFigure {
  id = CARRY_FIGURE;

  version = 2;

  tables = {
    [CAPACITY_DOC]: [RIDER_BODY_TABLE],
    [WEAR_SLOTS_DOC]: [RING_CAPACITY_TABLE],
    [GEAR_ACCESS_DOC]: [RETRIEVAL_TABLE],
  };

  absent = ABSENT.BLANK;

  /** @override */
  install() {
    settingStore().register(MODULE_ID, SETTING_CARRY_RULES, { scope: "world", config: false, type: Object, default: {} });
  }

  /** @override */
  computeWorld() {
    return {
      [RIDER_BODY_TABLE]: riderBodyTableFigure(),
      [RING_CAPACITY_TABLE]: ringCapacityTableFigure(),
      [RETRIEVAL_TABLE]: retrievalTableFigure(),
    };
  }
}

/** The carry figure, registered with the keeper. */
export const carryRules = figureKeeper.register(new CarryRulesFigure());
