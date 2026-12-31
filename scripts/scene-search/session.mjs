/* global game, foundry, CONST */
/**
 * The scene session on the table, the Foundry side of `session-logic.mjs`: read
 * the session off the party actor, find the place and its entries, write one
 * entry's state to wherever that state lives, and measure what a check's reach
 * needs from the party's token.
 *
 * The session is `flags["acks-extras"].sceneSearch` on the party actor, written
 * whole by a GM client as a `ForcedReplacement`; any seat that may update the
 * party actor unsets it to end it. A place's
 * thing keeps its own `state` on the place's list; a body has no thing, so its
 * state rides in the session's `bodies`, and a map door's in its `states`. Doors are derived from the map, not
 * stored: `derivedInputs` reads them off the scene's walls. Old-style traps are
 * not read yet.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { tokenCentre } from "../lib/token-centre.mjs";
import { sceneFeetPerPixel } from "../lib/distance-units.mjs";
import { thingsOf, updateThingOn } from "../lib/place-things.mjs";
import { onLevels, regionDistance } from "../lib/regions.mjs";
import { docOf, unset } from "../lib/util.mjs";
import { regionOnScene } from "../lib/scene-place.mjs";
import { isDoor } from "../formation/doors.mjs";
import { getFormation, getPartyActor, getPartyToken } from "../formation/formation-model.mjs";
import { ROLES } from "../formation/constants.mjs";
import { trapFigures } from "../formation/trap-rules.mjs";
import { isPot, viewOf } from "../treasure/pot.mjs";
import { isFound } from "../treasure/pot-logic.mjs";
import { LAYER, REVEAL_PREFIXES, SESSION_FLAG } from "./constants.mjs";
import { plateNames } from "./plate-logic.mjs";
import { beyondReach } from "./scene-logic.mjs";
import { appendLog, normalizeSession, sessionEntries } from "./session-logic.mjs";

/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {import("./constants.mjs").SceneSession} SceneSession */
/** @typedef {import("./constants.mjs").SceneParty} SceneParty */

const path = `flags.${MODULE_ID}.${SESSION_FLAG}`;

/** @type {(formation: SceneParty) => SceneParty} The formation as the current record, falling back to the one handed in. */
const freshOf = (formation) => (formation.id ? (getFormation(formation.id) ?? formation) : formation);

/**
 * The party's session in its signed shape, or null when the party has none open.
 * @param {SceneParty} formation
 * @returns {SceneSession|null}
 */
export function readSession(formation) {
  return normalizeSession(getPartyActor(formation)?.getFlag(MODULE_ID, SESSION_FLAG));
}

/**
 * Write the session whole, or unset it with null. A whole write is a GM
 * client's alone, since that client runs the live session; the unset is open to
 * any seat that may update the party actor. Any other call writes nothing.
 * @param {SceneParty} formation
 * @param {SceneSession|null} session
 * @returns {Promise<boolean>} whether a write was made
 */
export async function writeSession(formation, session) {
  const actor = getPartyActor(formation);
  if (!actor) return false;
  if (session ? !game.user?.isGM : !actor.canUserModify(game.user, "update")) return false;
  await actor.update({ [path]: session ? foundry.data.operators.ForcedReplacement.create(session) : unset() });
  return true;
}

/**
 * The place actor a session names, or null.
 * @param {SceneSession|null} session
 * @returns {Actor|null}
 */
export function placeOfSession(session) {
  const place = docOf(session?.placeUuid);
  return place?.documentName === "Actor" ? /** @type {Actor} */ (place) : null;
}

/** How far outside its area a door may lie and still be the area's, as a fraction of a grid square: a Region is drawn by hand and its edge lands near the wall, not on it. */
const AREA_MARGIN = 0.25;

/**
 * The scene's walls that are doors, as the rows `sceneEntries` reads: `{id,
 * hidden, point, layers?}` per wall, `id` the wall's own id and `point` the
 * middle of its segment. A secret door is hidden, which keeps it among what only
 * the Judge sees, and its methodical search names its own wall in a `wall:`
 * reveal, so finding it shows the wall as an ordinary door. Where the place is a
 * Region of this scene, only the doors within its area are read; with no such
 * Region (a pin, or the whole map) only the secret ones are, since every
 * ordinary door of a map is not what a search is about, and a search lists of
 * them those `near` answers for.
 * @param {Actor} place
 * @param {Scene.Stored|null|undefined} scene
 * @param {((door: {id: string, point: {x: number, y: number}}) => boolean)|null} [near]
 */
