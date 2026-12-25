/**
 * The caster's abilities as the cast reads them: gathering an actor's
 * `spellcastingMod` rows and matching them to the spell being cast
 * (`cast-abilities.mjs`), and the three places the matched parts land. The
 * caster level takes the `casterLevel` parts (`cast-level.mjs`'s level, with
 * the deltas on it), a target's saving throw takes the `save` parts as parts on
 * its roll, and the spell's damage takes the `damage` parts through an attack
 * contributor that asks for a spell carrier's damage. Per-day uses and slots are
 * never read here: an ability changes a cast's level, save and damage only.
 *
 * Every site gathers live from the caster, so the casting client, the presses
 * and the GM's relay each read one answer from one actor.
 */
import { formFacts, matchAbilities, perDieTotal, spellFacts } from "./cast-abilities.mjs";
import { byCookbookId, libraryTwinReady } from "../lib/library.mjs";
import { abilityRefs } from "../lib/capabilities.mjs";
import { carrierOf } from "../lib/patches/attack-throw.mjs";
import { powerCastRows } from "../lib/power-place.mjs";
import { spellcastingRows } from "../lib/typed-modifiers.mjs";
import { powerOfSpell, spellOfUuid } from "./item-spell.mjs";

/** What a cast with no matching ability reads: an empty bucket for each thing an ability can change. */
export const NO_ABILITIES = Object.freeze({ casterLevel: [], save: [], damage: [], ceremony: [] });

/** The world lookups the spell's library twin needs. */
const liveLookups = () => ({ byCookbookId, fromUuidSync: (uuid) => globalThis.fromUuidSync?.(uuid) });

/**
 * The parts of the caster's abilities, and of a place of power it stands in, that apply to one spell, per bucket
 * (`matchAbilities`): `{casterLevel, save, damage, ceremony}`, each a list of parts. A
 * caster with no abilities, no spell, or no row that matches gets empty buckets, and
 * so does an item's power, which casts at the item's own level; a power of the caster's own ability takes them as a spell does.
 *
 * @param {object} caster  the casting actor
 * @param {object} spell
 * @param {{byCookbookId: Function, fromUuidSync: Function}} [lookups]
 * @param {string} [mode]  the form it is cast in (`CAST_MODES`)
 */
export function castAbilitiesOf(caster, spell, lookups = liveLookups(), mode = "") {
  if (!caster?.items || !spell || (spell.power && powerOfSpell(spell)?.ability !== true)) return NO_ABILITIES;
  const rows = spellcastingRows(caster).concat(powerCastRows(caster));
  if (!rows.length) return NO_ABILITIES;
  return matchAbilities(rows, spell, { has: abilityRefs(caster), lookups, facts: formFacts(spellFacts(spell, lookups), mode) });
}

/**
 * The parts a target's saving throw takes for the caster's abilities: each part
 * that applies, as a part on the roll (`lib/saves.mjs` `saveSpec`'s `parts`). The
 * figure is added to the target's die as written, so a penalty is negative.
 *
 * @param {{save?: object[]}} matched  `castAbilitiesOf`'s answer
 * @returns {Array<{key: string, label: string, value: number}>}
 */
export function castSaveParts(matched) {
  return (matched?.save ?? []).filter((p) => p.applies && Number.isFinite(p.value)).map((p) => ({ key: `ability:${p.key}`, label: p.label, value: p.value }));
}

/**
 * The rows the spell's damage roll takes for the caster's abilities, as the
 * attack seam's `{label, value}`: a `perDie` part is its figure times the dice
 * the scaled formula rolls. A part of zero is not a row.
 *
 * @param {{damage?: object[]}} matched
 * @param {string} formula  the scaled damage formula
 * @returns {Array<{label: string, value: number}>}
 */
export function castDamageRows(matched, formula) {
  return (matched?.damage ?? [])
    .filter((p) => p.applies)
    .map((p) => ({ label: p.label, value: perDieTotal(p, formula) }))
    .filter((row) => row.value !== 0);
}

/**
 * The attack contributor for a spell's damage. Only a spell carrier's damage is
 * asked (`carriers`), and a weapon's own attack is never touched: the answer for
 * a carrier is the caster's matched `damage` parts for the spell the carrier was
 * made for, read on the carrier's own formula. `ready` holds that spell's library
 * twin, which the match reads where the copy prints none.
 */
export const abilityDamageContributor = {
  carriers: ["damage"],
  async ready({ item } = {}) {
    const carried = carrierOf(item);
    const spell = carried?.spellUuid ? spellOfUuid(carried.spellUuid) : null;
    if (spell) await libraryTwinReady(spell);
  },
  damage(ctx, _attackType, modifiers) {
    const carried = carrierOf(ctx?.item);
    if (!carried) return modifiers;
    const spell = carried.spellUuid ? spellOfUuid(carried.spellUuid) : null;
    const rows = castDamageRows(castAbilitiesOf(ctx.actor, spell), String(ctx.item?.system?.getDamageFormula?.("base") ?? ""));
    return rows.length ? [...modifiers, ...rows] : modifiers;
  },
};
