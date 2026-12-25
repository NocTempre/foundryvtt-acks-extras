/**
 * Keying a place's things, on plain data: the edits a field of the keying rail
 * makes to the stored list, and the models the rail and the Things tab
 * draw from. No Foundry, no documents, no dice. Words arrive through `t(key,
 * data)` (every key is under `ROOT` or the screen's own roots) so a suite
 * supplies its own.
 *
 * Every field writes a key the thing already has (`lib/place-things-logic.mjs`):
 * `hidden`, `hint`, and one layer's `check`, `capability`, `anyone`, `tools`,
 * `turns` and `yields.clue`; an obstacle's Crossing fieldset writes the thing's
 * `params` and is `keying-crossing-logic.mjs`. "Behind a clue" is not a key of the hidden thing:
 * it is the other thing's `yields.reveal` naming this one, so a change of it
 * edits that other thing. Edits are computed against the list AS STORED and
 * name only the keys they change, so a view with a session's dealt lots laid
 * over its layers can never write those lots into the place.
 */
import { LAYER_NAMES, THING_KINDS } from "../lib/place-things-logic.mjs";
import { countKey } from "../lib/util.mjs";
import { CHECK, LAYER } from "./constants.mjs";
import { BY_USE, handlingPatch, lockOf, lockedShut, shownByUse, timesUsed, useOf, useSpent } from "./handling-logic.mjs";
import { HOLD, holdCountOf, holdsOf, withHold } from "./holds-logic.mjs";

/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {(key: string, data?: Record<string, unknown>) => string} Words */

/** The lang prefix of every word the rail and the Things tab say. */
export const ROOT = "ACKS-LOCATION.sceneSearch.keying.";

const SCREEN = "ACKS-LOCATION.sceneSearch.screen.";
const KIND = "ACKS-LOCATION.sceneSearch.kind.";

const CHECKS = Object.values(CHECK);

/** Why a change writes nothing, each a key under `ROOT` `refusal.`. */
export const KEYING_REFUSAL = Object.freeze({
  GONE: "gone",
  LAYER: "layer",
  CHECK: "check",
  TURNS: "turns",
  FRONT: "front",
  CYCLE: "cycle",
  FIELD: "field",
  MODIFIER: "modifier",
  HOLD: "hold",
  COUNT: "count",
  SETS: "sets",
});

/** A whole number of turns of one or more, else null. */
function turnsOf(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : NaN;
}

/** @typedef {{kind?: unknown, params?: unknown, layers?: Record<string, {yields?: {reveal?: string[]}} | undefined>}} Listed  A thing of the stored list, or an entry. */

/** @type {(thing: Listed | null | undefined) => string[]} The keys a thing shows, by its layers' reveals or by being used. */
const revealsOf = (thing) => [...(useOf(thing)?.reveal ?? []), ...LAYER_NAMES.flatMap((name) => thing?.layers?.[name]?.yields?.reveal ?? [])];

/**
 * The edit that adds a key to what using a thing shows or takes it off, or null where nothing changes.
 * @param {Listed} thing
 * @param {string} key
 * @param {boolean} want
 */
function useReveal(thing, key, want) {
  const reveal = useOf(thing)?.reveal ?? [];
  if (reveal.includes(key) === want) return null;
  return { use: { reveal: want ? [...reveal, key] : reveal.filter((held) => held !== key) } };
}

/**
 * Every thing key a thing reaches by its reveals, directly or through other
 * things' reveals. A clue behind this thing's own reveal chain cannot also be
 * the clue in front of it.
 * @param {Array<{key: string, layers: object}>} items things or entries, each with a `key` and its layers
 * @param {string} from a key
 * @returns {Set<string>}
 */
export function reachedFrom(items, from) {
  const seen = new Set();
  const queue = [from];
  while (queue.length) {
    const at = queue.pop();
    const here = items.find((item) => item.key === at);
    for (const key of revealsOf(here)) {
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push(key);
    }
  }
  return seen;
}

/** @type {(front: Listed | undefined, how: string) => boolean} Whether a thing can be in front of another by this layer, or by being used. */
const canFront = (front, how) => Boolean(front) && (LAYER_NAMES.includes(how) || (how === BY_USE && useOf(front) !== null));

