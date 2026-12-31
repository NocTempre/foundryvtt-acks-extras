/**
 * The scene's SESSION on plain data, Foundry-free: the record a party carries
 * while it searches a place, the entries read through it, and what one check
 * does to them. `session.mjs` is the Foundry side.
 *
 * A session is `{sceneId, placeUuid, recordMessageId, potUuid, shown, bodies,
 * states, lots, log}`. The place's authored list is never written with runtime facts, so
 * everything a session adds to it lives here:
 *
 * - `shown` is whether the Judge has shown the scene to the table: a player's
 *   screen has nothing to read until it is true;
 * - `bodies` are the fight's fallen as entry rows (`id`, `ref`, `hidden`,
 *   `hint`, `point`, `state`, `layers`), each carrying its own `state`, since a
 *   body has no thing to hold one, and `states` holds a map door's, by its key;
 * - `lots` map every dealt lot to the entry that hides it, `{key, thing, layer,
 *   cardId}`, where `thing` is the entry's KEY (`thing:<id>`, `body:<id>`).
 *   `overlayLots` adds the keys to each entry's layer when the entries are
 *   read, so the place's authored `yields.lots` stays what the Judge wrote;
 * - `log` is what the table may read of each check: who, which entry, which
 *   layer, the answer's code and the kinds still unfound. Never a die, a target
 *   or a total; those are the Judges' card.
 *
 * A check changes one entry's `state` and nothing else; `applyCheck` is that
 * change, and the writer decides where each entry's state lives.
 */
import { CAPABILITY, CHECK, CODE, LAYER, LOG_LIMIT, REVEAL_PREFIXES, SESSION_REFUSAL } from "./constants.mjs";
import { foundKeys, normalizeSources } from "./haul-logic.mjs";
import { LAYER_NAMES, THING_KINDS } from "../lib/place-things-logic.mjs";
import { outcomeOf, recordOutcome, remainingKinds, revealedKeys, sceneEntries } from "./scene-logic.mjs";

/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {import("./constants.mjs").SceneSession} SceneSession */
/** @typedef {import("./constants.mjs").EntryState} EntryState */

/** @type {(value: unknown) => value is Record<string, unknown>} */
const isPlain = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
/** @type {(value: unknown) => string} */
const text = (value) => (typeof value === "string" ? value.trim() : "");

/**
 * A stored session in its signed shape, or null when there is none (not an
 * object, or no place). Every key is present; a row that is not an object, or
 * a body or lot with no id or key, is dropped.
 * @param {object|null} raw
 * @returns {SceneSession|null}
 */
export function normalizeSession(raw) {
  if (!isPlain(raw) || !text(raw.placeUuid)) return null;
  const bodies = [];
  for (const row of Array.isArray(raw.bodies) ? raw.bodies : []) {
    if (!isPlain(row) || !text(row.id) || bodies.some((b) => b.id === text(row.id))) continue;
    bodies.push({ ...structuredClone(row), id: text(row.id) });
  }
  const lots = (Array.isArray(raw.lots) ? raw.lots : [])
    .filter((lot) => isPlain(lot) && text(lot.key) && text(lot.thing))
    .map((lot) => ({ key: text(lot.key), thing: text(lot.thing), layer: LAYER_NAMES.includes(lot.layer) ? lot.layer : "hasty", cardId: text(lot.cardId) || null }));
  return {
    sceneId: text(raw.sceneId) || null,
    placeUuid: text(raw.placeUuid),
    recordMessageId: text(raw.recordMessageId) || null,
    potUuid: text(raw.potUuid) || null,
    shown: raw.shown === true,
    bodies,
    states: isPlain(raw.states) ? structuredClone(raw.states) : {},
    lots,
    log: (Array.isArray(raw.log) ? raw.log : []).filter(isPlain).slice(-LOG_LIMIT),
  };
}

/** What kind of creature a fallen is: the actor its token was made from, else its name. */
const kindOfFallen = (fallen) => {
  const uuid = text(fallen.actorUuid);
  return uuid ? uuid.slice(uuid.lastIndexOf(".") + 1) : text(fallen.name);
};

/** The treasure types a fallen's own sheet asks for, one per hoard; a record made before hoards were counted has its one letter. */
function hoardsOfFallen(fallen) {
  if (Array.isArray(fallen.hoards) && fallen.hoards.length) return fallen.hoards;
  return text(fallen.letter) ? [fallen.letter] : [];
}

