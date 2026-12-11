/**
 * The keys a condition's stored figures ride on, and how an actor's effects are
 * read back for them. A leaf: it imports only `constants` and `util`, so
 * `conditions.mjs` (`subjectOf`) and `changes-line.mjs` can read the store
 * without reaching the writer, which reads the catalogue (`condition-figures.mjs`).
 *
 * A figure is one slot of a condition's row in the `conditions` table, kept as a
 * change of type `custom` on the key `flags.<module>.conditionFigure.<condition>.<slot>`
 * of a condition's own Active Effect. Foundry applies nothing for a `custom`
 * change, so the change is data only; it shows in core's effect config as a row
 * of the Changes list and nowhere else.
 */
import { MODULE_ID } from "./constants.mjs";
import { numOrNull } from "./util.mjs";

/** The prefix of the change key a condition's figure rides on; the condition id and the slot follow, dotted. */
export const FIGURE_KEY_PREFIX = `flags.${MODULE_ID}.conditionFigure.`;

/** The type of a stored figure's change: Foundry applies nothing for it. */
export const FIGURE_CHANGE_TYPE = "custom";

/** The key one slot of one condition's row is stored under. */
export const figureKey = (condition, slot) => `${FIGURE_KEY_PREFIX}${condition}.${slot}`;

/** Whether a change (or its key) is a stored figure. */
export const isStoredFigure = (change) => {
  const key = typeof change === "string" ? change : change?.key;
  return typeof key === "string" && key.startsWith(FIGURE_KEY_PREFIX);
};

/** The condition and the slot a stored figure's key names, or null for another key. */
export function parseFigureKey(key) {
  if (!isStoredFigure(key)) return null;
  const rest = String(key).slice(FIGURE_KEY_PREFIX.length);
  const dot = rest.indexOf(".");
  return dot > 0 && dot < rest.length - 1 ? { condition: rest.slice(0, dot), slot: rest.slice(dot + 1) } : null;
}

/** The two places an effect's changes can sit: `system.changes` where the effect type has them, else `changes`. */
export const CHANGE_PATHS = Object.freeze(["system.changes", "changes"]);

/** The change list of an effect's data at one of `CHANGE_PATHS`, or null where it has none there. */
export const listAt = (source, path) => {
  const list = path === "changes" ? source?.changes : source?.system?.changes;
  return Array.isArray(list) ? list : list ? Array.from(list) : null;
};

/** An effect's own data: a document's source, or the plain object itself. */
export const sourceOf = (effect) => effect?._source ?? effect;

/**
 * The one path an effect's changes live at: `system.changes` where its data has
 * that list, else `changes`. Where the data has `system.changes`, core's
 * `changes` is the same list under a second name, and a write to it lands on
 * `system.changes`: never read or write both, or a list compared against its own
 * alias drops what it holds.
 */
export const changePathOf = (source) => (listAt(source, "system.changes") ? "system.changes" : "changes");

/**
 * The condition rows the creature's enabled effects store, shaped as the
 * `conditions` table is: `{<condition>: {<slot>: figure}}`. Rows of different
 * effects merge slot by slot, the later effect's figure standing for a slot two
 * hold. Reads no registry and no table: what a roll's math (`subjectOf`'s
 * `values`) takes in its place.
 * @param {object} actor  an actor, an unlinked token's actor, or any object with `appliedEffects` or `effects`
 * @returns {Record<string, Record<string, number>>}
 */
export function figureValuesOf(actor) {
  const values = {};
  for (const effect of actor?.appliedEffects ?? actor?.effects ?? []) {
    if (effect?.disabled) continue;
    const source = sourceOf(effect);
    for (const change of listAt(source, changePathOf(source)) ?? []) {
      const named = parseFigureKey(change?.key);
      const figure = named ? numOrNull(change.value) : null;
      if (figure != null) (values[named.condition] ??= {})[named.slot] = figure;
    }
  }
  return values;
}