/** @typedef {Listed & {id: string, layers: NonNullable<Listed["layers"]>}} Stored */

/**
 * The edits that put this thing behind one layer or the use of another thing, or behind none.
 * @param {Stored[]} list
 * @param {string} id
 * @param {string|null} ref
 */
function behindEdits(list, id, ref) {
  const key = `thing:${id}`;
  let frontId = null;
  let frontLayer = null;
  if (ref) {
    [frontId, frontLayer] = ref.split(":", 2);
    if (!canFront(list.find((thing) => thing.id === frontId), frontLayer) || frontId === id) return { edits: [], refusal: KEYING_REFUSAL.FRONT };
    const items = list.map((thing) => ({ ...thing, key: `thing:${thing.id}` }));
    if (reachedFrom(items, key).has(`thing:${frontId}`)) return { edits: [], refusal: KEYING_REFUSAL.CYCLE };
  }
  const edits = [];
  for (const thing of list) {
    const layers = {};
    for (const name of LAYER_NAMES) {
      const reveal = Array.isArray(thing.layers[name]?.yields?.reveal) ? thing.layers[name].yields.reveal : [];
      const has = reveal.includes(key);
      const want = thing.id === frontId && name === frontLayer;
      if (has === want) continue;
      const next = want ? [...reveal, key] : reveal.filter((k) => k !== key);
      layers[name] = { yields: { reveal: next.length ? next : null } };
    }
    const params = useReveal(thing, key, thing.id === frontId && frontLayer === BY_USE);
    if (params || Object.keys(layers).length) edits.push({ id: thing.id, patch: { layers, ...(params ? { params } : {}) } });
  }
  return { edits, refusal: null };
}

/**
 * The edits one change of the rail makes, from the list as stored: `{edits,
 * refusal}`, `edits` being what lib's `reviseThings` takes and `refusal` a
 * `KEYING_REFUSAL` where the change writes nothing. A change is `{field,
 * layer?, value}`:
 *
 * - `hidden` (boolean) and `hint` (text; blank removes the line);
 * - `walkIn` (boolean): whether walking into the place springs this trap;
 * - `name` (text; blank gives back the thing's own) and `searchModifier` (a
 *   whole number; blank removes it);
 * - `holdAdd` (a list of rows as `withHold` takes them), `holdRemove` (a row's id) and
 *   `holdCount` (`{id, count}`, a blank count giving back the item as it stands);
 * - per layer: `check` (one of `CHECK`; leaving `skill` drops the named
 *   capability, which a search would otherwise ask for), `capability` (a token,
 *   blank removes it), `anyone` (boolean), `clue` (text; blank removes it),
 *   `turns` (a whole number of one or more; blank removes it), `toolAdd` and
 *   `toolRemove` (an item uuid);
 * - a container's lock and a fixture's use, as `handlingPatch` takes them;
 * - `behind`: `"<thing id>:<layer>"` puts this thing behind that layer of that
 *   other thing, or `"<thing id>:use"` behind using it, and takes it from any other it was behind, `""` behind none.
 *
 * @param {object[]} list the place's things as stored
 * @param {string} id the thing being keyed
 * @param {{field: string, layer?: string, value?: unknown}} change
 */