/**
 * A fight's record read as the session's bodies and the sources of its haul:
 * one body per fallen creature that has an id, and for each body that carries
 * something one source, keyed to the body's entry (`body:<id>`) and holding its
 * carried goods as the truths already made. The hoards belong to the lair and
 * not to its dead (JJ 124): each kind's are listed once, under the entry `lair`
 * names, however many of the kind fell. A
 * body whose goods the creature carries is turned out by the hasty check, as a
 * pocket is. Each carried truth names the item it was made from, so the take-off
 * can remove it from the body once its lot is found. A linked table is drawn by the caller, since drawing is
 * a roll: what it drew, as truths by the fallen's combatant id, joins that
 * body's source after the goods it carries.
 * @param {{fallen?: object[]}} record `treasure/search-logic.mjs` `normalizeRecord`'s answer
 * @param {{drawn?: Record<string, object[]>, lair?: string|null}} [opts] `drawn`: the truths each body's linked table drew; `lair`: the key of the entry that holds the hoards, the first body of each kind where none is given
 * @returns {{bodies: object[], sources: object[]}}
 */
export function bodiesFromRecord(record, { drawn = {}, lair = null } = {}) {
  const bodies = [];
  const sources = [];
  const kinds = new Set();
  for (const fallen of Array.isArray(record.fallen) ? record.fallen : []) {
    const id = text(fallen.combatantId);
    if (!id || bodies.some((b) => b.id === id)) continue;
    bodies.push({ id, ref: text(fallen.actorUuid) || null, name: text(fallen.name), hidden: false, hint: null, point: null, state: {}, layers: {} });
    const carried = (Array.isArray(fallen.goods) ? fallen.goods : []).flatMap((good) =>
      (Array.isArray(good?.truths) ? good.truths : []).map((truth) => ({ truth, owner: { actorUuid: fallen.actorUuid, itemId: good.itemId } })),
    );
    const made = (Array.isArray(drawn[id]) ? drawn[id] : []).map((truth) => ({ truth, owner: null }));
    const truths = [...carried, ...made];
    const kind = kindOfFallen(fallen);
    const letters = kinds.has(kind) ? [] : hoardsOfFallen(fallen);
    kinds.add(kind);
    sources.push(
      ...normalizeSources([
        { thing: `body:${id}`, letters: lair ? [] : letters, truths: truths.map((t) => t.truth), owners: truths.map((t) => t.owner) },
        ...(lair ? [{ thing: lair, layer: LAYER.METHODICAL, letters }] : []),
      ]),
    );
  }
  return { bodies, sources };
}

/**
 * The entries with each dealt lot's key added to the `yields.lots` of the layer
 * of the entry that hides it: new entries, the inputs untouched. A lot naming
 * an entry that is not in the scene is skipped. With `waiting` (the keys of the
 * lots the pot still holds unfound) only those are laid over, and a check that
 * was found is open again where one waits under it: a lot dealt or moved there since.
 * @param {SceneEntry[]} entries `sceneEntries`' answer
 * @param {Array<{key: string, thing: string, layer: string}>} lots the session's lots
 * @param {Set<string>|null} [waiting]
 * @returns {SceneEntry[]}
 */
export function overlayLots(entries, lots, waiting = null) {
  const held = new Map();
  for (const lot of Array.isArray(lots) ? lots : []) {
    if (waiting && !waiting.has(lot.key)) continue;
    const layers = held.get(lot.thing) ?? {};
    layers[lot.layer] = [...(layers[lot.layer] ?? []), lot.key];
    held.set(lot.thing, layers);
  }
  return (Array.isArray(entries) ? entries : []).map((entry) => {
    const layers = held.get(entry.key);
    if (!layers) return entry;
    const next = { ...entry.layers };
    const reopened = {};
    for (const [name, keys] of Object.entries(layers)) {
      if (waiting && entry.state.layers?.[name]?.found === true) reopened[name] = { ...entry.state.layers[name], found: false };
      const yields = entry.layers[name].yields;
      next[name] = { ...entry.layers[name], yields: { ...yields, lots: [...new Set([...yields.lots, ...keys])] } };
    }
    const state = Object.keys(reopened).length ? { ...entry.state, layers: { ...entry.state.layers, ...reopened } } : entry.state;
    return { ...entry, layers: next, state };
  });
}

