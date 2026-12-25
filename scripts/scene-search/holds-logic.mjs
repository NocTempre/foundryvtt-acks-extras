// @ts-check
/**
 * What the Judge says a thing of a place holds, on plain data: the list kept in
 * the thing's `params.holds`, and the sources a scene deals from it when it
 * opens. A row is the lair's own hoard (whatever the fight's creatures have), a
 * hoard of one treasure type, an item or a rollable table.
 *
 * A row is dealt once. The rows dealt are named in the thing's `state.dealt`, so
 * a second search of the place deals nothing again, and a Reset of the thing,
 * which clears its state, fills it anew.
 */
import { LAYER_NAMES } from "../lib/place-things-logic.mjs";
import { letterOf } from "../treasure/search-logic.mjs";
import { LAYER } from "./constants.mjs";

/** What a row of the list may be. */
export const HOLD = Object.freeze({ LAIR: "lair", HOARD: "hoard", ITEM: "item", TABLE: "table" });

/** @typedef {{id: string, kind: string, layer: string, letter: string|null, uuid: string|null, count: number|null, name: string}} Hold  `count` is how many of an item it holds, null for the item as it stands. */
/** @typedef {{id: string, params?: Record<string, unknown>, state?: Record<string, unknown>}} Holder  A thing of a place's list. */

/** @type {(value: unknown) => string} */
const text = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isPlain(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * How many of an item a row holds: a whole number of one or more, else null.
 * @param {unknown} value
 * @returns {number|null}
 */
export function holdCountOf(value) {
  const typed = typeof value === "number" || typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isSafeInteger(typed) && typed >= 1 ? typed : null;
}

/**
 * One stored row in its clean shape, or null where it names nothing to deal.
 * @param {unknown} raw
 * @returns {Hold|null}
 */
function normalizeHold(raw) {
  if (!isPlain(raw) || !text(raw["id"])) return null;
  const kind = text(raw["kind"]);
  const letter = kind === HOLD.HOARD ? letterOf(raw["letter"]) : null;
  const uuid = kind === HOLD.ITEM || kind === HOLD.TABLE ? text(raw["uuid"]) || null : null;
  if (kind !== HOLD.LAIR && !letter && !uuid) return null;
  const layer = text(raw["layer"]);
  const count = kind === HOLD.ITEM ? holdCountOf(raw["count"]) : null;
  return { id: text(raw["id"]), kind, layer: LAYER_NAMES.includes(layer) ? layer : LAYER.METHODICAL, letter, uuid, count, name: text(raw["name"]) };
}

/**
 * The rows of a thing's list, in order; a row that names nothing is dropped.
 * @param {Holder|null|undefined} thing
 * @returns {Hold[]}
 */
export function holdsOf(thing) {
  const list = thing?.params?.["holds"];
  /** @type {Hold[]} */
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const hold = normalizeHold(raw);
    if (hold && out.every((held) => held.id !== hold.id)) out.push(hold);
  }
  return out;
}

/**
 * The ids of the rows a scene has already dealt from a thing.
 * @param {Holder|null|undefined} thing
 * @returns {string[]}
 */
const dealtOf = (thing) => {
  const list = thing?.state?.["dealt"];
  return Array.isArray(list) ? list.map(text).filter(Boolean) : [];
};

/**
 * The rows of a thing still to be dealt; the lair's row is never spent, since
 * each fight brings its own hoard.
 * @param {Holder} thing
 * @returns {Hold[]}
 */
export function holdsToDeal(thing) {
  const spent = new Set(dealtOf(thing));
  return holdsOf(thing).filter((hold) => hold.kind !== HOLD.LAIR && !spent.has(hold.id));
}

/**
 * The thing that holds the lair's hoard: the first whose list says so, or null.
 * @template {Holder} T
 * @param {readonly T[]} things
 * @returns {T|null}
 */
export const lairHolder = (things) => things.find((thing) => holdsOf(thing).some((hold) => hold.kind === HOLD.LAIR)) ?? null;

/**
 * The list with a row added, under an id no row of it has or had.
 * @param {Holder} thing
 * @param {{kind: string, layer?: string, letter?: string|null, uuid?: string|null, count?: number|null, name?: string}} row
 * @returns {Hold[]|null} null where the row names nothing to deal, or the lair's row is already there
 */
export function withHold(thing, row) {
  const held = holdsOf(thing);
  const used = [...held.map((hold) => hold.id), ...dealtOf(thing)].map((id) => Number(/(?<=^hold-)\d+$/u.exec(id)?.[0] ?? 0));
  const added = normalizeHold({ ...row, id: `hold-${Math.max(0, ...used) + 1}` });
  if (!added || (added.kind === HOLD.LAIR && held.some((hold) => hold.kind === HOLD.LAIR))) return null;
  return [...held, added];
}

/**
 * The state patch that marks a thing's rows dealt.
 * @param {Holder} thing
 * @param {readonly Hold[]} holds
 * @returns {{dealt: string[]}}
 */
export const dealtPatch = (thing, holds) => ({ dealt: [...new Set([...dealtOf(thing), ...holds.map((hold) => hold.id)])] });