export function editsFor(list, id, change) {
  const thing = (Array.isArray(list) ? list : []).find((held) => held.id === id);
  if (!thing) return { edits: [], refusal: KEYING_REFUSAL.GONE };
  const { field, layer, value } = change ?? {};
  const one = (patch) => ({ edits: [{ id, patch }], refusal: null });
  if (field === "hidden") return one({ hidden: value === true });
  if (field === "walkIn") return one({ params: { handled: value === true ? null : true } });
  if (field === "hint") return one({ hint: typeof value === "string" ? value.trim() || null : null });
  if (field === "behind") return behindEdits(list, id, value);
  const handled = handlingPatch(thing, field, value);
  if (handled !== undefined) return handled ? one({ params: handled }) : { edits: [], refusal: KEYING_REFUSAL.MODIFIER };
  const typed = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  if (field === "name") return one({ params: { name: typed || null } });
  if (field === "searchModifier") {
    return Number.isInteger(Number(typed)) ? one({ params: { searchModifier: typed === "" ? null : Number(typed) } }) : { edits: [], refusal: KEYING_REFUSAL.MODIFIER };
  }
  if (field === "holdRemove") return one({ params: { holds: holdsOf(thing).filter((hold) => hold.id !== value) } });
  if (field === "holdCount") {
    const { id: row, count } = /** @type {{id: string, count: string|number|null}} */ (value);
    const blank = String(count ?? "").trim() === "";
    if (!blank && holdCountOf(count) === null) return { edits: [], refusal: KEYING_REFUSAL.COUNT };
    return one({ params: { holds: holdsOf(thing).map((hold) => (hold.id === row ? { ...hold, count: blank ? null : holdCountOf(count) } : hold)) } });
  }
  if (field === "holdAdd") {
    const added = (Array.isArray(value) ? value : [value]).reduce((held, row) => (held ? withHold({ ...thing, params: { ...thing.params, holds: held } }, row) : null), holdsOf(thing));
    return added ? one({ params: { holds: added } }) : { edits: [], refusal: KEYING_REFUSAL.HOLD };
  }
  if (!LAYER_NAMES.includes(layer)) return { edits: [], refusal: KEYING_REFUSAL.LAYER };
  const set = (patch) => one({ layers: { [layer]: patch } });
  const stored = Array.isArray(thing.layers[layer]?.tools) ? thing.layers[layer].tools : [];
  const text = typeof value === "string" ? value.trim() : "";
  switch (field) {
    case "check":
      if (!CHECKS.includes(value)) return { edits: [], refusal: KEYING_REFUSAL.CHECK };
      return set({ check: value, ...(value === CHECK.SKILL ? {} : { capability: null }) });
    case "capability":
      return set({ capability: text || null });
    case "anyone":
      return set({ anyone: value === true });
    case "clue":
      return set({ yields: { clue: text || null } });
    case "turns": {
      const turns = turnsOf(value);
      return Number.isNaN(turns) ? { edits: [], refusal: KEYING_REFUSAL.TURNS } : set({ turns });
    }
    case "toolAdd":
      return text ? set({ tools: [...new Set([...stored, text])] }) : { edits: [], refusal: KEYING_REFUSAL.FIELD };
    case "toolRemove":
      return set({ tools: stored.filter((uuid) => uuid !== text) });
    default:
      return { edits: [], refusal: KEYING_REFUSAL.FIELD };
  }
}

/**
 * The edits that take every reveal of a thing key out of a list: what a
 * removed thing leaves behind, so a later thing given its id is not shown by a
 * clue that named the old one.
 * @param {Array<Listed & {id: string}>} list
 * @param {string} key
 */
export function withoutReveals(list, key) {
  const edits = [];
  for (const thing of Array.isArray(list) ? list : []) {
    const layers = {};
    for (const name of LAYER_NAMES) {
      const reveal = Array.isArray(thing.layers?.[name]?.yields?.reveal) ? thing.layers[name].yields.reveal : [];
      if (!reveal.includes(key)) continue;
      const next = reveal.filter((k) => k !== key);
      layers[name] = { yields: { reveal: next.length ? next : null } };
    }
    const params = useReveal(thing, key, false);
    if (params || Object.keys(layers).length) edits.push({ id: thing.id, patch: { layers, ...(params ? { params } : {}) } });
  }
  return edits;
}

/* -------------------------------------------- */
/*  The rail                                     */
/* -------------------------------------------- */

/** Where an entry that is not a thing of the list came from, as the word under `derived.` that says so. */
const derivedWord = (entry) => (entry.source === "door" ? "door" : entry.source === "oldTrap" ? "oldTrap" : "body");

/** @type {(name: string, t: Words) => string} The `how` word of a layer: hastily or methodically. */
const howOf = (name, t) => t(`${SCREEN}how.${name}`);

/**
 * The select the Behind field is: nothing, then every other thing's each layer, minus those that would loop.
 * @param {SceneEntry} entry
 * @param {SceneEntry[]} entries
 * @param {Words} t
 * @param {Map<string, string>} names
 */
