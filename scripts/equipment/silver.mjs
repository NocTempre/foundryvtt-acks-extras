/* global game */
/**
 * The Silver quality (RR ch.4 Weapon Qualities).
 *
 * Silver changes nothing about the weapon itself (RR ch.4); what matters is
 * what the blade COUNTS AS when it lands, which the defence stage in lib
 * decides against a monster's silver flaw (RR ch.6, RR p. 159). A weapon is
 * silver when the system says so (`system.special.silver`, lib `silverOf`),
 * and nothing else answers for it: not its name, not its table row, not a
 * plating it holds. A plating is the `material.silver` variation: holding it
 * writes that system field (`variation-items.mjs`), so the two never disagree.
 * Ammunition has no such field, so a stack answers from the plating it holds,
 * then its table row, then its name.
 *
 * The module says what the weapon counts as and never decides the outcome:
 * whether a monster's resistance carries the silver flaw is the Judge's
 * reading of its stat block.
 * See docs/equipment/DECISIONS.md, "A weapon is silver when core says so
 * (2026-11-19)" and "Masterwork and silver plating are variations (T-1168)".
 */
import { SILVER } from "./config.mjs";
import { weaponKey } from "./profiles.mjs";
import { weaponRow } from "../lib/weapons.mjs";
import { applyVariation, removeVariation } from "./variation-items.mjs";
import { variationsFor, seenByUser } from "../lib/variation-read.mjs";
import { libraryVariationOrWarn } from "./printed-layers.mjs";
import { isAmmoItem } from "../lib/item-model.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { silverOf } from "../lib/damage-type.mjs";

/**
 * Silver is a WEAPON quality, so only a weapon, or a stack of ammunition fired
 * from one, can carry it.
 */
export function canBeSilvered(item) {
  return item?.type === ITEM_TYPE.weapon || (item?.type === ITEM_TYPE.item && isAmmoItem(item));
}

/** The silver plating variation an item holds, or null; `seenOnly` leaves out one this seat may not see, for a display. */
export const platingOf = (item, opts) => variationsFor(item, opts).find((v) => v.system?.key === SILVER.variation) ?? null;

/**
 * Does this item count as silver? A weapon is silver when the system's own
 * field says so. A stack of ammunition has no such field: a plating it holds
 * answers, otherwise the weapon table's row decides, and failing that the name.
 * `opts` are `platingOf`'s.
 */
export function isSilvered(item, opts) {
  if (!canBeSilvered(item)) return false;
  if (item.type === ITEM_TYPE.weapon) return silverOf(item);
  if (platingOf(item, opts)) return true;
  const key = weaponKey(item);
  if (key && (weaponRow(key)?.special ?? []).includes(SILVER.quality)) return true;
  return /\bsilver(ed|-?coated|-?plated)?\b/i.test(item?.name ?? "");
}

/**
 * Plate an item in silver, or take the plating off: the library's silver
 * variation is applied to it, or the one it holds is removed. Applying marks a
 * weapon silver in the system's own field and is refused for a weapon already
 * silver; removing clears that field. The plating is the library's document, so
 * a world that has not imported it is told so and nothing is written.
 * A plating this seat may not see is left as it is.
 * @returns {Promise<Item|boolean|null>} the plating applied, true when removed or already off, null when nothing was written
 */
export async function setSilvered(item, silvered) {
  if (!canBeSilvered(item)) return null;
  const held = platingOf(item);
  if (held && !seenByUser(held)) return null;
  if (!silvered) return held ? removeVariation(held) : true;
  if (held) return held;
  const source = await libraryVariationOrWarn(SILVER.variation, game.i18n.localize("ACKS-EQUIPMENT.printed.silverPage"));
  return source ? applyVariation(item, source) : null;
}
