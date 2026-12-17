// @ts-check
/**
 * The Disguise proficiency's figures as an instance figure: each character and
 * monster actor stores them at `flags["acks-extras"].disguiseRule`, from the
 * `disguise` document, and `disguise-rule.mjs` reads the actor. The figure
 * keeper (`rules/figure-keeper.mjs`) stamps a new actor in its own create and
 * recomputes every actor when the table is written. A table that is not
 * imported stores a blank rule (`ABSENT.BLANK`). `module.mjs` imports this file
 * for that registration alone.
 */
import { BLANK_DISGUISE, DISGUISE_DOC, DISGUISE_FIGURE, DISGUISE_TABLE, disguiseTableRule } from "./disguise-rule.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { instanceFigure } from "./rules/instance-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/** The Disguise figure, registered with the keeper; version 3 so a world whose actors carry none computes it once, at the first lowest-GM `ready`. */
export const disguiseRuleFigure = figureKeeper.register(
  instanceFigure({
    id: DISGUISE_FIGURE,
    version: 3,
    documentName: "Actor",
    flagKey: DISGUISE_FIGURE,
    applies: (actor) => actor.type === ACTOR_TYPE.character || actor.type === ACTOR_TYPE.monster,
    tables: { [DISGUISE_DOC]: [DISGUISE_TABLE] },
    absent: ABSENT.BLANK,
    compute: () => disguiseTableRule() ?? BLANK_DISGUISE,
  }),
);