/**
 * Every entry of a session, the Judge's view: the place's things, the session's
 * bodies and the derived doors and old-style traps, with the dealt lots laid
 * over.
 * @param {object} inputs
 * @param {object[]} [inputs.things] the place's stored list
 * @param {object[]} [inputs.doors]
 * @param {object[]} [inputs.oldTraps]
 * @param {SceneSession|null} inputs.session a normalized session
 * @param {Set<string>|null} [inputs.waiting] as `overlayLots`
 * @returns {SceneEntry[]}
 */
export function sessionEntries({ things = [], doors = [], oldTraps = [], session = null, waiting = null } = {}) {
  const kept = session?.states ?? {};
  const stated = doors.map((door) => ({ ...door, state: kept[`${REVEAL_PREFIXES[1]}${door.id}`] ?? door.state }));
  return overlayLots(sceneEntries({ things, doors: stated, oldTraps, bodies: session?.bodies ?? [] }), session?.lots ?? [], waiting);
}

/**
 * The key of the room a place's list names (its first floor), or null where it names none.
 * @param {Array<{id: string, kind: string}>} things
 * @returns {string|null}
 */
export const roomKeyOf = (things) => {
  const room = (Array.isArray(things) ? things : []).find((thing) => thing.kind === THING_KINDS.FLOOR);
  return room ? `${REVEAL_PREFIXES[0]}${room.id}` : null;
};

/**
 * The capability tokens a member's checks across these entries can ask for, so a reader looks up only those.
 * @param {SceneEntry[]} entries
 * @returns {string[]}
 */
export function capabilitiesWanted(entries) {
  const wanted = new Set([CAPABILITY.SEARCHING]);
  for (const entry of Array.isArray(entries) ? entries : []) {
    for (const name of LAYER_NAMES) if (entry.layers[name]?.capability) wanted.add(entry.layers[name].capability);
  }
  return [...wanted];
}

/**
 * One member's check at one layer of one entry, applied: the answer
 * (`outcomeOf`), the entry's next `state` (`recordOutcome`), and what the answer
 * touches beyond its own entry.
 *
 * - `patch` is the keys of the entry's state this check changed (`layers`, and
 *   `revealed` where a reveal was named), to be written to wherever that entry's
 *   state lives;
 * - `shown` is the keys of the other entries the answer shows;
 * - `lots` is the lot keys it finds;
 * - `walls` is the wall ids a `wall:` reveal names, for the hidden exit's seam.
 *
 * A refused check answers `{outcome}` with the refusal and changes nothing, so
 * a second searcher at an entry already found records no failure and no lock.
 *
 * @param {object} args
 * @param {SceneEntry[]} args.entries the scene's entries, lots laid over
 * @param {string} args.key the entry's key
 * @param {string} args.layer `hasty` or `methodical`
 * @param {import("./scene-logic.mjs").Member} args.member
 * @param {import("./scene-logic.mjs").CheckCtx} [args.ctx] `layerOptions`' context, without `entries`
 * @param {{passed: boolean}|null} [args.roll]
 * @returns {Applied}
 */
export function applyCheck({ entries, key, layer, member, ctx = {}, roll = null }) {
  const entry = entries.find((e) => e.key === key);
  if (!entry) return { outcome: { refusal: SESSION_REFUSAL.UNKNOWN_ENTRY, layer }, patch: null, shown: [], lots: [], walls: [] };
  const outcome = outcomeOf(entry, layer, member, { ...ctx, entries }, roll);
  if (outcome.refusal || outcome.code === CODE.NEEDS_ROLL) return { outcome, patch: null, shown: [], lots: [], walls: [] };
  const state = recordOutcome(entry.state, layer, member, outcome);
  const patch = { layers: state.layers };
  const named = outcome.code === CODE.FOUND ? (outcome.reveal ?? []) : [];
  if (named.length) patch.revealed = [...new Set([...(Array.isArray(entry.state.revealed) ? entry.state.revealed : []), ...named])];
  const wall = /** @type {string} */ (REVEAL_PREFIXES[1]);
  return {
    outcome,
    patch,
    shown: revealedKeys(outcome, entries),
    lots: foundKeys(outcome),
    walls: named.filter((k) => k.startsWith(wall)).map((k) => k.slice(wall.length)),
  };
}

/** @typedef {{outcome: import("./scene-logic.mjs").Outcome, patch: EntryState|null, shown: string[], lots: string[], walls: string[]}} Applied  What a check answered and what it changes. */

/** The states a Judge sets on a check by hand. */
export const HAND_STATE = Object.freeze({ UNCHECKED: "unchecked", NOTHING: "nothing", FOUND: "found" });

