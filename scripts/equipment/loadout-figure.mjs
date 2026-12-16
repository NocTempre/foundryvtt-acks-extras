/* global game */
/**
 * The loadout effect as a stored figure: the module-managed effect on every
 * character, whose changes and ledger are computed from the abilities, the
 * worn gear and the tables the loadout reads (`tables.mjs` `LOADOUT_TABLES`),
 * so core's own AC and attack computation consume them
 * (`effects.mjs` `buildLoadoutParts`).
 *
 * A write of one of those tables recomputes it on every character, on the one
 * seat the figure keeper picks. The keeper stores through `refreshLoadout`, the
 * one writer of the effect, so a pass takes the actor's sync queue and creates,
 * updates or deletes the effect as every other sync does. With the tables gone
 * the pass computes from blank reads (`ABSENT.BLANK`): the parts a table
 * supplied drop out and the abilities' own parts stay. The effect is never
 * removed by a pass for want of a table.
 */
import { StoredFigure, ABSENT } from "../lib/rules/stored-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { MODULE_ID, LOADOUT_PARTS_FLAG } from "./constants.mjs";
import { LOADOUT_TABLES } from "./tables.mjs";
import { buildLoadoutParts, changesHash, findLoadoutEffect, loadoutUpdate } from "./effects.mjs";
import { getLoadout } from "./loadout.mjs";
import { managesLoadout, refreshLoadout } from "./enforce.mjs";
import { rowsSettled } from "./weapon-rows.mjs";

class LoadoutFigure extends StoredFigure {
  id = "loadout";

  version = 1;

  tables = Object.fromEntries(LOADOUT_TABLES.map(({ doc, tables }) => [doc, [...tables]]));

  absent = ABSENT.BLANK;

  targets() {
    return [...(game.actors ?? [])].filter(managesLoadout);
  }

  /** The loadout classifies weapons from the weapon rows, which must have been published. */
  prepare() {
    return rowsSettled();
  }

  /** The changes and the ledger naming each, as `buildLoadoutParts` makes them. */
  compute(actor) {
    return buildLoadoutParts(actor, getLoadout(actor));
  }

  /** The changes and ledger the actor's loadout effect stores, or undefined where it has none. */
  read(actor) {
    const effect = findLoadoutEffect(actor);
    return effect ? { changes: effect.changes ?? [], parts: effect.flags?.[MODULE_ID]?.[LOADOUT_PARTS_FLAG] ?? [] } : undefined;
  }

  /** The update of the effect that stores `value`; the effect's creation and deletion are `syncLoadoutEffect`'s. */
  update(actor, value) {
    return value ? loadoutUpdate(value) : null;
  }

  differs(actor, value) {
    const stored = this.read(actor);
    return changesHash(stored?.changes ?? [], stored?.parts ?? []) !== changesHash(value.changes, value.parts);
  }

  async store(pairs) {
    let written = 0;
    for (const [actor] of pairs) {
      try {
        await refreshLoadout(actor, { anySeat: true });
        written++;
      } catch (error) {
        console.error(`${MODULE_ID} | the loadout of ${actor.name} could not be stored after a table write`, error);
      }
    }
    return written;
  }
}

/** The loadout figure, registered with the keeper. */
export const loadoutFigure = figureKeeper.register(new LoadoutFigure());