function doorRows(place, scene, near = null) {
  if (!scene) return [];
  const secret = CONST.WALL_DOOR_TYPES?.SECRET ?? 2;
  const area = regionOnScene(place, scene);
  const margin = scene.grid.size * AREA_MARGIN;
  const rows = [];
  for (const wall of scene.walls) {
    if (!isDoor(wall) || !Array.isArray(wall.c) || wall.c.length !== 4) continue;
    const hidden = Number(wall.door) === secret;
    if (area ? regionDistance(area, wall.c) > margin || !onLevels(wall, area.levels) : !hidden) continue;
    const row = { id: wall.id, hidden, point: { x: (wall.c[0] + wall.c[2]) / 2, y: (wall.c[1] + wall.c[3]) / 2 } };
    if (!area && near && !near(row)) continue;
    if (hidden) row.layers = { [LAYER.METHODICAL]: { yields: { reveal: [`${REVEAL_PREFIXES[1]}${wall.id}`] } } };
    rows.push(row);
  }
  return rows;
}

/**
 * The entries read from the map rather than from the place's list: its doors
 * (`doorRows`) and its old-style traps (`{id, known, point, …}`), which nothing
 * derives yet, so that list is empty: a trap read off the map has nowhere to
 * keep that it was found, and a zone has no point to measure a reach to.
 * @param {Actor} place
 * @param {Scene.Stored|null|undefined} scene
 * @param {Parameters<typeof doorRows>[2]} [near] which secret doors a place with no area lists; all of them where none is given
 * @returns {{doors: object[], oldTraps: object[]}}
 */
export function derivedInputs(place, scene, near = null) {
  return { doors: doorRows(place, scene, near), oldTraps: [] };
}

/**
 * Whether a search of a place with no area lists a secret door: one in the party's reach, by its pole where somebody
 * carries one, or one this search already looked at.
 * @param {SceneParty} formation
 * @param {SceneSession} session
 * @returns {NonNullable<Parameters<typeof doorRows>[2]>}
 */
function nearParty(formation, session) {
  const pole = freshOf(formation).members?.find((m) => m.roles?.includes(ROLES.POLE))?.actorId ?? null;
  const reach = reachContext(formation, session, pole);
  return ({ id, point }) => `${REVEAL_PREFIXES[1]}${id}` in session.states || !beyondReach({ point }, reach);
}

/**
 * The keys of the lots a session's pot still holds unfound, or null where it has no pot to read.
 * @param {SceneSession} session
 * @returns {Set<string>|null}
 */
function waitingLots(session) {
  const pile = docOf(session.potUuid);
  if (!isPot(pile)) return null;
  return new Set(viewOf(pile).cards.filter((card) => card.truth.lot && !isFound(card)).map((card) => card.truth.lot));
}

/**
 * The session's world as one read: the session, its place and every entry, the
 * Judge's view with the dealt lots laid over. Null when the party has no
 * session open or its place is gone.
 * @param {SceneParty} formation
 * @returns {import("./constants.mjs").SceneWorld|null}
 */
export function readWorld(formation) {
  const session = readSession(formation);
  const place = placeOfSession(session);
  if (!session || !place) return null;
  const scene = session.sceneId ? game.scenes?.get(session.sceneId) : null;
  return { session, place, entries: sessionEntries({ things: thingsOf(place), session, waiting: waitingLots(session), ...derivedInputs(place, scene, nearParty(formation, session)) }) };
}

/**
 * A read of the open search for one listing of the turn plan: made once where the context carries a memo (`planView`'s), afresh where it carries none.
 * @template T
 * @param {{sceneMemo?: Map<string, unknown>} | null | undefined} ctx
 * @param {string} key
 * @param {() => T} read
 * @returns {T}
 */
export function readOnce(ctx, key, read) {
  const memo = ctx?.sceneMemo;
  if (!memo) return read();
  if (!memo.has(key)) memo.set(key, read());
  return /** @type {T} */ (memo.get(key));
}

/**
 * The open search a turn plan's context stands in (`readWorld`), read once a listing.
 * @param {{formation?: SceneParty, sceneMemo?: Map<string, unknown>} | null | undefined} ctx
 * @returns {import("./constants.mjs").SceneWorld|null}
 */
export function worldOfPlan(ctx) {
  const formation = ctx?.formation;
  return formation ? readOnce(ctx, "world", () => readWorld(formation)) : null;
}

/**
 * Write a patch to one entry's `state`, to wherever that entry keeps it: a
 * place's thing on the place's list (`updateThingOn`, re-read at the write), a
 * body in the session's `bodies` (re-read at the write). Only the keys the patch
 * names change. A door's state is the session's; an old-style trap's has nowhere
 * to live and writes nothing.
 * @param {SceneParty} formation
 * @param {SceneEntry} entry one of `readWorld`'s entries
 * @param {import("./constants.mjs").EntryState} patch the state keys to set
 * @returns {Promise<boolean>} whether a write was made
 */
