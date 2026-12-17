/**
 * The city gate's toll and duty as an instance figure: each location actor
 * stores `{toll, duty, cite}` at `flags["acks-extras"].gateTolls`, read from the
 * `cityTravel` document's `gateTolls` table (`engine/gate-toll-figure.mjs`).
 * The figure keeper recomputes it when the table is written and stamps a new
 * location in its own create; the module imports this file for that
 * registration alone. A table that is not imported stores an object of nulls
 * (`ABSENT.BLANK`), so a null member means "not imported".
 */
import { ABSENT } from "../lib/rules/stored-figure.mjs";
import { instanceFigure } from "../lib/rules/instance-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { LOCATION_TYPE } from "../location/constants.mjs";
import { CITY_TRAVEL_DOC, GATE_TOLLS_FIGURE, GATE_TOLLS_TABLE, gateTollsFromTable } from "./engine/gate-toll-figure.mjs";

/** The gate figure, registered with the keeper; version 3 so a world whose locations carry none computes it once, at the first lowest-GM `ready`. */
export const gateTollsFigure = figureKeeper.register(
  instanceFigure({
    id: GATE_TOLLS_FIGURE,
    version: 3,
    documentName: "Actor",
    flagKey: GATE_TOLLS_FIGURE,
    applies: (actor) => actor.type === LOCATION_TYPE,
    tables: { [CITY_TRAVEL_DOC]: [GATE_TOLLS_TABLE] },
    absent: ABSENT.BLANK,
    compute: () => gateTollsFromTable(),
  }),
);
