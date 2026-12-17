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
import { InstanceFigure } from "./rules/instance-figure.mjs";
import { figureKeeper } from "./rules/figure-keeper.mjs";

/** The load rule of every monster actor. */
class MonsterLoadFigure extends InstanceFigure {
  id = "monsterLoad";

  /** Starts at 2 so a world whose monsters carry none computes it once, at the first lowest-GM `ready`. */
  version = 2;

  tables = { [LOAD_DOC]: [LOAD_RULE_TABLE] };

  absent = ABSENT.BLANK;

  /** @override */
  documentName = "Actor";

  /** @override */
  flagKey = MONSTER_LOAD_FLAG;

  /**
   * @param {import("./rules/instance-figure.mjs").InstanceDoc} actor
   * @returns {boolean} whether the actor is a monster
   * @override
   */
  applies(actor) {
    return actor.type === ACTOR_TYPE.monster;
  }

  /**
   * @returns {object} the load rule, the same for every monster
   * @override
   */
  compute() {
    return loadFigureFromTables();
  }
}

/** The monster load figure, registered with the keeper. */
export const monsterLoad = figureKeeper.register(new MonsterLoadFigure());