function behindOf(entry, entries, t, names) {
  const reaches = reachedFrom(entries, entry.key);
  const options = [];
  for (const other of entries) {
    if (other.source !== "thing" || other.key === entry.key || reaches.has(other.key)) continue;
    for (const name of LAYER_NAMES) options.push({ value: `${other.id}:${name}`, label: t(`${ROOT}behind.option`, { name: names.get(other.key) ?? "", how: howOf(name, t) }) });
    if (useOf(other)?.on) options.push({ value: `${other.id}:${BY_USE}`, label: t(`${ROOT}behind.option`, { name: names.get(other.key) ?? "", how: howOf(BY_USE, t) }) });
  }
  const current = entries.flatMap((other) => LAYER_NAMES.filter((name) => other.key !== entry.key && other.layers[name].yields.reveal.includes(entry.key)).map((name) => `${other.id}:${name}`).concat(shownByUse(other).includes(entry.key) ? [`${other.id}:${BY_USE}`] : []))[0] ?? "";
  const listed = options.some((o) => o.value === current);
  const rows = [{ value: "", label: t(`${ROOT}behind.none`) }, ...options];
  return {
    disabled: !entry.hidden,
    value: listed ? current : "",
    options: rows.map((o) => ({ ...o, selected: o.value === (listed ? current : "") })),
  };
}

/**
 * One layer's fields.
 * @param {SceneEntry} entry
 * @param {string} name
 * @param {Words} t
 * @param {{proficiencies: Array<{token: string, label: string}>, nameOfRef: (uuid: string) => string}} words
 */
function layerFieldsOf(entry, name, t, { proficiencies, nameOfRef }) {
  const layer = entry.layers[name];
  const checkOptions = [
    { value: CHECK.INSPECT, label: t(`${ROOT}check.inspect`) },
    { value: CHECK.SEARCH, label: t(`${ROOT}check.search.${name}`) },
    { value: CHECK.SKILL, label: t(`${ROOT}check.skill`) },
  ];
  const choices = proficiencies.some((p) => p.token === layer.capability) || !layer.capability ? proficiencies : [...proficiencies, { token: layer.capability, label: layer.capability.replace(/^kw:/iu, "") }];
  const lots = layer.yields.lots.length;
  const reveals = layer.yields.reveal.length;
  return {
    layer: name,
    legend: t(`${SCREEN}layer.${name}`),
    check: { value: layer.check, options: checkOptions.map((o) => ({ ...o, selected: o.value === layer.check })) },
    skill: layer.check === CHECK.SKILL
      ? {
          value: layer.capability ?? "",
          unnamed: !layer.capability,
          options: [{ value: "", label: t(`${ROOT}skill.none`), selected: !layer.capability }, ...choices.map((p) => ({ value: p.token, label: p.label, selected: p.token === layer.capability }))],
        }
      : null,
    anyone: name === LAYER.HASTY ? { on: layer.anyone } : null,
    clue: layer.yields.clue ?? "",
    held: [
      ...(lots ? [t(countKey(`${ROOT}yields.lots`, lots), { n: lots })] : []),
      ...(reveals ? [t(countKey(`${ROOT}yields.reveals`, reveals), { n: reveals })] : []),
    ],
    tools: name === LAYER.METHODICAL ? { list: layer.tools.map((uuid) => ({ uuid, name: nameOfRef(uuid) || uuid })) } : null,
    turns: name === LAYER.METHODICAL ? { value: layer.turns ?? "" } : null,
  };
}

/**
 * What a thing holds, a line each, and whether the room's own row, the lair's hoard, may still be added.
 * @param {SceneEntry} entry
 * @param {Words} t
 * @param {string[]} letters
 */
