/**
 * The figures of a condition's row, stored on the condition's own Active Effect
 * so that every reader holding an actor reads its figures from the creature and
 * no table. Foundry-free.
 *
 * A figure is a derived value of the `conditions` table, computed when the
 * effect is made or the table changes and kept where its reader finds it at
 * load (`docs/lib/DECISIONS.md`, "Every figure of a condition's row is stored on
 * its effect"). Each rides as a change of type `custom` on the key
 * `flags.<module>.conditionFigure.<condition>.<slot>` (`condition-figure-keys.mjs`):
 * a type Foundry applies nothing for, so the change is data only. An effect
 * stores the rows of every condition in the closure of its statuses and of each
 * of those conditions' `exposes` (the state an attacker's target counts as
 * having, which the target carries no effect for), for every slot of the row
 * that holds a number.
 *
 * A writer never writes from a pending table (`tables.mjs` `held`): these
 * functions only compute; `condition-figure-effects.mjs` decides when the table
 * is in hand.
 */
import { CONDITIONS, CONDITION_SLOTS, conditionSet } from "./conditions.mjs";
import { CHANGE_PATHS, FIGURE_CHANGE_TYPE, figureKey, isStoredFigure, listAt, sourceOf } from "./condition-figure-keys.mjs";
import { numOrNull } from "./util.mjs";

export { figureValuesOf, isStoredFigure } from "./condition-figure-keys.mjs";

/**
 * The conditions an effect's statuses store a row for: each status and
 * everything it implies, and the condition each of those exposes, that have a
 * row in the catalogue (`CONDITION_SLOTS`). The closure is taken one status at
 * a time, so a condition one status shuts out stays for another.
 * @param {Iterable<string>} statuses  the status ids of one effect
 * @returns {string[]}
 */
export function figuredOf(statuses) {
  const found = new Set();
  const add = (id) => {
    if (CONDITION_SLOTS[id]) found.add(id);
  };
  for (const status of statuses ?? []) {
    for (const id of conditionSet([status])) {
      add(id);
      if (CONDITIONS[id]?.exposes) add(CONDITIONS[id].exposes);
    }
  }
  return [...found];
}

/**
 * The figures an effect with `statuses` stores, read from the conditions table:
 * each slot of each figured condition's row that holds a number. A slot the row
 * holds none for stores none.
 * @param {Iterable<string>} statuses
 * @param {object} values  the table, `{<condition>: {<slot>: figure}}`
 * @returns {Record<string, Record<string, number>>}
 */
export function figuresOf(statuses, values) {
  const out = {};
  for (const id of figuredOf(statuses)) {
    for (const slot of CONDITION_SLOTS[id]) {
      const figure = numOrNull(values?.[id]?.[slot]);
      if (figure != null) (out[id] ??= {})[slot] = figure;
    }
  }
  return out;
}

/**
 * What an effect's changes must become for it to carry exactly `figures`, or
 * null where it already does. Only the stored-figure changes are touched; every
 * other change keeps its place. A figure already stored under the right value
 * stays where it is, a new one goes where the effect's stored figures already
 * live, else into `system.changes` where the effect has that list, else
 * `changes`.
 *
 * @param {object} effect  an effect document or its data
 * @param {Record<string, Record<string, number>>} figures  `figuresOf`; `{}` strips them all
 * @returns {Record<string, object[]>|null}  `{"system.changes"?: [...], "changes"?: [...]}`, only the lists that differ
 */
export function reconcileFigures(effect, figures) {
  const source = sourceOf(effect);
  const lists = Object.fromEntries(CHANGE_PATHS.map((path) => [path, listAt(source, path)]));
  const wanted = new Map(Object.entries(figures).flatMap(([id, row]) => Object.entries(row).map(([slot, figure]) => [figureKey(id, slot), figure])));
  const placed = new Set();
  const next = {};
  for (const path of CHANGE_PATHS) {
    const list = lists[path];
    if (!list) continue;
    next[path] = list.flatMap((change) => {
      if (!isStoredFigure(change)) return [{ ...change }];
      if (!wanted.has(change.key) || placed.has(change.key)) return [];
      placed.add(change.key);
      const figure = wanted.get(change.key);
      return [numOrNull(change.value) === figure && change.type === FIGURE_CHANGE_TYPE ? { ...change } : { ...change, type: FIGURE_CHANGE_TYPE, value: String(figure) }];
    });
  }
  const home = CHANGE_PATHS.find((path) => lists[path]?.some(isStoredFigure)) ?? CHANGE_PATHS.find((path) => lists[path]) ?? "changes";
  next[home] ??= [];
  for (const [key, figure] of wanted) {
    if (!placed.has(key)) next[home].push({ key, type: FIGURE_CHANGE_TYPE, value: String(figure) });
  }
  const out = {};
  for (const path of CHANGE_PATHS) {
    const before = (lists[path] ?? []).map((change) => ({ ...change }));
    if (next[path] && JSON.stringify(next[path]) !== JSON.stringify(before)) out[path] = next[path];
  }
  return Object.keys(out).length ? out : null;
}
