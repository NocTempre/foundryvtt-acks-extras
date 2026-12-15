/* global game */
/**
 * A henchman's monthly wage as an object at rest stores it: core's
 * `system.retainer.wage`, which the payroll and the roster read. The figure is
 * the wage ladder's rung for the henchman's level, written at hire and at a
 * level change, and recomputed on every henchman when the ladder (or the
 * availability grid it falls back on) is written (the figure keeper). A wage
 * a Judge typed on the sheet is never replaced: the ladder figure last computed
 * is kept beside the wage (`flags["acks-extras"].wageLadder`), and the wage is
 * rewritten only while it still equals that figure or holds none. Mercenaries
 * and specialists have no ladder, and their wage is the hire's own.
 *
 * A henchman written before the keeper reached it, or hired with no stamp, has
 * the ladder read inside `peeking` where its wage is blank (`wageTermsOf`).
 */
import { MODULE_ID } from "./constants.mjs";
import { StoredFigure, ABSENT } from "../lib/rules/stored-figure.mjs";
import { figureKeeper } from "../lib/rules/figure-keeper.mjs";
import { peeking } from "../lib/tables.mjs";
import { henchmanWage, henchmanWageImported } from "./rules/wages.mjs";
import { keepsLoyalty, termsOf } from "./rules/service.mjs";
import * as adapter from "./acks-adapter.mjs";
import { henchmenSets } from "./rules.mjs";

/** The flag holding the ladder figure last computed for a henchman. */
const FLAG_LADDER = "wageLadder";

/** The ladder figure last computed for `actor`, or null where none was. */
export const wageStamp = (actor) => actor?.flags?.[MODULE_ID]?.[FLAG_LADDER] ?? null;

/** Whether `actor` is a hireling the ladder prices: in an employer's service and of a henchman's category. */
const onLadder = (actor) => adapter.isInService(actor) && keepsLoyalty(adapter.getRetainer(actor).category);

/** The henchman wage figure; see the file header. */
class HirelingWageFigure extends StoredFigure {
  id = "hirelingWage";

  /** Raised from 1 so the first `ready` of a world updated to this figure stamps the henchmen it holds. */
  version = 2;

  /** The ladder and the availability grid `henchmanWage` falls back on. */
  tables = { wages: ["henchmanWageByLevel"], availability: ["henchmanAvailability"] };

  absent = ABSENT.KEEP;

  /** The `pay` set: the ladder's document and the availability document its fallback reads. */
  get set() {
    return henchmenSets.pay;
  }

  targets() {
    return (game.actors ?? []).filter(onLadder);
  }

  /** The ladder's wage for the henchman's level, or undefined for a hireling the ladder does not price or where no figure is read. */
  compute(actor) {
    if (!onLadder(actor) || !henchmanWageImported()) return undefined;
    const wage = henchmanWage(adapter.getWageLevel(actor));
    return wage > 0 ? wage : undefined;
  }

  read(actor) {
    return wageStamp(actor) ?? undefined;
  }

  differs(actor, value) {
    return this.update(actor, value) !== null;
  }

  /** The stamp, and the wage where it is blank or still the figure last computed. */
  update(actor, value) {
    if (value === undefined) return null;
    const held = Number(actor?.system?.retainer?.wage) || 0;
    const stamp = wageStamp(actor);
    const data = {};
    if (stamp !== value) data[`flags.${MODULE_ID}.${FLAG_LADDER}`] = value;
    if (held !== value && (held === 0 || held === stamp)) data["system.retainer.wage"] = String(value);
    return Object.keys(data).length ? data : null;
  }
}

/** The henchman wage figure, registered with the keeper. */
export const hirelingWageFigure = figureKeeper.register(new HirelingWageFigure());

/**
 * Store a henchman's wage and its stamp from the ladder in hand: at a hire and
 * at a level change, inside an entry that loaded the `pay` set. Resolves to
 * whether it wrote; a hireling the ladder does not price, or a ladder not read,
 * writes nothing.
 * @param {Actor} actor
 * @returns {Promise<boolean>}
 */
export async function settleHirelingWage(actor) {
  const data = hirelingWageFigure.update(actor, hirelingWageFigure.compute(actor));
  if (!data) return false;
  await actor.update(data);
  return true;
}

/**
 * The terms of a hireling's wage as the payroll and the roster read them
 * (`termsOf`): the stored wage, and for a henchman with none the ladder read
 * inside `peeking`, so a hireling the keeper has not reached draws blank until
 * its table loads and never throws. A wage equal to the stamp is named the
 * ladder's, not the sheet's.
 * @param {Actor} actor
 * @param {object} record the hireling's `HenchmanRecord`
 * @param {object} retainer `adapter.getRetainer(actor)`
 * @param {object} [given] the rest of `termsOf`'s options (`shares`, `xpShare`)
 */
export function wageTermsOf(actor, record, retainer, given = {}) {
  const category = retainer.category || "henchman";
  const ladder = keepsLoyalty(category) && !(retainer.wage > 0) ? peeking(() => henchmanWage(adapter.getWageLevel(actor))) : 0;
  return termsOf(record, { ...given, sheetWage: retainer.wage, ladder, category, ladderStamp: wageStamp(actor) });
}
