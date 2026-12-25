// @ts-check
/**
 * The Foundry-free half of a place's THINGS: the one list of what stands at a
 * place, in the one shape every feature reads, and the registry that says which
 * kind a dropped document becomes. Pure over plain data, so it imports under
 * Node and is unit-tested offline.
 *
 * A thing is `{id, kind, ref, hidden, hint, point, params, layers, state}`:
 *
 * - `ref` is the uuid of the document the thing stands for (a pointer, never a
 *   copy), or null for a thing that stands for nothing but itself;
 * - `hidden` and `hint` are authored: the thing starts unseen by players, and
 *   the Judge's optional line the table sees when something more remains;
 * - `point` is `{x, y}` in scene pixels where a map drop put it, else null;
 * - `params` is the kind registrant's authored figures;
 * - `layers` is `{hasty?, methodical?}`, whose keys belong to the feature that
 *   reads them: it arrives here as a normalizer argument, never as an import;
 * - `state` is runtime progress, and the only part a Reset clears.
 *
 * `params` and `state` are the registrants' own and are kept whole, unknown
 * keys included: this file never strips what it does not know. The list is
 * written whole by one GM client, so whatever `normalizeThings` drops is gone
 * at the next write; the drop set is three cases and no more (see there).
 */

/** The kinds of thing a place carries. */
export const THING_KINDS = Object.freeze({
  BODY: "body",
  CONTAINER: "container",
  FIXTURE: "fixture",
  EXIT: "exit",
  TRAP: "trap",
  OBSTACLE: "obstacle",
  CONDITION: "condition",
  LOT: "lot",
  FLOOR: "floor",
});

/** @type {Set<string>} */
const KIND_VALUES = new Set(Object.values(THING_KINDS));

/** The layer names a thing may carry. */
export const LAYER_NAMES = Object.freeze(["hasty", "methodical"]);

/** The prefix of an id this file assigns. */
const THING_ID_PREFIX = "thing-";

/** @typedef {Record<string, unknown>} Plain  Plain data a registrant owns; its keys are the registrant's. */

/**
 * @typedef {object} Thing
 * @property {string} id
 * @property {string} kind  One of `THING_KINDS`.
 * @property {string | null} ref
 * @property {boolean} hidden
 * @property {string | null} hint
 * @property {{x: number, y: number} | null} point
 * @property {Plain} params
 * @property {Record<string, Plain>} layers
 * @property {Plain} state
 */

/** @typedef {readonly ({id?: string | null} | null | undefined)[]} IdHolders  A list whose entries may carry an id. */

/** @typedef {Partial<Record<"id" | "kind" | "ref" | "hidden" | "hint" | "point" | "params" | "state" | "layers", unknown>>} RawThing  A stored entry, whatever it holds. */

/** @typedef {(layer: Plain, name: string, thing: Thing) => Plain | null} LayerNormalizer */

/** @typedef {{layer?: LayerNormalizer | null | undefined}} ThingOptions */

/**
 * @param {unknown} value
 * @returns {value is Plain}
 */
const isPlain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * A deep copy of plain data, so a returned list shares nothing with its input.
 * @template T
 * @param {T} value
 * @returns {T}
 */
const copy = (value) => structuredClone(value);

/**
 * `{x, y}` from two finite numbers, else null.
 * @param {unknown} raw
 * @returns {{x: number, y: number} | null}
 */
