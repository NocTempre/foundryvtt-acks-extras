// @ts-check
/**
 * How heavy worn armor is on the ladder, and whether a gate's ceiling lets it pass.
 */
import { ARMOR_LADDER } from "./config.mjs";
import { load6 } from "../lib/capacity.mjs";
import { STONE } from "../lib/item-model.mjs";

/**
 * Ladder index of an armour category (higher = heavier); -1 if unknown.
 * @param {*} category
 */
export function armorRank(category) {
  return ARMOR_LADDER.indexOf(category);
}

/**
 * Whether a loadout breaks an ability's armour limit (`armourCeiling` gate).
 * The limit is a rung of the armour ladder the worn suit may not exceed, and
 * `noShield` adds that no shield may be carried. `true` is "the limit stands
 * now" (the loadout is over the rung, or carries a shield the limit refuses),
 * `false` is within it, and null where the gate names no rung: a limit with no
 * ceiling cannot say anything about a suit. Any equipped shield counts, in hand
 * or strapped.
 * @param {{armor?: Item|null, shield?: Item|null}} loadout
 * @param {{armourMax?: string, noShield?: boolean|null}} [gate]
 * @returns {boolean|null}
 */
export function armourCeiling(loadout, { armourMax = "", noShield = null } = {}) {
  if (!armourMax || armorRank(armourMax) < 0) return null;
  const armorCat = /** @type {*} */ (loadout?.armor?.system)?.type ?? "unarmored";
  return armorRank(armorCat) > armorRank(armourMax) || (noShield === true && Boolean(loadout?.shield));
}

/**
 * Whether the character fights lightly equipped, by a `lightlyEquipped`
 * gate's arguments: armour no heavier than `armourMax` and a load of no more
 * than `loadMax` stone. Both arguments are read off the ability's own page
 * by its import (RR ch. 3, RR ch. 2, JJ ch. 6), so a gate missing either
 * cannot be decided and answers null.
 * @param {Actor} actor
 * @param {{armor?: Item|null}} loadout
 * @param {{armourMax?: string, loadMax?: number|null}} [gate]
 * @returns {boolean|null}
 */
export function lightlyEquipped(actor, loadout, { armourMax = "", loadMax = null } = {}) {
  const cap = Number(loadMax);
  if (!armourMax || armorRank(armourMax) < 0 || loadMax === null || /** @type {*} */ (loadMax) === "" || !Number.isFinite(cap)) return null;
  const armorCat = /** @type {*} */ (loadout?.armor?.system)?.type ?? "unarmored";
  // The load in whole stone, as core rounds the figure it shows.
  const enc = Math.round((load6(actor) ?? 0) / STONE);
  return armorRank(armorCat) <= armorRank(armourMax) && enc <= cap;
}
