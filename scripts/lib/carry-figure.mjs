// @ts-check
/**
 * The carrying figures as an instance figure: each character, monster, animal
 * and group actor (any that can ride or be carried) stores, at `flags["acks-extras"].carryRules`, the weight of a man-sized body
 * (`capacity`), how many magic rings one wearer benefits from (`wearSlots`) and
 * the carriers listed under each retrieval cost (`gearAccess`), each with where
 * it came from. `capacity.mjs` and `vocab.mjs` read the actor (an owned item
 * reads its owner). The figure keeper (`rules/figure-keeper.mjs`) stamps a new
 * actor in its own create and recomputes every actor when one of the tables is
 * written. A table that is not imported stores a null member
 * (`ABSENT.BLANK`). `module.mjs` imports this file for that registration alone.
 */
import { CAPACITY_DOC, RIDER_BODY_TABLE, riderBodyTableFigure } from "./capacity.mjs";
import { ANIMAL_TYPE, GROUP_TYPE } from "./constants.mjs";
import { ACTOR_TYPE, CARRY_FIGURE, GEAR_ACCESS_DOC, RETRIEVAL_TABLE, RING_CAPACITY_TABLE, WEAR_SLOTS_DOC, retrievalTableFigure, ringCapacityTableFigure } from "./vocab.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { instanceFigure } from "./rules/instance-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/** The carry figure, registered with the keeper; version 3 so a world whose actors carry none computes it once, at the first lowest-GM `ready`. */
export const carryRules = figureKeeper.register(
  instanceFigure({
    id: CARRY_FIGURE,
    version: 3,
    documentName: "Actor",
    flagKey: CARRY_FIGURE,
    applies: (actor) => [ACTOR_TYPE.character, ACTOR_TYPE.monster, ANIMAL_TYPE, GROUP_TYPE].includes(String(actor.type)),
    tables: {
      [CAPACITY_DOC]: [RIDER_BODY_TABLE],
      [WEAR_SLOTS_DOC]: [RING_CAPACITY_TABLE],
      [GEAR_ACCESS_DOC]: [RETRIEVAL_TABLE],
    },
    absent: ABSENT.BLANK,
    compute: () => ({
      [RIDER_BODY_TABLE]: riderBodyTableFigure(),
      [RING_CAPACITY_TABLE]: ringCapacityTableFigure(),
      [RETRIEVAL_TABLE]: retrievalTableFigure(),
    }),
  }),
);
