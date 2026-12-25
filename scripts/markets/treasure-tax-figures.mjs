// @ts-check
/**
 * Registers the tax on found treasure as an instance figure of every location,
 * recomputed as its tables are written (`lib/rules/figure-keeper.mjs`).
 */
import { ABSENT } from "../lib/rules/stored-figure.mjs";
import { instanceFigure } from "../lib/rules/instance-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { LOCATION_TYPE } from "../location/constants.mjs";
import { CITY_TRAVEL_DOC } from "./engine/gate-toll-figure.mjs";
import { TREASURE_FIGURE, TREASURE_TABLES, treasureFromTables } from "./engine/treasure-tax-figure.mjs";

// Its version above the first computes it once in a world whose locations carry none.
figureKeeper.register(
  instanceFigure({
    id: TREASURE_FIGURE,
    version: 2,
    documentName: "Actor",
    flagKey: TREASURE_FIGURE,
    applies: (actor) => actor.type === LOCATION_TYPE,
    tables: { [CITY_TRAVEL_DOC]: Object.values(TREASURE_TABLES) },
    absent: ABSENT.BLANK,
    compute: () => treasureFromTables(),
  }),
);
