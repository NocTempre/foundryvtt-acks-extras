// @ts-check
/**
 * A one-line reading of an Active Effect's changes (`ac.mod +1 · save.mod −1`),
 * shared by the character sheet's Effects tab and the repair listing that names
 * an effect: each change's key without its `system.` or module-flag prefix,
 * then its value marked with what its type does.
 */
import { MODULE_ID } from "./constants.mjs";
import { CHANGE, changeType } from "./effect-scan.mjs";
import { isStoredFigure } from "./condition-figure-keys.mjs";

/** @typedef {import("./condition-figure-keys.mjs").FigureChange & {type?: unknown}} EffectChange */

/** The most changes the line lists. */
const LINE_CHANGES = 4;

/**
 * A change's key as text; empty where it names none.
 * @param {EffectChange} change
 * @returns {string}
 */
const keyOf = (change) => (typeof change.key === "string" ? change.key : "");

/**
 * A change's value marked with what its type does: `+1`, `−1`, `×2`, `=10`,
 * `≥10`, `≤10`; a custom change shows its bare value, and so does a word
 * overriding one of this module's flags, which joins that flag's set as an add
 * does (`csvFlagSet`).
 * @param {EffectChange} change
 * @returns {string}
 */
function changeGlyph(change) {
  const raw = (typeof change.value === "string" || typeof change.value === "number" ? String(change.value) : "").trim();
  const n = raw === "" ? NaN : Number(raw);
  const magnitude = Number.isFinite(n) ? String(Math.abs(n)) : raw;
  switch (changeType(change)) {
    case CHANGE.ADD:
      return Number.isFinite(n) ? `${n < 0 ? "−" : "+"}${magnitude}` : raw;
    case CHANGE.SUBTRACT:
      return Number.isFinite(n) ? `${n < 0 ? "+" : "−"}${magnitude}` : `−${raw}`;
    case CHANGE.MULTIPLY:
      return `×${raw}`;
    case CHANGE.OVERRIDE:
      return !Number.isFinite(n) && keyOf(change).startsWith(`flags.${MODULE_ID}.`) ? raw : `=${raw}`;
    case CHANGE.UPGRADE:
      return `≥${raw}`;
    case CHANGE.DOWNGRADE:
      return `≤${raw}`;
    default:
      return raw;
  }
}

/**
 * A one-line reading of an effect's first four changes: `ac.mod +1 · save.mod −1 · …`; empty for an effect with none.
 * A condition's stored figures (`condition-figure-keys.mjs`) apply nothing and are not listed, so they neither crowd the line nor read as if they applied.
 * @param {{changes?: EffectChange[] | null}} effect
 * @returns {string}
 */
export function changesLine(effect) {
  return (effect.changes ?? [])
    .filter((c) => !isStoredFigure(c))
    .slice(0, LINE_CHANGES)
    .map((c) => `${keyOf(c).replace(/^system\./u, "").replace(/^flags\.acks-extras\./u, "")} ${changeGlyph(c)}`)
    .join(" · ");
}
