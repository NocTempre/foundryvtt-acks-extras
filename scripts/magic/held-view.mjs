// @ts-check
/**
 * What a creature holds by concentration, for a surface that shows it: the
 * party sheet, the party's token. Read off the records a held cast leaves on
 * its caster (`heldRecordData`, `cast-held.mjs`), else off the condition a hand
 * set, by the name its effect was given. Nothing is written and Foundry is not reached.
 */
import { conditionLabel } from "../lib/conditions.mjs";
import { spellEffectOf } from "./spell-effect.mjs";

/** @typedef {{name: string, img: string | null, stationary: boolean}} HeldSpell  `img` is null where the condition stands bare and names no spell. */
/** @typedef {{name?: string, img?: string | null, disabled?: boolean, flags?: object, statuses?: Iterable<string>}} EffectLike */
/** @typedef {{effects?: Iterable<EffectLike> | null, statuses?: Set<string> | null}} HolderLike */

/** The two conditions a held spell puts on its caster, the still one first since it asks more. */
const HELD_STATUSES = Object.freeze(["concentrating-and-stationary", "concentrating"]);

/**
 * The held spell one effect stands for: a cast's record, or an effect a hand named that sets a held condition. Null for the bare condition and for anything else.
 * @param {EffectLike} effect
 * @returns {HeldSpell | null}
 */
function heldBy(effect) {
  const { name = "", img = null, statuses } = effect;
  const kind = /** @type {{held?: string} | null} */ (spellEffectOf(effect))?.held;
  if (kind) return { name, img, stationary: kind === "stationary" };
  const set = new Set(statuses);
  const status = HELD_STATUSES.find((id) => set.has(id));
  return status && name && name !== conditionLabel(status) ? { name, img, stationary: status === HELD_STATUSES[0] } : null;
}

/**
 * The spells `actor` holds by concentration, in the order they were cast.
 * @param {HolderLike | null | undefined} actor
 * @returns {HeldSpell[]}
 */
export function heldSpellsOf(actor) {
  const held = [...actor?.effects ?? []].flatMap((effect) => (effect.disabled ? [] : heldBy(effect) ?? []));
  if (held.length) return held;
  const status = HELD_STATUSES.find((id) => actor?.statuses?.has(id));
  return status ? [{ name: conditionLabel(status), img: null, stationary: status === HELD_STATUSES[0] }] : [];
}
