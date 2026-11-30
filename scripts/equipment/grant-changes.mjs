/**
 * What a worn item's authored grants write as Active Effect changes: the rows
 * a transferred effect carries on its item, translated to the fields the
 * engine itself prepares, so one item works on a character, a monster or any
 * actor that has the field.
 *
 * - `ac` becomes an `add` on `system.ac.value` in the `final` phase. Core's
 *   `computeAC` assigns a character's `ac.value` during derived data, which
 *   runs before Foundry's final phase, so a figure written there stands after
 *   it; a monster's stored AC takes the same change. (`system.ac.mod` is not
 *   used: only a character reads it.)
 * - `save` becomes a `subtract` on `system.saves.<key>.value`, one change per
 *   save (all five when the row names none): a save is a target number, so a
 *   bonus lowers it. Every roller reads these targets, the party save
 *   included. (`system.save.mod` is not used: it reaches characters only and
 *   means two things.)
 *
 * A row says a permanent bonus or it says nothing here: one that carries a
 * condition, a gate, a scope (kinds, alignment, an enemy test), a subject
 * other than the wearer, or a `forWhat` that names no save writes no change,
 * because a core field's change applies whatever flag its effect carries and
 * a conditional bonus would become unconditional. A figure that does not
 * resolve to a number (not imported) writes none either, and no figure stands
 * in for it. The effect that holds the changes is the caller's to make and to
 * gate by wear (`patches/worn-effects.mjs`).
 */
import { CHANGE } from "../lib/effect-scan.mjs";
import { RELEASED_SAVE_KEYS } from "../lib/actor-compat.mjs";
import { saveKeyOf } from "../lib/typed-modifiers.mjs";
import { resolveLevelValue, hasScope } from "../lib/vocab.mjs";

/** The change phase an AC bonus is written in: after derived data. */
export const AC_CHANGE_PHASE = "final";

/** Whether a row is an unconditional bonus to the wearer's own throw or figure. */
function isPlainBonus(row) {
  if (!row || (row.type && row.type !== "modifier")) return false;
  if (row.condition || row.gate?.kind || hasScope(row)) return false;
  return !row.appliesTo || row.appliesTo === "self";
}

/**
 * The effect changes a list of grant rows write.
 *
 * @param {object[]} rows  `modifier` rows as the typed effect field stores them
 *   (`target`, `value` as a number or level value, `forWhat`, and the clauses
 *   above); a row of another target is not this function's yet and is skipped.
 * @returns {{key: string, type: string, value: string, phase?: string}[]}
 *   changes in the shape `effectStartData` writes, a bonus as its signed figure.
 */
export function grantChanges(rows) {
  const out = [];
  for (const row of rows ?? []) {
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
