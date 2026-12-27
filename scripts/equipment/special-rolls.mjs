// @ts-check
/**
 * The special maneuvers a weapon's Rolls tab lists that are no single throw at
 * a penalty, a coup de grace and a sweep (RR pp. 305–306), and those an
 * entangling weapon is thrown to make.
 */
import { LANG } from "./constants.mjs";
import { attackTypeOfRow, heldGrip } from "./attack-mods.mjs";
import { coupDeGrace } from "./coup-de-grace.mjs";
import { sweepAttack } from "./sweep.mjs";
import { MANEUVERS, THROWN_MANEUVERS } from "./overlays/maneuvers.mjs";
import { DASH } from "./item-sheet/format.mjs";
import { makeLoc } from "../lib/util.mjs";
import { boardOptions } from "../lib/attack-board.mjs";

const EQUIPMENT_PREFIX = LANG;
const loc = makeLoc(EQUIPMENT_PREFIX);

/** The rows, by their lang root, with the three letters each is drawn under. */
const SPECIAL = new Map([["coupDeGrace", "CDG"], ["sweep", "SWP"]]);

/** The rows for the Special maneuvers group of a melee weapon. */
export const specialRows = () => [...SPECIAL].map(([key, m]) => ({
  id: `man:${key}`, m, glyph: null, v: DASH, label: loc(`${key}.label`), line: loc(`${key}.rowLine`), tip: loc(`${key}.tip`), mods: [], rollable: true,
}));

/**
 * The maneuver rows with those an entangling weapon is thrown to make (RR p. 138). A weapon with no
 * melee attack makes them only so.
 * @template {{id: string, label: string}} T
 * @param {T[]} rows
 * @param {unknown} weaponProfile  the weapon as `classifyWeapon` reads it
 * @param {{id: string}[]} modes  its attack rows
 * @returns {T[]}
 */
export function withThrown(rows, weaponProfile, modes) {
  const { thrown, special = [] } = /** @type {{thrown?: boolean, special?: string[]}} */ (weaponProfile);
  const has = (/** @type {string} */ mode) => modes.some(({ id }) => id === `atk:${mode}`);
  if (!thrown || !special.includes("entangling") || !has("missile")) return rows;
  const hurled = new Set(THROWN_MANEUVERS.map((key) => `man:${key}`));
  return rows.flatMap((row) => {
    if (!hurled.has(row.id)) return [row];
    const toss = { ...row, id: `${row.id}:thrown`, label: loc("itemSheet.rolls.row.maneuverThrown", { maneuver: row.label }) };
    return has("melee") ? [row, toss] : [toss];
  });
}

/**
 * Make the maneuver a row names: false where it names none.
 * @param {unknown} id
 * @param {unknown} attacker  the actor that makes it
 * @param {unknown} weapon  the item it is made with
 * @param {unknown} event  the press: a right click opens the attack's board
 * @param {boolean} [asFilled] a plain press throws with no window
 * @returns {Promise<boolean>}
 */
export async function rollManeuver(id, attacker, weapon, event, asFilled = false) {
  const { key = "", way } = /^man:(?<key>\w+)(?::(?<way>\w+))?$/u.exec(String(id))?.groups ?? {};
  const actor = /** @type {Actor.Implementation} */ (attacker);
  const item = /** @type {Item.Implementation} */ (weapon);
  const { skipDialog, acksLib } = boardOptions(event, asFilled);
  if (key === "coupDeGrace") return coupDeGrace(actor, item);
  if (key === "sweep") return sweepAttack(actor, item, { skipDialog, damageMode: heldGrip(/** @type {Actor.Stored} */ (attacker), /** @type {Item.Stored} */ (weapon)).mode });
  if (!(key in MANEUVERS)) return false;
  // A penalty that is not imported is left off the throw, never made up.
  const attackType = way === "thrown" ? attackTypeOfRow(/** @type {Item.Stored} */ (weapon), "missile") : "melee";
  await /** @type {{makeAttackThrow: (options: object) => Promise<unknown>}} */ (attacker).makeAttackThrow({ item, attackType, skipDialog, acksLib: { ...acksLib, maneuver: key } });
  return true;
}
