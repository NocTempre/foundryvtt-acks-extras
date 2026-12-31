// @ts-check
/** The weapon item data an imported creature's strike becomes. */
import { MODULE_ID } from "./constants.mjs";
import { DEFAULT_IMG } from "../lib/constants.mjs";
import { weaponBaseDamage } from "../lib/damage-type.mjs";
import { naturalTypeOf } from "../monsters/natural-weapons.mjs";

/** @typedef {{naturalWeapon?: string|null, damageType?: string|null, attackMode?: number, extraordinary?: boolean}} StrikeFacts `attackMode` the place of the strike's routine among the alternatives: only the first is equipped */

/**
 * The item data of one strike.
 * @param {string} name
 * @param {string} damage the damage formula or wording
 * @param {StrikeFacts} [facts]
 */
export const weaponPayload = (name, damage, { naturalWeapon = null, damageType = null, attackMode = 0, extraordinary = false } = {}) => ({
  name,
  type: "weapon",
  img: DEFAULT_IMG.ATTACK,
  flags: {
    [MODULE_ID]: {
      ...(naturalWeapon ? { naturalWeapon } : {}),
      ...(attackMode > 0 ? { attackMode } : {}),
    },
  },
  system: {
    description: "", damage: weaponBaseDamage(damage, damageType ?? naturalTypeOf(naturalWeapon), extraordinary), bonus: { attack: 0, damage: 0 }, melee: true, missile: false, equipped: attackMode === 0,
    pattern: "transparent", counter: { value: 1, max: 1 }, cost: 0, weight: 0, weight6: 0,
  },
});
