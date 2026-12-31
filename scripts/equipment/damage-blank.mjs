/**
 * A weapon with no damage formula: how it is told and what answer fills it.
 * Foundry-free; the prompt that asks is `damage-prompt.mjs`.
 *
 * No die stands in for a missing formula anywhere in the module. The field
 * stays blank until the first attack with the weapon asks for one, and the
 * answer is saved to the weapon as its base formula. No layer writes the
 * formula (the property layers' flat damage is the system's `bonus.damage`),
 * so the answer is the whole of what saving writes.
 */
import { listedDamage } from "../lib/dice-parts.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { damageFormulaOf } from "./properties.mjs";

/** The base damage formula's document field. */
export const DAMAGE_FIELD = "system.damage.base.formula";

/** Whether this item is a weapon whose damage formula was never stated: its base formula is blank. */
export function needsDamageFormula(item) {
  return item?.type === ITEM_TYPE.weapon && !String(damageFormulaOf(item) ?? "").trim();
}

/**
 * The answer typed into the prompt, trimmed, when it is a formula the dice
 * roller parses or a damage listed in several; null otherwise.
 * @param {string} text what was typed
 * @param {(formula: string) => boolean} validate the roller's own check (`throwsAsDamage`)
 * @returns {string|null}
 */
export function damageAnswer(text, validate) {
  const formula = String(text ?? "").trim();
  if (!formula) return null;
  try {
    return listedDamage(formula) || validate(formula) ? formula : null;
  } catch {
    return null;
  }
}
