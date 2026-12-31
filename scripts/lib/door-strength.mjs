// @ts-check
/**
 * What Strength is worth on a Dungeonbashing throw (RR p. 267), read from the import.
 * Blank until it is imported.
 */
import { formationValue } from "./formation-kind.mjs";
import { abilityMod } from "./actor-read.mjs";

/**
 * One imported magnitude: a finite number at or above `min` (a whole number
 * where `whole`), else null. Nothing stands in for a figure that is not there.
 * @param {string} key
 */
export function figure(key, { whole = false, min = 0 } = {}) {
  const raw = formationValue(key);
  if (raw == null || /** @type {*} */ (raw) === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || (whole && !Number.isInteger(n))) return null;
  return n;
}

/** What a point of Strength modifier is worth on a Dungeonbashing throw (RR p. 267), or null until imported. */
export const bashStrFactor = () => figure("bashStrengthFactor");

/**
 * Strength's contribution to a Dungeonbashing throw for a given modifier: 0 for
 * a modifier of zero, which needs no figure, and null for any other modifier
 * while the factor is not imported. The one reader every surface that resolves
 * such a throw uses. See docs/formation/DECISIONS.md, "Strength on a
 * Dungeonbashing throw has one owner".
 *
 * @param {number} strMod
 * @returns {number|null}
 */
export function bashStrBonus(strMod) {
  const mod = Number(strMod) || 0;
  if (!mod) return 0;
  const factor = bashStrFactor();
  return factor == null ? null : mod * factor;
}

/**
 * Strength's part in an actor's own Dungeonbashing figure, as the figure's
 * parts list it: `{kind: "strength", label, value, cite}`, with a positive
 * value lowering the target. Null where it is worth nothing, and
 * `{missing: "bashStrengthFactor"}` where the modifier is not zero and the
 * factor is not imported. The one place that figure takes its thrower's
 * Strength: `adventuringThrow` and `resolveCheck` add it, and a surface that
 * itemizes Strength itself (a bash, which takes the stronger of a pair; a
 * squeeze push) asks them for the figure without it.
 *
 * @param {Actor} actor
 * @returns {{kind: "strength", label: string, value: number, cite: string}|{missing: string}|null}
 */
export function bashStrPart(actor) {
  const value = bashStrBonus(abilityMod(actor, "str"));
  if (value == null) return { missing: "bashStrengthFactor" };
  if (!value) return null;
  return { kind: "strength", label: game.i18n.localize("ACKS-FORMATION.doors.mod.str"), value, cite: game.i18n.localize("ACKS-FORMATION.doors.page.bash") };
}
