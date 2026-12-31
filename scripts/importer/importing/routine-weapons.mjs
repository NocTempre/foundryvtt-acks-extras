// @ts-check
import { WIELDED_WEAPON } from "../../lib/vocab.mjs";
import { stemNw } from "../executor.mjs";
import { weaponPayload } from "../weapon-payload.mjs";
import { capitalize, diceOf } from "./state.mjs";

/** @typedef {{text?: string, throw?: number|null, dmg?: string|null, dmgType?: string|null, both?: string, mod?: number, wields?: boolean}} Routine `both` the damage in both hands, `wields` made by whatever weapon is held */

/**
 * The weapon of one routine.
 * @param {Routine} routine
 * @param {number|null} throwAt the creature's own throw: the difference from it is the weapon's attack bonus, which the system adds
 */
function routineWeapon({ text = "", throw: own, dmg, dmgType = null, both, mod = 0, wields = false }, throwAt) {
  const naturalWeapon = wields ? WIELDED_WEAPON : /** @type {string|null} */ (stemNw(text));
  const weapon = weaponPayload(capitalize(text || "Attack"), dmg ?? "", { naturalWeapon, damageType: dmgType });
  if (both) Object.assign(weapon.system.damage, { alternate: { formula: both } });
  weapon.system.bonus = { attack: typeof throwAt === "number" && typeof own === "number" ? throwAt - own : 0, damage: mod };
  return weapon;
}

/**
 * The weapons of the routines a stat line prints.
 * @param {{atk?: {throw?: number|null}|null, atks: Routine[]}} line
 * @param {boolean} unread whether the creature's own throw is unread
 * @param {{formula: string}|null} wielded the line's damage where it is the held weapon's, dealt by a routine that states none
 */
export const routineWeapons = ({ atk, atks }, unread, wielded) => atks.map((one) => routineWeapon({ ...one, dmg: one.dmg ?? wielded?.formula ?? null }, unread ? null : atk?.throw ?? null));

/**
 * The weapon of a line that prints one attack. One with no name is made only where its damage is the held weapon's.
 * @param {{atk?: {text?: string}|null, dmg?: string}} line
 * @param {{formula: string}|null} wielded the line's damage where it is the held weapon's
 */
export const soleWeapon = ({ atk, dmg }, wielded) => (atk && (atk.text || wielded)
  ? [routineWeapon({ text: atk.text ?? "", dmg: wielded?.formula ?? diceOf(dmg), wields: !atk.text }, null)]
  : []);
