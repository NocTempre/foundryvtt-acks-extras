/**
 * The world figure the markets store: the city gate's toll and duty from the
 * `cityTravel` document's `gateTolls` table (`engine/gate-toll-figure.mjs`
 * reads it). The figure keeper recomputes it when the table is written and at
 * the first lowest-GM `ready` after an update; the module imports this file
 * for that registration alone. It stores an object of nulls where the table is
 * not imported (`ABSENT.BLANK`), so a null member means "not imported" and no
 * stored value means "never computed".
 */
/* global game */
import { MODULE_ID } from "../lib/constants.mjs";
import { ABSENT } from "../lib/rules/stored-figure.mjs";
import { WorldFigure } from "../lib/rules/world-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { CITY_TRAVEL_DOC, GATE_TOLLS_FIGURE, GATE_TOLLS_TABLE, SETTING_GATE_TOLLS, gateTollsFromTable } from "./engine/gate-toll-figure.mjs";

/** The gate's toll and duty: `{toll, duty, cite}`, members null where the table does not read. */
class GateTollsFigure extends WorldFigure {
  id = GATE_TOLLS_FIGURE;

  version = 2;

  tables = { [CITY_TRAVEL_DOC]: [GATE_TOLLS_TABLE] };

  absent = ABSENT.BLANK;

  install() {
    game.settings.register(MODULE_ID, SETTING_GATE_TOLLS, { scope: "world", config: false, type: Object, default: {} });
  }

  computeWorld() {
    return gateTollsFromTable();
  }
}

/** The gate figure, registered with the keeper. */
export const gateTollsFigure = figureKeeper.register(new GateTollsFigure());
