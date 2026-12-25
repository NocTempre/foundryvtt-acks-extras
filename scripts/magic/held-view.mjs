// @ts-check
/**
 * What a creature holds by concentration, for a surface that shows it: the
 * party sheet, the party's token. Read off the records a held cast leaves on
 * its caster (`heldRecordData`, `cast-held.mjs`), else off the bare condition a
 * hand set. Nothing is written and Foundry is not reached.
 */
import { conditionLabel } from "../lib/conditions.mjs";
import { spellEffectOf } from "./spell-effect.mjs";

/** @typedef {{name: string, img: string | null, stationary: boolean}} HeldSpell  `img` is null where the condition was set by hand and names no spell. */
/** @typedef {{name?: string, img?: string | null, disabled?: boolean, flags?: object}} EffectLike */
/** @typedef {{effects?: Iterable<EffectLike> | null, statuses?: Set<string> | null}} HolderLike */

/** The two conditions a held spell puts on its caster, the still one first since it asks more. */
const HELD_STATUSES = Object.freeze(["concentrating-and-stationary", "concentrating"]);

/**
 * The spells `actor` holds by concentration, in the order they were cast.
 * @param {HolderLike | null | undefined} actor
 * @returns {HeldSpell[]}
 */
export function heldSpellsOf(actor) {
  /** @type {HeldSpell[]} */
  const held = [];
  for (const effect of actor?.effects ?? []) {
    const kind = effect.disabled ? null : /** @type {{held?: string} | null} */ (spellEffectOf(effect))?.held;
    if (kind) held.push({ name: effect.name ?? "", img: effect.img ?? null, stationary: kind === "stationary" });
  }
  if (held.length) return held;
  const status = HELD_STATUSES.find((id) => actor?.statuses?.has(id));
  return status ? [{ name: conditionLabel(status), img: null, stationary: status === HELD_STATUSES[0] }] : [];
}