function holdsRail(entry, t, letters) {
  const held = holdsOf(entry);
  const dealt = Array.isArray(entry.state.dealt) ? entry.state.dealt : [];
  return {
    rows: held.map((hold) => ({
      id: hold.id,
      name: hold.name || t(`${ROOT}holds.${hold.kind}`, { letter: hold.letter ?? "" }),
      note: dealt.includes(hold.id) ? t(`${ROOT}holds.dealt`) : t(`${ROOT}holds.${hold.kind === HOLD.ITEM ? "waits" : "rolled"}`),
      counted: hold.kind === HOLD.ITEM ? { value: hold.count ?? "", label: t(`${ROOT}holds.count`, { name: hold.name || t(`${ROOT}holds.item`) }) } : null,
      remove: t(`${ROOT}holds.remove`, { name: hold.name || t(`${ROOT}holds.${hold.kind}`, { letter: hold.letter ?? "" }) }),
    })),
    lair: held.every((hold) => hold.kind !== HOLD.LAIR),
    letters,
  };
}

/**
 * A container's lock as the rail draws it, or null.
 * @param {SceneEntry} entry
 * @param {Words} t
 */
function lockRail(entry, t) {
  const lock = lockOf(entry);
  if (!lock) return null;
  const shut = lockedShut(entry);
  return {
    locked: lock.locked,
    mod: lock.lockMod || "",
    jammed: lock.jammed,
    keys: lock.keys.map((key) => ({ ...key, remove: t(`${ROOT}lock.keyRemove`, { name: key.name }) })),
    state: t(`${ROOT}lock.${shut ? "shut" : "opened"}`),
    toggle: t(`${ROOT}lock.${shut ? "open" : "close"}`),
  };
}

/**
 * A fixture's use as the rail draws it, or null.
 * @param {SceneEntry} entry
 * @param {EffectsOf} effects
 * @param {Words} t
 */
function useRail(entry, effects, t) {
  const use = useOf(entry);
  if (!use) return null;
  const times = timesUsed(entry);
  return {
    on: use.on,
    text: use.text,
    once: use.once,
    spent: useSpent(entry),
    effects: effects(use).map((row) => ({ ...row, remove: t(`${ROOT}use.remove`, { name: row.label }) })),
    state: times > 0 ? t(countKey(`${ROOT}use.times`, times), { n: times }) : "",
  };
}

/** @typedef {(use: import("./handling-logic.mjs").Use) => Array<{id: string, what: string, label: string}>} EffectsOf */

/**
 * The keying rail of one entry: its fields as they read now, ready to draw.
 * A thing of the list is keyable; a door, an old-style trap zone or a fight's
 * body is read from elsewhere and the rail says so and holds no field.
 *
 * @param {SceneEntry} entry one of the scene's entries
 * @param {SceneEntry[]} entries every entry of the scene, the Judge's view
 * @param {object} input
 * @param {Map<string, string>} input.names the plate name of each entry, by key
 * @param {Array<{token: string, label: string}>} [input.proficiencies] what a Proficiency check may name
 * @param {string[]} [input.letters] the treasure types a hoard may be picked from
 * @param {(uuid: string) => string} [input.nameOfRef] a document's name by uuid
 * @param {(state: unknown) => boolean} [input.trapIsSet] whether a trap in this stored state can still go off
 * @param {EffectsOf} [input.effects] what using a fixture does, a named row each
 * @param {Words} input.t the words
 * @returns {object}
 */
export function railOf(entry, entries, { names, proficiencies = [], letters = [], nameOfRef = () => "", trapIsSet = () => false, effects = () => [], t }) {
  const name = names.get(entry.key) ?? "";
  const head = { key: entry.key, name, kindWord: t(`${KIND}${entry.kind}`), title: t(`${ROOT}title`, { name }) };
  if (entry.source !== "thing") return { ...head, keyable: false, derivedNote: t(`${ROOT}derived.${derivedWord(entry)}`) };
  const shown = entry.state.shown === true;
  return {
    ...head,
    keyable: true,
    id: entry.id,
    ownName: typeof entry.params.name === "string" ? entry.params.name : "",
    room: entry.kind === THING_KINDS.FLOOR ? { modifier: entry.params.searchModifier ?? "" } : null,
    trap: entry.kind === THING_KINDS.TRAP ? { walkIn: entry.params.handled !== true, canSpring: Boolean(entry.ref) && trapIsSet(entry.state.state) } : null,
    lock: lockRail(entry, t),
    use: useRail(entry, effects, t),
    holds: holdsRail(entry, t, letters),
    hidden: entry.hidden,
    canShow: entry.hidden && !shown,
    behind: behindOf(entry, entries, t, names),
    hint: entry.hint ?? "",
    hintPlaceholder: t(`${SCREEN}tell.generic`),
    layers: LAYER_NAMES.map((layerName) => layerFieldsOf(entry, layerName, t, { proficiencies, nameOfRef })),
  };
}