/**
 * A check set by the Judge's hand, in `applyCheck`'s shape: no throw is made and
 * no refusal stands. "Found" answers what a passed check would, so that the room
 * shows only what lies in the searcher's reach, "nothing" marks
 * it looked at, and "unchecked" clears it, its locks included.
 * @param {object} args
 * @param {SceneEntry[]} args.entries
 * @param {string} args.key
 * @param {string} args.layer
 * @param {string} args.to a `HAND_STATE`
 * @param {string|null} [args.actorId] who is credited
 * @param {import("./scene-logic.mjs").ReachCtx} [args.reach] what the reach is measured by
 * @returns {Applied}
 */
export function applyHand({ entries, key, layer, to, actorId = null, reach = {} }) {
  const none = { outcome: { refusal: SESSION_REFUSAL.UNKNOWN_ENTRY, layer }, patch: null, shown: [], lots: [], walls: [] };
  const entry = entries.find((e) => e.key === key);
  if (!entry || !LAYER_NAMES.includes(layer) || !Object.values(HAND_STATE).includes(to)) return none;
  const kept = isPlain(entry.state.layers) ? entry.state.layers : {};
  const set = (state) => ({ layers: { ...kept, [layer]: state } });
  if (to === HAND_STATE.UNCHECKED) return { ...none, outcome: { code: null, layer }, patch: set({}) };
  const made = { done: true, by: actorId ? [actorId] : [], failed: kept[layer]?.failed ?? {}, progress: 0 };
  if (to === HAND_STATE.NOTHING) return { ...none, outcome: { code: CODE.FOUND_NOTHING, layer, more: remainingKinds(entry, entries) }, patch: set({ ...made, found: false }) };
  // The entry as nobody has searched it, with its throw, its lock and its place taken away: the answer is the one a pass gives.
  const open = { ...entry, state: {}, point: null, params: { ...entry.params, lock: null }, layers: { ...entry.layers, [layer]: { ...entry.layers[layer], check: CHECK.INSPECT, tools: [] } } };
  const applied = applyCheck({ entries: entries.map((e) => (e.key === key ? open : e)), key, layer, member: { id: actorId, level: 0, capabilities: [], tools: [] }, ctx: reach });
  return { ...applied, patch: { ...applied.patch, ...set({ ...made, found: true }) } };
}

/**
 * The row of a session's log for one answered check: who, which entry and layer,
 * the answer's code, any clue it found, and the kinds still unfound. Nothing a
 * die, a target or a total could be read from. `card` is the id of the Judges'
 * whispered card the throw was posted on, kept only where one was, so the
 * Judge's screen can read the throw from it and no seat can from here.
 * @param {{member: {id: string|null}, key: string, layer: string, outcome: Applied["outcome"], card?: string|null}} answered
 * @returns {import("./constants.mjs").LogRow}
 */
export function logRowOf({ member, key, layer, outcome, card = null }) {
  return {
    actorId: member.id,
    key,
    layer,
    code: outcome.code ?? null,
    clue: outcome.code === CODE.FOUND ? (outcome.clue ?? null) : null,
    more: Array.isArray(outcome.more) ? [...outcome.more] : [],
    ...(card ? { card } : {}),
  };
}

/**
 * The log a player may read: only the rows at entries the seat can see
 * (`visibleKeys`), each with nothing the table must not learn. A found row
 * keeps its clue and the kinds still unfound; a vague row keeps its code; every
 * other answer (found nothing, whether it was a miss or an empty place) is
 * blanked to a row that says who checked what and nothing of the result.
 * @param {object[]} log the session's rows
 * @param {Iterable<string>} visibleKeys the keys of the entries the seat sees
 */
export function playerLog(log, visibleKeys) {
  const keys = new Set(visibleKeys);
  return (Array.isArray(log) ? log : [])
    .filter((row) => isPlain(row) && keys.has(row.key))
    .map((row) => {
      const kept = row.code === CODE.FOUND || row.code === CODE.VAGUE;
      return { actorId: row.actorId ?? null, key: row.key, layer: row.layer, code: kept ? row.code : null, clue: row.code === CODE.FOUND ? (row.clue ?? null) : null, more: kept && Array.isArray(row.more) ? [...row.more] : [] };
    });
}

/** The log with one row added, held to `LOG_LIMIT` (the oldest go): a new list. */
export function appendLog(log, row) {
  return [...(Array.isArray(log) ? log : []), row].slice(-LOG_LIMIT);
}
