/**
 * The speed figure of a slowing condition, stored on the condition's own Active
 * Effect so that the movement wrap reads no table. Foundry-free.
 *
 * A figure is a derived value of the `conditions` table, computed when the
 * effect is made or the table changes and kept where its reader finds it at
 * load (`docs/lib/DECISIONS.md`, "A condition's speed figure is stored on its
 * effect"). It rides as a change of type `custom` on the key
 * `flags.<module>.speed.<condition>`: a type Foundry applies nothing for, so
 * the change is data only. Every condition in the closure of the effect's
 * statuses that has a speed row stores its figure, so a status that implies a
 * slowing one carries it too.
 *
 * A writer never writes from a pending table (`tables.mjs` `held`): these
 * functions only compute; the callers in `status-effects.mjs` decide when the
 * table is in hand.
 */
import { MODULE_ID } from "./constants.mjs";
import { CONDITIONS, conditionSet } from "./conditions.mjs";
import { numOrNull } from "./util.mjs";

/** The slot of a condition's row that holds the share of speed it leaves. */
export const SPEED_SLOT = "speedFactor";

/** The prefix of the change key that carries a condition's figure; the condition id follows. */
export const SPEED_KEY_PREFIX = `flags.${MODULE_ID}.speed.`;

/** The type of the change: Foundry applies nothing for it, the figure is read back by `speedValuesOf`. */
const CHANGE_TYPE = "custom";

/** Whether condition `id` has a speed row in the catalogue. */
const slows = (id) => (CONDITIONS[id]?.mods ?? []).some((mod) => mod.on === SPEED_SLOT);

/**
 * The conditions an effect's statuses stand for that have a speed row: each
 * status and everything it implies.
 * @param {Iterable<string>} statuses  the status ids of one effect
 * @returns {string[]}
 */
export function slowingOf(statuses) {
  const found = new Set();
  for (const status of statuses ?? []) for (const id of conditionSet([status])) if (slows(id)) found.add(id);
  return [...found];
}

/**
 * The figure each slowing condition of `statuses` stores, read from the
 * conditions table; a condition whose row holds none stores none.
 * @param {Iterable<string>} statuses
 * @param {object} values  the table, `{<condition>: {<slot>: figure}}`
 * @returns {Record<string, number>}
 */
export function speedFigures(statuses, values) {
  const out = {};
  for (const id of slowingOf(statuses)) {
    const figure = numOrNull(values?.[id]?.[SPEED_SLOT]);
    if (figure != null) out[id] = figure;
  }
  return out;
}

/** The two places an effect's changes can sit: `system.changes` where the effect type has them, else `changes`. */
const PATHS = Object.freeze(["system.changes", "changes"]);

const listAt = (source, path) => {
  const list = path === "changes" ? source?.changes : source?.system?.changes;
  return Array.isArray(list) ? list : list ? Array.from(list) : null;
};

/** An effect's own data: a document's source, or the plain object itself. */
const sourceOf = (effect) => effect?._source ?? effect;

const isSpeed = (change) => typeof change?.key === "string" && change.key.startsWith(SPEED_KEY_PREFIX);

/**
 * What an effect's changes must become for it to carry exactly `figures`, or
 * null where it already does. Only the speed changes are touched; every other
 * change keeps its place. A figure already stored under the right value stays
 * where it is, a new one goes where the effect's speed changes already live,
 * else into `system.changes` where the effect has that list, else `changes`.
 *
 * @param {object} effect  an effect document or its data
 * @param {Record<string, number>} figures  `speedFigures`
 * @returns {Record<string, object[]>|null}  `{"system.changes"?: [...], "changes"?: [...]}`, only the lists that differ
 */
export function reconcileSpeed(effect, figures) {
  const source = sourceOf(effect);
  const lists = Object.fromEntries(PATHS.map((path) => [path, listAt(source, path)]));
  const wanted = new Map(Object.entries(figures));
  const placed = new Set();
  const next = {};
  for (const path of PATHS) {
    const list = lists[path];
    if (!list) continue;
    next[path] = list.flatMap((change) => {
      if (!isSpeed(change)) return [{ ...change }];
      const id = change.key.slice(SPEED_KEY_PREFIX.length);
      if (!wanted.has(id) || placed.has(id)) return [];
      placed.add(id);
      return [numOrNull(change.value) === wanted.get(id) && change.type === CHANGE_TYPE ? { ...change } : { ...change, type: CHANGE_TYPE, value: String(wanted.get(id)) }];
    });
  }
  const home = PATHS.find((path) => lists[path]?.some(isSpeed)) ?? PATHS.find((path) => lists[path]) ?? "changes";
  next[home] ??= [];
  for (const [id, figure] of wanted) {
    if (!placed.has(id)) next[home].push({ key: `${SPEED_KEY_PREFIX}${id}`, type: CHANGE_TYPE, value: String(figure) });
  }
  const out = {};
  for (const path of PATHS) {
    const before = (lists[path] ?? []).map((change) => ({ ...change }));
    if (next[path] && JSON.stringify(next[path]) !== JSON.stringify(before)) out[path] = next[path];
  }
  return Object.keys(out).length ? out : null;
}

/**
 * The speed rows the creature's enabled effects store, shaped as the
 * `conditions` table is: `{<condition>: {speedFactor: figure}}`. What
 * `speedMath` takes in place of the registry, so the wrap reads no table.
 * @param {object} actor
 * @returns {Record<string, {speedFactor: number}>}
 */
export function speedValuesOf(actor) {
  const values = {};
  for (const effect of actor?.appliedEffects ?? actor?.effects ?? []) {
    if (effect?.disabled) continue;
    const source = sourceOf(effect);
    for (const path of PATHS) {
      for (const change of listAt(source, path) ?? []) {
        if (!isSpeed(change)) continue;
        const figure = numOrNull(change.value);
        if (figure != null) values[change.key.slice(SPEED_KEY_PREFIX.length)] = { [SPEED_SLOT]: figure };
      }
    }
  }
  return values;
}