export async function writeEntryState(formation, entry, patch) {
  if (!game.user?.isGM) return false;
  if (entry.source === "thing") {
    const world = readWorld(formation);
    return Boolean(world) && Boolean(await updateThingOn(world.place, entry.id, { state: patch }));
  }
  if (entry.source === "body") {
    const session = readSession(formation);
    if (!session?.bodies.some((b) => b.id === entry.id)) return false;
    const bodies = session.bodies.map((b) => (b.id === entry.id ? { ...b, state: { ...b.state, ...structuredClone(patch) } } : b));
    return writeSession(formation, { ...session, bodies });
  }
  if (entry.source === "door") {
    const session = readSession(formation);
    if (!session) return false;
    const states = { ...session.states, [entry.key]: { ...session.states[entry.key], ...structuredClone(patch) } };
    return writeSession(formation, { ...session, states });
  }
  return false;
}

/**
 * Add one row to the session's log, re-reading the session at the write.
 * @param {SceneParty} formation
 * @param {import("./constants.mjs").LogRow} row
 * @returns {Promise<boolean>}
 */
export async function logCheck(formation, row) {
  const session = readSession(formation);
  if (!session) return false;
  return writeSession(formation, { ...session, log: appendLog(session.log, row) });
}

/**
 * What a check's reach needs from the table: the imported search reach (the
 * longer one for a member who walks with the pole, where it is imported), the
 * scene's feet per pixel and the party token's centre, each null where it is
 * not known (an unimported reach, a scene with no scale, a party token off the
 * session's scene), and a check whose reach cannot be measured is the Judge's
 * call.
 * @param {SceneParty} formation
 * @param {SceneSession|null} session
 * @param {string|null} [actorId]
 * @returns {{searchReachFeet: number|null, feetPerPixel: number|null, partyPoint: {x: number, y: number}|null}}
 */
export function reachContext(formation, session, actorId = null) {
  const party = freshOf(formation);
  const token = getPartyToken(party);
  const { searchFeet, poleSearchFeet } = trapFigures();
  const pole = party.members?.some((m) => m.actorId === actorId && m.roles?.includes(ROLES.POLE));
  const scene = token?.parent ?? null;
  const onScene = Boolean(scene) && (!session?.sceneId || scene.id === session.sceneId);
  return {
    searchReachFeet: pole ? (poleSearchFeet ?? searchFeet) : searchFeet,
    feetPerPixel: sceneFeetPerPixel(scene) || null,
    partyPoint: onScene ? tokenCentre(token, scene, token._source ?? token) : null,
  };
}

/**
 * The document an entry points at, or null where it points at none, the document is gone or the reference is no uuid.
 * @param {SceneEntry} entry
 */
function refDocOf(entry) {
  return docOf(entry.ref);
}

/**
 * The name an entry carries: the Judge's own, else that of the document it points at, else empty.
 * @param {SceneEntry} entry
 * @returns {string}
 */
const refName = (entry) => (typeof entry.params.name === "string" && entry.params.name.trim()) || (refDocOf(entry)?.name ?? "");

/**
 * The picture the document an entry points at carries (an item's or an actor's image), or null; never a made-up one.
 * @param {SceneEntry} entry
 * @returns {string|null}
 */
export function refImageOf(entry) {
  const img = refDocOf(entry)?.img;
  return typeof img === "string" && img ? img : null;
}

/**
 * The plate name of each of these entries, by key: the document an entry points
 * at, else the word for its kind, told apart by order (`plateNames`). The names
 * are those of the entries handed in, so a seat is named only what it sees.
 * @param {SceneEntry[]} entries
 * @returns {Map<string, string>}
 */
export function plateNamesOf(entries) {
  return plateNames(entries, { nameOf: refName, kindWord: (kind) => game.i18n.localize(`ACKS-LOCATION.sceneSearch.kind.${kind}`) });
}

/**
 * The uuids a member's items answer to as a tool: the item's own and the one it was made from.
 * @param {Actor.Stored} actor
 * @returns {string[]}
 */
export function toolsOf(actor) {
  /** @type {Set<string>} */
  const tools = new Set();
  for (const item of actor.items.contents) {
    for (const uuid of [item.uuid, item._stats.compendiumSource]) if (typeof uuid === "string" && uuid) tools.add(uuid);
  }
  return [...tools];
}
