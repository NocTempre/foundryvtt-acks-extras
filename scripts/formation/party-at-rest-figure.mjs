// @ts-check
/**
 * The party's at-rest figures as an instance figure: each party actor stores
 * `{marchFrontageFeet, wideFrontageFeet, rankIntervalFeet, restInterval,
 * ancillaryHours}` at `flags["acks-extras"].atRest`, read from the `formation`
 * document's tables and the `travel` document's expedition table
 * (`at-rest.mjs` reads it). The figure keeper (`lib/rules/figure-keeper.mjs`)
 * stamps a new party actor in its own create and recomputes every party actor
 * when one of the tables is written. Each member is a positive number or null:
 * a figure not imported stores null (`ABSENT.BLANK`).
 * `module.mjs` imports this file for that registration alone.
 */
import { optTable } from "../lib/tables.mjs";
import { positiveFigure } from "../lib/util.mjs";
import { ABSENT } from "../lib/rules/stored-figure.mjs";
import { instanceFigure } from "../lib/rules/instance-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { FORMATION_DOC_ID } from "../importer/formation-binding.mjs";
import { EXPEDITION_TABLE, TRAVEL_DOC, expeditionFigures } from "../lib/movement-scales.mjs";
import { PARTY_TYPE } from "./constants.mjs";
import { AT_REST_FLAG, FORMATION_AT_REST_KEYS } from "./at-rest.mjs";

/** The party figure, registered with the keeper; version 2 so a world whose party actors carry none computes it once, at the first lowest-GM `ready`. */
export const partyAtRest = figureKeeper.register(
  instanceFigure({
    id: "partyAtRest",
    version: 2,
    documentName: "Actor",
    flagKey: AT_REST_FLAG,
    applies: (actor) => actor.type === PARTY_TYPE,
    tables: { [FORMATION_DOC_ID]: [...FORMATION_AT_REST_KEYS], [TRAVEL_DOC]: [EXPEDITION_TABLE] },
    absent: ABSENT.BLANK,
    compute: () => ({
      ...Object.fromEntries(FORMATION_AT_REST_KEYS.map((key) => [key, positiveFigure(optTable(FORMATION_DOC_ID, key))])),
      ancillaryHours: expeditionFigures().ancillaryHours,
    }),
  }),
);
