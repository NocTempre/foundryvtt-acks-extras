// @ts-check
/**
 * The monster load rule as an instance figure: each monster actor stores
 * `{maxMultiple, speedShare, cite}`, read from the `monsters` document's
 * `loadRule` table (`load-rule.mjs`), so the capacity and the load bar of a
 * creature read the actor and no table. The figure keeper
 * (`rules/figure-keeper.mjs`) stamps a new monster in its own create and
 * recomputes every monster when the table is written. A rule not imported
 * stores nulls (`ABSENT.BLANK`): the actor then states no ceiling and no speed
 * share. `module.mjs` imports this file for that registration alone.
 */
import { LOAD_DOC, LOAD_RULE_TABLE, MONSTER_LOAD_FLAG, loadFigureFromTables } from "./load-rule.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { ABSENT } from "./rules/stored-figure.mjs";
import { instanceFigure } from "./rules/instance-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/** The monster load figure, registered with the keeper; version 2 so a world whose monsters carry none computes it once, at the first lowest-GM `ready`. */
export const monsterLoad = figureKeeper.register(
  instanceFigure({
    id: "monsterLoad",
    version: 2,
    documentName: "Actor",
    flagKey: MONSTER_LOAD_FLAG,
    applies: (actor) => actor.type === ACTOR_TYPE.monster,
    tables: { [LOAD_DOC]: [LOAD_RULE_TABLE] },
    absent: ABSENT.BLANK,
    compute: () => loadFigureFromTables(),
  }),
);