function pointOf(raw) {
  if (!isPlain(raw)) return null;
  /** @type {Partial<Record<"x" | "y", unknown>>} */
  const at = raw;
  const x = at.x === null || at.x === "" ? NaN : Number(at.x);
  const y = at.y === null || at.y === "" ? NaN : Number(at.y);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * One thing in its signed shape, or null when it is not a thing (not an
 * object, or a kind this module does not name). A missing id reads as "" and
 * `normalizeThings` / `addThing` assign one.
 *
 * @param {unknown} raw
 * @param {object} [options]
 * @param {LayerNormalizer | null | undefined} [options.layer]
 *   the feature's normalizer for one authored layer; absent, a layer is kept as given.
 *   Returning null drops that layer.
 * @returns {Thing | null}
 */
export function normalizeThing(raw, { layer = null } = {}) {
  if (!isPlain(raw)) return null;
  /** @type {RawThing} */
  const stored = raw;
  const { kind } = stored;
  if (typeof kind !== "string" || !KIND_VALUES.has(kind)) return null;
  const hint = typeof stored.hint === "string" ? stored.hint.trim() : "";
  /** @type {Thing} */
  const thing = {
    id: typeof stored.id === "string" ? stored.id.trim() : "",
    kind,
    ref: typeof stored.ref === "string" && stored.ref ? stored.ref : null,
    hidden: stored.hidden === true,
    hint: hint || null,
    point: pointOf(stored.point),
    params: isPlain(stored.params) ? copy(stored.params) : {},
    layers: {},
    state: isPlain(stored.state) ? copy(stored.state) : {},
  };
  for (const name of LAYER_NAMES) {
    const authored = isPlain(stored.layers) ? stored.layers[name] : undefined;
    if (!isPlain(authored)) continue;
    const kept = layer ? layer(copy(authored), name, thing) : copy(authored);
    if (isPlain(kept)) thing.layers[name] = kept;
  }
  return thing;
}

/**
 * The next id a list has no use for: `thing-<n>` past the highest `thing-<n>`
 * already in it. An id is never reused below the highest, so a reference to a
 * removed thing does not land on a later one unless the highest was removed.
 * @param {IdHolders | null | undefined} list
 * @returns {string}
 */
export function nextThingId(list) {
  let top = 0;
  for (const thing of list ?? []) {
    const id = thing?.id ?? "";
    if (/^thing-\d+$/u.test(id)) top = Math.max(top, Number(id.slice(THING_ID_PREFIX.length)));
  }
  return `${THING_ID_PREFIX}${top + 1}`;
}

/**
 * A stored list read into its signed shape: a NEW list, the input untouched.
 * It drops exactly three cases: an entry that is not an object, an entry whose
 * kind is not one of `THING_KINDS`, and a second entry carrying an id an
 * earlier one holds. A missing id is assigned, never dropped. Unknown keys
 * inside `params` and `state` are kept.
 *
 * @param {unknown} list  a stored list; anything that is not an array reads as empty
 * @param {ThingOptions} [options] see `normalizeThing`
 * @returns {Thing[]}
 */
export function normalizeThings(list, options = {}) {
  /** @type {Thing[]} */
  const out = [];
  /** @type {Set<string>} */
  const taken = new Set();
  /** @type {Thing[]} */
  const unnamed = [];
  /** @type {unknown[]} */
  const entries = Array.isArray(list) ? list : [];
  for (const raw of entries) {
    const thing = normalizeThing(raw, options);
    if (!thing) continue;
    if (thing.id) {
      if (taken.has(thing.id)) continue;
      taken.add(thing.id);
    } else {
      unnamed.push(thing);
    }
    out.push(thing);
  }
  for (const thing of unnamed) {
    thing.id = nextThingId(out);
    taken.add(thing.id);
  }
  return out;
}

/**
 * The list with one thing added: a NEW list, the inputs untouched. The thing
 * is normalized; an id it does not carry comes from `makeId` (default
 * `nextThingId`). A kind this module does not name, or an id the list already
 * holds, throws: both are a caller's bug and a silent drop would lose the drop.
 *
 * @param {unknown} list
 * @param {unknown} thing
 * @param {object} [options]
 * @param {LayerNormalizer | null | undefined} [options.layer] as in `normalizeThing`
 * @param {(list: Thing[]) => string} [options.makeId] the id of a thing that has none
 * @returns {Thing[]}
 */
export function addThing(list, thing, { layer = null, makeId = nextThingId } = {}) {
  const next = normalizeThings(list, { layer });
  const added = normalizeThing(thing, { layer });
  if (!added) throw new TypeError("addThing: not a thing of a known kind");
  added.id ||= makeId(next);
  if (next.some((held) => held.id === added.id)) throw new RangeError(`addThing: id ${added.id} is taken`);
  next.push(added);
  return next;
}

/**
 * The list without the thing of this id: a NEW list, the input untouched.
 * @param {unknown} list
 * @param {string} id
 * @param {ThingOptions} [options] see `normalizeThing`
 * @returns {Thing[]}
 */
export function removeThing(list, id, options = {}) {
  return normalizeThings(list, options).filter((thing) => thing.id !== id);
}

/**
 * The list with one thing's `state` cleared: a NEW list, the input untouched.
 * Its authored fields (`hidden`, `hint`, `point`, `params`, `layers`) stay, and
 * so does every other thing. An id the list does not hold changes nothing.
 * @param {unknown} list
 * @param {string} id
 * @param {ThingOptions} [options] see `normalizeThing`
 * @returns {Thing[]}
 */
export function resetThing(list, id, options = {}) {
  return normalizeThings(list, options).map((thing) => (thing.id === id ? { ...thing, state: {} } : thing));
}

/**
 * What a trap thing says of itself: `known` once it is not hidden or a scene search has `shown` it, and `handled` where
 * walking into the place never springs it.
 * @param {{hidden?: boolean, params?: Plain, state?: Plain}} thing
 * @returns {{shown: boolean, known: boolean, handled: boolean}}
 */
export function trapMarks({ hidden, params, state }) {
  const shown = state?.["shown"] === true;
  return { shown, known: !hidden || shown, handled: params?.["handled"] === true };
}

/**
 * The list with one thing patched, found by id: a NEW list, the input untouched.
 * `patch.hidden`, when a boolean, replaces the thing's `hidden`; `patch.state`
 * names keys of its `state`, each replacing the stored value whole (so an
 * emptied ledger is empty, not merged back) while every key the patch does not
 * name stays. Nothing else is writable here. An id the list does not hold
 * changes nothing.
 *
 * @param {unknown} list
 * @param {string} id
 * @param {{hidden?: boolean, state?: Plain} | null | undefined} patch
 * @param {ThingOptions} [options] see `normalizeThing`
 * @returns {Thing[]}
 */
export function patchThing(list, id, patch, options = {}) {
  return normalizeThings(list, options).map((thing) => {
    if (thing.id !== id) return thing;
    const state = { ...thing.state };
    for (const [key, value] of Object.entries(isPlain(patch?.state) ? patch.state : {})) {
      if (value !== undefined) state[key] = copy(value);
    }
    return { ...thing, hidden: typeof patch?.hidden === "boolean" ? patch.hidden : thing.hidden, state };
  });
}

/**
 * `base` with `patch` merged over it, key by key: a plain object merges one
 * level down, a `null` removes the key, `undefined` is skipped and anything
 * else (an array included) replaces the stored value whole. A new object.
 * @param {unknown} base
 * @param {unknown} patch
 * @returns {Plain}
 */
function mergeAuthored(base, patch) {
  /** @type {Plain} */
  const out = isPlain(base) ? copy(base) : {};
  for (const [key, value] of Object.entries(isPlain(patch) ? patch : {})) {
    if (value === undefined) continue;
    if (value === null) {
      delete out[key];
    } else if (isPlain(value) && isPlain(out[key])) {
      out[key] = mergeAuthored(out[key], value);
    } else if (isPlain(value)) {
      out[key] = mergeAuthored({}, value);
    } else {
      out[key] = copy(value);
    }
  }
  return out;
}

/**
 * The list with the authored half of some things changed: a NEW list, the input
 * untouched. Each edit is `{id, patch}`, found by id; an id the list does not
 * hold changes nothing. `patch.hidden`, when a boolean, replaces `hidden`;
 * `patch.hint`, a string or null, replaces `hint`; `patch.layers` names layers
 * (`LAYER_NAMES`), each a patch merged over the stored layer key by key
 * (`null` removes a key, a plain object merges one level down, an array
 * replaces the stored one) or `null` to remove the layer. A layer left with no
 * keys is removed. `patch.params` is merged over the stored `params` the same
 * way: a key it names is replaced, `null` removes it, and a key it does not
 * name stays, so one figure is written without the registrant's other keys
 * being read or rewritten. `state`, `ref`, `point` and `kind` are never
 * written here, and a layer key the patch does not name stays as stored, so a
 * caller holding an overlaid view (a feature's runtime keys laid over the
 * authored layer) writes only the keys it names.
 *
 * @param {unknown} list
 * @param {unknown} edits  an array of `{id: string, patch: {hidden?: boolean, hint?: string|null, layers?: object, params?: object}}`; anything else reads as no edits
 * @param {ThingOptions} [options] see `normalizeThing`
 * @returns {Thing[]}
 */
export function reviseThings(list, edits, options = {}) {
  /** @type {Map<string, unknown>} */
  const byId = new Map();
  /** @type {unknown[]} */
  const entries = Array.isArray(edits) ? edits : [];
  for (const edit of entries) {
    if (isPlain(edit) && typeof edit["id"] === "string") byId.set(edit["id"], edit["patch"]);
  }
  return normalizeThings(list, options).map((thing) => {
    if (!byId.has(thing.id)) return thing;
    const given = byId.get(thing.id);
    /** @type {Partial<Record<"hidden" | "hint" | "layers" | "params", unknown>>} */
    const patch = isPlain(given) ? given : {};
    const next = { ...thing, layers: { ...thing.layers } };
    if (typeof patch.hidden === "boolean") next.hidden = patch.hidden;
    if (patch.hint === null || typeof patch.hint === "string") next.hint = (patch.hint ?? "").trim() || null;
    if (isPlain(patch.params)) next.params = mergeAuthored(next.params, patch.params);
    for (const name of LAYER_NAMES) {
      if (!isPlain(patch.layers) || !(name in patch.layers) || patch.layers[name] === undefined) continue;
      const merged = patch.layers[name] === null ? null : mergeAuthored(next.layers[name], patch.layers[name]);
      if (merged && Object.keys(merged).length) {
        next.layers[name] = merged;
      } else {
        delete next.layers[name];
      }
    }
    return next;
  });
}

/* -------------------------------------------- */
/*  What a drop becomes                          */
/* -------------------------------------------- */

/** @type {Map<string, {accepts: (drop: object) => boolean}>} */
const KIND_TABLE = new Map();

/**
 * Register one kind of thing with what it accepts. The ONE table: a feature
 * names the kind it owns and a predicate over the drop descriptor (an opaque
 * object, typically `{documentName, type, uuid, document}`). A kind has one
 * registrant; registering it again throws. Returns the unregister function.
 *
 * @param {string} kind one of `THING_KINDS`
 * @param {object} spec
 * @param {((drop: object) => boolean) | undefined} spec.accepts  required; a registration without it throws
 * @returns {() => void}
 */
export function registerThingKind(kind, { accepts }) {
  if (!KIND_VALUES.has(kind)) throw new RangeError(`registerThingKind: ${kind} is not a thing kind`);
  if (typeof accepts !== "function") throw new TypeError("registerThingKind: accepts must be a function");
  if (KIND_TABLE.has(kind)) throw new Error(`registerThingKind: ${kind} already has a registrant`);
  const entry = { accepts };
  KIND_TABLE.set(kind, entry);
  return () => {
    if (KIND_TABLE.get(kind) === entry) KIND_TABLE.delete(kind);
  };
}

/**
 * Every registered kind that accepts this drop, in the order they registered.
 * @param {object} drop
 * @returns {string[]}
 */
export function kindsAccepting(drop) {
  /** @type {string[]} */
  const kinds = [];
  for (const [kind, { accepts }] of KIND_TABLE) if (accepts(drop)) kinds.push(kind);
  return kinds;
}

/**
 * The one kind this drop becomes, or null when no kind accepts it or more than
 * one does (an ambiguous drop is the caller's to ask about, from
 * `kindsAccepting`).
 * @param {object} drop
 * @returns {string | null}
 */
export function kindOfDrop(drop) {
  const kinds = kindsAccepting(drop);
  return kinds.length === 1 ? (kinds[0] ?? null) : null;
}
