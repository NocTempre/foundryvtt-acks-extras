/**
 * What a worn item's authored grants write as Active Effect changes: the rows
 * a transferred effect carries on its item, translated to the fields the
 * engine itself prepares, so one item works on a character, a monster or any
 * actor that has the field.
 *
 * - `ac` becomes an `add` on `system.ac.value` in the `final` phase. Core's
 *   `computeAC` assigns a character's `ac.value` during derived data, which
 *   runs before Foundry's final phase, so a figure written there stands after
 *   it; a monster's stored AC takes the same change.
 * - `save` becomes a `subtract` on `system.saves.<key>.value`, one change per
 *   save (all five when the row names none): a save is a target number, so a
 *   bonus lowers it. Every roller reads these targets, the party save
 *   included.
 * - A row with an `attackScope` (`natural`, `thrown`, or `weapon` for the
 *   item's own attacks alone) is read at roll time, not folded into a field: an `attackThrow` or a `damage` bonus becomes an
 *   `add` on the scope's attack or damage domain, and a `damageQuality` row
 *   becomes the wearer's extraordinary mark for that scope
 *   (`attack-mods.mjs` `scopedRows`, `dealsExtraordinaryDamage`).
 *
 * A row on a core field says a permanent bonus or it says nothing here: one
 * that carries a condition, a gate, a scope (kinds, alignment, an enemy test),
 * a subject other than the wearer, or a `forWhat` that names no save writes no
 * change, because a core field's change applies whatever flag its effect
 * carries and a conditional bonus would become unconditional. A scoped row is
 * read at roll time, so its `condition` is the effect's to carry (an election,
 * `attack-election.mjs`): the caller writes the rows of one condition into one
 * effect and flags it. A figure that does not resolve to a number (not
 * imported) writes none, and no figure stands in for it. The effect that holds
 * the changes is the caller's to make and to gate by wear
 * (`patches/worn-effects.mjs`).
 */
import { CHANGE } from "../lib/effect-scan.mjs";
import { EFFECT_PREFIX, EFFECT_DOMAINS } from "./constants.mjs";
import { RELEASED_SAVE_KEYS } from "../lib/actor-compat.mjs";
import { saveKeyOf } from "../lib/typed-modifiers.mjs";
import { resolveLevelValue, hasScope } from "../lib/vocab.mjs";

/** The change phase an AC bonus is written in: after derived data. */
export const AC_CHANGE_PHASE = "final";

/** Whether a row names the wearer alone and no target-side test: the shape every grant here takes. */
function isWearerRow(row, type) {
  if (!row || (row.type && row.type !== type)) return false;
  if (row.gate?.kind || hasScope(row)) return false;
  return !row.appliesTo || row.appliesTo === "self";
}

/** Whether a row is an unconditional bonus to the wearer's own throw or figure. */
function isPlainBonus(row) {
  return isWearerRow(row, "modifier") && !row.condition;
}

/**
 * The domains a scoped row writes, by its `attackScope`: the attack throw, the
 * damage roll and the wearer's extraordinary mark.
 * @type {Readonly<Record<string, {attack: string, damage: string, mark: string}>>}
 */
const SCOPED_DOMAINS = Object.freeze({
  natural: { attack: EFFECT_DOMAINS.ATTACK_NATURAL, damage: EFFECT_DOMAINS.DAMAGE_NATURAL, mark: EFFECT_DOMAINS.EXTRAORDINARY_NATURAL },
  thrown: { attack: EFFECT_DOMAINS.ATTACK_THROWN, damage: EFFECT_DOMAINS.DAMAGE_THROWN, mark: EFFECT_DOMAINS.EXTRAORDINARY_THROWN },
  // A weapon carries its extraordinary mark itself, so its scope has none.
  weapon: { attack: EFFECT_DOMAINS.ATTACK_WEAPON, damage: EFFECT_DOMAINS.DAMAGE_WEAPON, mark: "" },
});

/** The change a row with an `attackScope` writes, or null: the row is not one this reads, or states no figure. */
function scopedChange(row) {
  const domains = SCOPED_DOMAINS[row.attackScope];
  if (!domains) return null;
  if (row.type === "damageQuality") {
    if (!domains.mark || !isWearerRow(row, "damageQuality") || !row.extraordinary) return null;
    return { key: `${EFFECT_PREFIX}${domains.mark}`, type: CHANGE.OVERRIDE, value: "true" };
  }
  if (!isWearerRow(row, "modifier") || (row.target !== "attackThrow" && row.target !== "damage")) return null;
  const bonus = resolveLevelValue(row.value);
  if (typeof bonus !== "number" || !Number.isFinite(bonus) || bonus === 0) return null;
  return { key: `${EFFECT_PREFIX}${row.target === "damage" ? domains.damage : domains.attack}`, type: CHANGE.ADD, value: String(bonus) };
}

/**
 * The effect changes a list of grant rows write.
 *
 * @param {object[]} rows  rows as the importer's authored specs materialize:
 *   `modifier` rows (`target`, `value` as a number or level value, `forWhat`,
 *   `attackScope`, and the clauses above) and `damageQuality` rows (`attackScope`
 *   and `extraordinary`, true where the page states the mark); a row of another
 *   target is not this function's yet and is skipped.
 * @returns {{key: string, type: string, value: string, phase?: string}[]}
 *   changes in the shape `effectStartData` writes, a bonus as its signed figure.
 */
export function grantChanges(rows) {
  const out = [];
  for (const row of rows ?? []) {
    if (row?.attackScope) {
      const change = scopedChange(row);
      if (change) out.push(change);
      continue;
    }
    if (!isPlainBonus(row)) continue;
    const bonus = resolveLevelValue(row.value);
    if (typeof bonus !== "number" || !Number.isFinite(bonus) || bonus === 0) continue;
    const forWhat = String(row.forWhat ?? "").trim();
    if (row.target === "ac") {
      if (forWhat) continue;
      out.push({ key: "system.ac.value", type: CHANGE.ADD, value: String(bonus), phase: AC_CHANGE_PHASE });
    } else if (row.target === "save") {
      const one = saveKeyOf(forWhat);
      if (forWhat && !one) continue;
      for (const key of one ? [one] : RELEASED_SAVE_KEYS) {
        out.push({ key: `system.saves.${key}.value`, type: CHANGE.SUBTRACT, value: String(bonus) });
      }
    }
  }
  return out;
}
