// @ts-check
/**
 * What drinking from a consumable does, as data. Pure and Foundry-free:
 * `swigOutcome` takes the item's `drink` flag (the figures its gear row printed,
 * `FLAG_DRINK`), who drinks and whether that drinker's save is known, and
 * answers what is owed or what happens; the caller that asks the save, heals
 * through `adjustHp` and writes the condition is not here. `drinkerKindOf`
 * reads who drinks off an actor's creature kinds, and `swigStampPlan` says what
 * a consume item does when it lands on an actor. A figure the row left blank is
 * null in the outcome, and the caller writes nothing for a null: no figure is
 * ever substituted.
 */
import { slotFigure } from "./aura-reach-logic.mjs";
import { matchCondition } from "./conditions.mjs";

/**
 * Who drinks, in this module's words: the item's own bearer kind (the kind key
 * its flag's `ownKind` names), or a human or demi-human.
 */
export const DRINKER_KIND = Object.freeze({ bearer: "bearer", human: "human" });

/** What a swig can come to. */
export const SWIG_OUTCOME = Object.freeze({ heal: "heal", save: "save", condition: "condition" });

/** The turn-life record a failed save's condition lasts by: it ends at the end of its bearer's next turn (`lib/turn-life.mjs`). The caller adds the fight and the combatant. */
const CONDITION_LIFE = Object.freeze({ edge: "end", count: 1 });

/**
 * @typedef {object} Drink an item's drink flag as `readDrink` resolves it
 * @property {string | null} healDice
 * @property {string | null} saveKind
 * @property {string | null} condition
 * @property {string | null} successHealDice
 * @property {string | null} swigDice
 * @property {unknown} ownKind
 */

/** @typedef {{healDice?: string | null, saveKind?: string | null, condition?: string | null, successHealDice?: string | null}} DrinkFigures the figures `swigOutcome` reads */

/** @typedef {{kind: "heal", dice: string | null} | {kind: "save", saveKind: string | null} | {kind: "condition", condition: string | null, life: {edge: string, count: number}}} Swig what a swig comes to */

/** @typedef {(doc: string, table: string, row: string, figure: string) => unknown} FigureRead the table read of `slotFigure` */

/**
 * A figure with a blank or absent value read as null.
 * @param {string | null | undefined} v
 * @returns {string | null}
 */
const orNull = (v) => (v === undefined || v === "" ? null : v);

/**
 * An item's stored `drink` flag as the figures `swigOutcome` reads, resolved
 * now: `{healDice, saveKind, condition, successHealDice, swigDice, ownKind}`,
 * or null where the flag is no object. A figure slot is a reference to the
 * gear row's figure (read live, so a Judge's edit of the row reaches the item)
 * or a plain stated value, which reads as itself (`slotFigure`); a blank or
 * unresolved slot is null. A `condition` that is a reference holds the printed
 * word and is folded onto a catalogue id here (null where it folds to none);
 * a stated one is the id as written. `ownKind` is stored and read as is.
 *
 * @param {unknown} raw
 * @param {FigureRead} [read] the table read; the registry's by default
 * @returns {Drink | null}
 */
export function readDrink(raw, read) {
  if (!raw || typeof raw !== "object") return null;
  const flag = /** @type {Record<string, unknown>} */ (raw);
  /**
   * @param {unknown} slot
   * @returns {string | null}
   */
  const text = (slot) => {
    const figure = slotFigure(slot, read);
    return figure === null ? null : String(figure).trim() || null;
  };
  const condition = flag["condition"] && typeof flag["condition"] === "object" ? matchCondition(text(flag["condition"])) : text(flag["condition"]);
  return {
    healDice: text(flag["healDice"]),
    saveKind: text(flag["saveKind"]),
    condition,
    successHealDice: text(flag["successHealDice"]),
    swigDice: text(flag["swigDice"]),
    ownKind: flag["ownKind"] ?? null,
  };
}

/**
 * The outcome of one swig, or null where the drinker's kind is unknown, which
 * the caller sends to the Judge (a player is blocked, a Judge is warned).
 *
 *   - the bearer's kind: `{kind: "heal", dice: healDice}`;
 *   - a human or demi-human with `saved` not yet known (anything but true or
 *     false): `{kind: "save", saveKind}`, a save owed;
 *   - `saved` true: `{kind: "heal", dice: successHealDice}`;
 *   - `saved` false: `{kind: "condition", condition, life: {edge: "end",
 *     count: 1}}`, the catalogue id (null where the row's word did not fold).
 *
 * @param {{drinkerKind?: string | null, drink?: DrinkFigures | null, saved?: boolean | null}} [input]
 * @returns {Swig | null}
 */
export function swigOutcome({ drinkerKind, drink, saved } = {}) {
  if (!drink) return null;
  if (drinkerKind === DRINKER_KIND.bearer) return { kind: SWIG_OUTCOME.heal, dice: orNull(drink.healDice) };
  if (drinkerKind !== DRINKER_KIND.human) return null;
  if (saved === true) return { kind: SWIG_OUTCOME.heal, dice: orNull(drink.successHealDice) };
  if (saved === false) return { kind: SWIG_OUTCOME.condition, condition: orNull(drink.condition), life: { ...CONDITION_LIFE } };
  return { kind: SWIG_OUTCOME.save, saveKind: orNull(drink.saveKind) };
}

/**
 * Who drinks, read off an actor's creature kinds. `kinds` is the Set of kind
 * keys `actor-read.mjs` `creatureKinds` answers and `ownKind` the kind key the
 * item's drink flag names. The bearer's own kind is checked first: a non-blank
 * `ownKind` the set holds is `DRINKER_KIND.bearer`; else a set holding `human`
 * or `demi-human` is `DRINKER_KIND.human`; else null, a drinker whose kind is
 * unknown.
 *
 * @param {Set<string>|Iterable<string>|null|undefined} kinds
 * @param {string|null|undefined} ownKind
 * @returns {"bearer"|"human"|null}
 */
export function drinkerKindOf(kinds, ownKind) {
  const held = kinds instanceof Set ? kinds : new Set(kinds ?? []);
  if (typeof ownKind === "string" && ownKind.trim() !== "" && held.has(ownKind)) return DRINKER_KIND.bearer;
  if (held.has("human") || held.has("demi-human")) return DRINKER_KIND.human;
  return null;
}

/**
 * What a consume item does when it lands on an actor, `{stamp, roll}`. `stamp`
 * is whether the item's `bearerUuid` is written with the actor's: where it is
 * blank or names another actor. `roll` is whether its swig count is rolled into
 * `left`: only on a hand-on (a bearer already named, and another actor) and only
 * while `left` is null, so a part-drunk jug handed on and a count a Judge typed
 * keep their count and the item's first bearer gets none. A blank `actorUuid`
 * answers neither.
 *
 * @param {{bearerUuid?: string|null, left?: number|null, actorUuid?: string|null}} [input]
 * @returns {{stamp: boolean, roll: boolean}}
 */
export function swigStampPlan({ bearerUuid, left, actorUuid } = {}) {
  const actor = typeof actorUuid === "string" ? actorUuid : "";
  if (!actor) return { stamp: false, roll: false };
  const bearer = typeof bearerUuid === "string" ? bearerUuid : "";
  const handedOn = bearer !== "" && bearer !== actor;
  return { stamp: bearer === "" || handedOn, roll: handedOn && (left === null || left === undefined) };
}
