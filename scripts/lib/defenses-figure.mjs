// @ts-check
/**
 * Resistance's two figures and their page as an instance figure: each
 * character and monster actor stores them at `flags["acks-extras"].resistance`,
 * from the `defenses` document, and `defenses.mjs` reads the actor. The figure
 * keeper (`rules/figure-keeper.mjs`) stamps a new actor in its own create and
 * recomputes every actor when the table is written. A figure the table does not
 * give stores null (`ABSENT.BLANK`): a null member means "not imported".
 * `module.mjs` imports this file for that registration alone.
 */
import { DEFENSES_DOC, DEFENSES_FIGURE, RESISTANCE_TABLE, resistanceTableFigures } from "./defenses.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { instanceFigure } from "./rules/instance-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/** The resistance figure, registered with the keeper; version 3 so a world whose actors carry none computes it once, at the first lowest-GM `ready`. */
export const resistanceFigure = figureKeeper.register(
  instanceFigure({
    id: DEFENSES_FIGURE,
    version: 3,
    documentName: "Actor",
    flagKey: DEFENSES_FIGURE,
    applies: (actor) => actor.type === ACTOR_TYPE.character || actor.type === ACTOR_TYPE.monster,
    tables: { [DEFENSES_DOC]: [RESISTANCE_TABLE] },
    absent: ABSENT.BLANK,
    compute: () => resistanceTableFigures(),
  }),
);
