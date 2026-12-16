/**
 * The two world figures the formation stores (`at-rest.mjs` reads them): the
 * column's frontage and rank interval and the rest interval, from the
 * `formation` document, and the ancillary hours of a day, from the `travel`
 * document's expedition table. The figure keeper (`lib/rules/figure-keeper.mjs`)
 * recomputes each when its table is written and at the first lowest-GM `ready`
 * after an update; the module imports this file for that registration alone.
 *
 * Both store an object of nulls where no table is imported (`ABSENT.BLANK`), so
 * a null member means "not imported" and the stored setting being null means
 * "never computed". Never imports `constants.mjs`: it imports the readers this
 * file's figures feed, and a cycle would read a binding before it exists.
 */
/* global game */
import { MODULE_ID } from "../lib/constants.mjs";
import { optTable } from "../lib/tables.mjs";
import { positiveFigure } from "../lib/util.mjs";
import { ABSENT } from "../lib/rules/stored-figure.mjs";
import { WorldFigure } from "../lib/rules/world-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { FORMATION_DOC_ID } from "../importer/formation-binding.mjs";
import { EXPEDITION_TABLE, TRAVEL_DOC, expeditionFigures } from "../lib/movement-scales.mjs";
import { EXPEDITION_FIGURE, FORMATION_AT_REST_KEYS, FORMATION_FIGURE, SETTING_EXPEDITION_AT_REST, SETTING_FORMATION_AT_REST } from "./at-rest.mjs";

/** The frontage figures and the rest interval, each a positive number or null. */
class FormationAtRestFigure extends WorldFigure {
  id = FORMATION_FIGURE;

  version = 2;

  tables = { [FORMATION_DOC_ID]: [...FORMATION_AT_REST_KEYS] };

  absent = ABSENT.BLANK;

  install() {
    game.settings.register(MODULE_ID, SETTING_FORMATION_AT_REST, { scope: "world", config: false, type: Object, default: {} });
  }

  computeWorld() {
    return Object.fromEntries(FORMATION_AT_REST_KEYS.map((key) => [key, positiveFigure(optTable(FORMATION_DOC_ID, key))]));
  }
}

/** The hours of an ancillary day, a positive number or null. */
class ExpeditionAtRestFigure extends WorldFigure {
  id = EXPEDITION_FIGURE;

  version = 2;

  tables = { [TRAVEL_DOC]: [EXPEDITION_TABLE] };

  absent = ABSENT.BLANK;

  install() {
    game.settings.register(MODULE_ID, SETTING_EXPEDITION_AT_REST, { scope: "world", config: false, type: Object, default: {} });
  }

  computeWorld() {
    return { ancillaryHours: expeditionFigures().ancillaryHours };
  }
}

/** The formation figure, registered with the keeper. */
export const formationAtRest = figureKeeper.register(new FormationAtRestFigure());

/** The expedition figure, registered with the keeper. */
export const expeditionAtRest = figureKeeper.register(new ExpeditionAtRestFigure());
