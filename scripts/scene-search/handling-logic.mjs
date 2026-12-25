// @ts-check
/**
 * What a hand does to a thing of a place, on plain data: the lock on a
 * container (`params.lock`, with what became of it in `state.lock`) and what
 * using a fixture does (`params.use`, with its uses in `state.used`). A Reset
 * of the thing clears its state, so it locks a chest again and readies a
 * fixture that works once.
 */
import { THING_KINDS } from "../lib/place-things-logic.mjs";

/** @typedef {{uuid: string, name: string, source: string|null}} LockKey */
/** @typedef {{locked: boolean, keys: LockKey[], lockMod: number, open: boolean, jammed: boolean, pickLock: Record<string, number>}} ChestLock  `locked` is as authored, `open` whether it has been opened since. */
/** @typedef {{id: string, kind: string, uuid: string, name: string}} UseSet */
/** @typedef {{on: boolean, text: string, once: boolean, sets: UseSet[], reveal: string[], doors: string[]}} Use */
/** @typedef {{kind?: unknown, params?: unknown, state?: unknown}} Handled  A thing or a scene entry. */

/** What using a fixture may set off: a trap goes off on whoever used it, a table is rolled on. */
export const USE_SET = Object.freeze({ TRAP: "trap", TABLE: "table" });

/** The `behind` value's second half for a thing shown by using a fixture, beside the two layers' names. */
export const BY_USE = "use";

/**
 * @param {unknown} value
 * @returns {Record<string, unknown>} the value where it is plain data, else an empty object
 */
const plain = (value) => (value !== null && typeof value === "object" && !Array.isArray(value) ? /** @type {Record<string, unknown>} */ (value) : {});

/** @type {(value: unknown) => string} */
const text = (value) => (typeof value === "string" ? value.trim() : "");

/** @type {(value: unknown) => Record<string, unknown>[]} */
const rows = (value) => (Array.isArray(value) ? value.map(plain) : []);

/** @type {(value: unknown) => string[]} */
const words = (value) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

/**
 * A container's lock, or null for a thing of any other kind.
 * @param {Handled|null|undefined} thing
 * @returns {ChestLock|null}
 */
export function lockOf(thing) {
  if (thing?.kind !== THING_KINDS.CONTAINER) return null;
  const { locked, keys, lockMod } = plain(plain(thing.params)["lock"]);
  const { open, jammed, pickLock } = plain(plain(thing.state)["lock"]);
  return {
    locked: locked === true,
    keys: rows(keys).filter((key) => text(key["uuid"])).map((key) => ({ uuid: text(key["uuid"]), name: text(key["name"]), source: text(key["source"]) || null })),
    lockMod: Number(lockMod) || 0,
    open: open === true,
    jammed: jammed === true,
    pickLock: Object.fromEntries(Object.entries(plain(pickLock)).flatMap(([id, level]) => (Number.isFinite(Number(level)) ? [[id, Number(level)]] : []))),
  };
}

/**
 * Whether a lock still holds this thing shut.
 * @param {Handled|null|undefined} thing
 * @returns {boolean}
 */
export function lockedShut(thing) {
  const lock = lockOf(thing);
  return lock !== null && lock.locked && !lock.open;
}

/**
 * What using a fixture does, or null for a thing of any other kind.
 * @param {Handled|null|undefined} thing
 * @returns {Use|null}
 */
export function useOf(thing) {
  if (thing?.kind !== THING_KINDS.FIXTURE) return null;
  const use = plain(plain(thing.params)["use"]);
  return {
    on: use["on"] === true,
    text: text(use["text"]),
    once: use["once"] === true,
    sets: rows(use["sets"]).flatMap((row) => (text(row["id"]) && text(row["uuid"]) ? [{ id: text(row["id"]), kind: row["kind"] === USE_SET.TABLE ? USE_SET.TABLE : USE_SET.TRAP, uuid: text(row["uuid"]), name: text(row["name"]) }] : [])),
    reveal: words(use["reveal"]),
    doors: words(use["doors"]),
  };
}

/**
 * How many times a fixture has been used since its last Reset.
 * @param {Handled|null|undefined} thing
 * @returns {number}
 */
export const timesUsed = (thing) => Math.max(0, Number(plain(plain(thing?.state)["used"])["times"]) || 0);

/**
 * Whether a fixture that works once has been used.
 * @param {Handled|null|undefined} thing
 * @returns {boolean}
 */
export const useSpent = (thing) => useOf(thing)?.once === true && timesUsed(thing) > 0;

/**
 * The keys of the things using this one shows, while it can be used.
 * @param {Handled|null|undefined} thing
 * @returns {string[]}
 */
export function shownByUse(thing) {
  const use = useOf(thing);
  return use?.on ? use.reveal : [];
}

/** @typedef {Record<string, unknown>|null|undefined} HandledPatch  The patch to a thing's `params`, null where the value is not one the field takes, undefined for a field that is not of this kind. */

/** @type {Record<string, (lock: ChestLock, value: unknown) => HandledPatch>} The lock fields of the rail. */
const LOCK_FIELDS = {
  lockLocked: (_lock, value) => ({ locked: value === true }),
  lockMod: (_lock, value) => (Number.isInteger(Number(value)) ? { lockMod: Number(value) || null } : null),
  lockKeyAdd: ({ keys }, value) => {
    const key = /** @type {LockKey} */ (value);
    return { keys: [...keys.filter(({ uuid }) => uuid !== key.uuid), key] };
  },
  lockKeyRemove: ({ keys }, value) => ({ keys: keys.filter(({ uuid }) => uuid !== value) }),
};

/** @type {Record<string, (use: Use, value: unknown) => HandledPatch>} The use fields of the rail. */
const USE_FIELDS = {
  useOn: (_use, value) => ({ on: value === true }),
  useText: (_use, value) => ({ text: text(value) || null }),
  useOnce: (_use, value) => ({ once: value === true }),
  useSetAdd: ({ sets }, value) => {
    const { kind, uuid, name } = /** @type {Omit<UseSet, "id">} */ (value);
    const taken = new Set(sets.map(({ id }) => id));
    let n = 1;
    while (taken.has(`set-${String(n)}`)) n += 1;
    return { sets: [...sets, { id: `set-${String(n)}`, kind, uuid, name }] };
  },
  useSetRemove: ({ sets }, value) => ({ sets: sets.filter(({ id }) => id !== value) }),
  useDoorAdd: ({ doors }, value) => ({ doors: [...new Set([...doors, text(value)])] }),
  useDoorRemove: ({ doors }, value) => ({ doors: doors.filter((id) => id !== value) }),
  useSaved: (_use, value) => {
    const { text: told, sets, reveal, doors } = /** @type {Use} */ (value);
    return { text: told || null, sets, reveal, doors };
  },
};

/**
 * The patch to a thing's `params` one of the rail's lock or use fields makes.
 * @param {Handled} thing
 * @param {string} field
 * @param {unknown} value
 * @returns {HandledPatch}
 */
export function handlingPatch(thing, field, value) {
  const [lock, use] = [lockOf(thing), useOf(thing)];
  const inLock = lock ? LOCK_FIELDS[field]?.(lock, value) : undefined;
  if (inLock !== undefined) return inLock && { lock: inLock };
  const inUse = use ? USE_FIELDS[field]?.(use, value) : undefined;
  return inUse && { use: inUse };
}