/**
 * The pages a rail has, in the order of their tabs: a map's own entry, which nothing here keys, has the one that says so.
 * @param {object} rail as `railOf` answers it, with its `crossing` where it has one
 * @returns {string[]}
 */
export function railPageIds(rail) {
  if (!rail.keyable) return ["thing"];
  return ["thing", ...(rail.lock ? ["lock"] : []), ...(rail.use ? ["use"] : []), "holds", "search", ...(rail.crossing ? ["crossing"] : [])];
}

/* -------------------------------------------- */
/*  The Things tab                          */
/* -------------------------------------------- */

/**
 * One layer's line in a row: how it is made and what it holds.
 * @param {SceneEntry} entry
 * @param {string} name
 * @param {Words} t
 * @param {((token: string) => string)|null} labelOf
 */
function summaryLine(entry, name, t, labelOf) {
  const layer = entry.layers[name];
  const label = layer.capability ? (labelOf?.(layer.capability) ?? "").trim() || layer.capability.replace(/^kw:/iu, "") : "";
  const how = layer.check === CHECK.SKILL ? t(`${ROOT}summary.skill`, { name: label || t(`${ROOT}summary.unnamed`) }) : t(`${ROOT}summary.${layer.check}`);
  const parts = [how];
  if (layer.yields.clue) parts.push(t(`${ROOT}summary.clue`));
  if (layer.yields.reveal.length) parts.push(t(`${ROOT}summary.reveal`, { n: layer.yields.reveal.length }));
  if (layer.tools.length) parts.push(t(countKey(`${ROOT}summary.tools`, layer.tools.length), { n: layer.tools.length }));
  return t(`${ROOT}summary.layer`, { how: howOf(name, t), parts: parts.join(", ") });
}

/** @type {(entry: SceneEntry, t: Words) => string} The words that flag a row, joined. */
function flagOf(entry, t) {
  if (entry.source === "door") return t(`${ROOT}flag.${entry.hidden ? "secretDoor" : "door"}`);
  if (entry.source === "oldTrap") return t(`${ROOT}flag.${entry.hidden ? "oldTrapHidden" : "oldTrap"}`);
  const flags = [];
  if (entry.hidden) flags.push(t(`${ROOT}flag.hidden`));
  if (LAYER_NAMES.some((name) => entry.layers[name].yields.reveal.length)) flags.push(t(`${ROOT}flag.front`));
  if (lockedShut(entry)) flags.push(t(`${ROOT}flag.locked`));
  if (useOf(entry)?.on) flags.push(t(`${ROOT}flag.use`));
  if (entry.kind === "lot") flags.push(t(`${ROOT}flag.lot`));
  return flags.join(" · ");
}

/**
 * The Things tab as two lists: the place's own things, each a row that
 * opens its rail, and what the map says (doors and old-style trap zones, read
 * and never keyed).
 *
 * @param {SceneEntry[]} entries every entry of the place
 * @param {Map<string, string>} names the plate name of each entry, by key
 * @param {Words} t the words
 * @param {(token: string) => string} [labelOf] a capability token's label, for a
 *   proficiency check's summary; without one, or where it answers nothing, the
 *   token's own word stands
 * @returns {{things: object[], derived: object[]}}
 */
export function tabOf(entries, names, t, labelOf = null) {
  const row = (entry) => ({
    key: entry.key,
    kindWord: t(`${KIND}${entry.kind}`),
    name: names.get(entry.key) ?? "",
    flag: flagOf(entry, t),
    hidden: entry.hidden,
  });
  return {
    things: entries.filter((e) => e.source === "thing").map((e) => ({ ...row(e), summary: LAYER_NAMES.map((name) => summaryLine(e, name, t, labelOf)).join(" · ") })),
    derived: entries.filter((e) => e.source === "door" || e.source === "oldTrap").map(row),
  };
}
