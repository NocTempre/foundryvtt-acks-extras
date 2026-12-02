/**
 * The count a tracked spell starts with: what the spell's own imported
 * duration says (`magic/spell-turns.mjs`, the reader the cast window shares),
 * and only for a spell that has no imported duration the turns its printed
 * text states (`parseSpellTurns`). That text reader knows flat and per-level
 * counts and no more, so a text naming a die or a sum answers blank rather
 * than the figure beside it.
 */
import { spellTurns } from "../magic/spell-turns.mjs";
import { parseSpellTurns } from "./turn-engine.mjs";

/** A duration text the text reader cannot read whole: it names a die or a sum. */
const UNREADABLE_TEXT = /\dd\d|\bd\d|\+/i;

/**
 * The turns `spell` (an item of `caster`) starts a tracked count at, or null
 * where it gives none. `roll` and `call` are `spellTurns`'s: a seat that has
 * pressed to track the spell passes `roll` so a dice duration is rolled, and a
 * picker listing many passes none.
 *
 * @param {Actor} caster
 * @param {Item} spell
 * @param {{roll?: ((formula: string) => number)|null, call?: object}} [options]
 * @returns {number|null}
 */
export function trackedSpellTurns(caster, spell, options = {}) {
  const read = spellTurns(caster, spell, options);
  if (read !== undefined) return read;
  const text = spell.system?.duration;
  return UNREADABLE_TEXT.test(text ?? "") ? null : parseSpellTurns(text, caster.system?.details?.level ?? 1);
}
