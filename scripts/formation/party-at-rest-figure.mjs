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
import { InstanceFigure } from "../lib/rules/instance-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { FORMATION_DOC_ID } from "../importer/formation-binding.mjs";
import { EXPEDITION_TABLE, TRAVEL_DOC, expeditionFigures } from "../lib/movement-scales.mjs";
import { PARTY_TYPE } from "./constants.mjs";
import { AT_REST_FLAG, FORMATION_AT_REST_KEYS } from "./at-rest.mjs";

/** The at-rest figures of every party actor. */
class PartyAtRestFigure extends InstanceFigure {
  id = "partyAtRest";

  /** Starts at 2 so a world whose party actors carry none computes it once, at the first lowest-GM `ready`. */
  version = 2;

  tables = { [FORMATION_DOC_ID]: [...FORMATION_AT_REST_KEYS], [TRAVEL_DOC]: [EXPEDITION_TABLE] };

  absent = ABSENT.BLANK;

  /** @override */
  documentName = "Actor";

  /** @override */
  flagKey = AT_REST_FLAG;

  /**
   * @param {import("../lib/rules/instance-figure.mjs").InstanceDoc} actor
   * @returns {boolean} whether the actor is a party actor
   * @override
   */
  applies(actor) {
    return actor.type === PARTY_TYPE;
  }

  /**
   * @returns {object} the figures, the same for every party
   * @override
   */
  compute() {
    return {
      ...Object.fromEntries(FORMATION_AT_REST_KEYS.map((key) => [key, positiveFigure(optTable(FORMATION_DOC_ID, key))])),
      ancillaryHours: expeditionFigures().ancillaryHours,
    };
  }
}

/** The party figure, registered with the keeper. */
export const partyAtRest = figureKeeper.register(new PartyAtRestFigure());
