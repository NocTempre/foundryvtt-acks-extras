// @ts-check
/* global game, fromUuid, CONST */
/**
 * Chests with locks and fixtures that act, on the table. A chest's lock is
 * worked by the turn plan's own door choices: `chestsNear` lists each chest
 * where the party stands with its lock in the shape a door's wall is read and
 * written in (`chestWall`). A fixture is used by the turn plan's `useThing`
 * choice, a round, or by the Judge's button on the keying rail; both run
 * `useThing`, whose traps fire through the trap's own firing and whose tables
 * are drawn for the Judges alone. Every visible fixture is offered, so the list
 * never tells which of them does something.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { docOf } from "../lib/util.mjs";
import { thingsOf, updateThingOn } from "../lib/place-things.mjs";
import { THING_KINDS } from "../lib/place-things-logic.mjs";
import { registerTurnActivity } from "../lib/turn-activities.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { drawQuietly, postInChatMode, postToJudges, showDrawnToJudges } from "../lib/roll-audience.mjs";
import { seatOf } from "../formation/door-reach.mjs";
import { revealSecretDoor } from "../formation/doors.mjs";
import { getPartyToken, memberActorById } from "../formation/formation-model.mjs";
import { springTrapItem } from "../formation/trap-zone.mjs";
import { placesAround } from "../location/places-around.mjs";
import { regionOfLocation, sceneOfLocation } from "../lib/scene-place.mjs";
import { USE_SET, lockOf, lockedShut, timesUsed, useOf, useSpent } from "./handling-logic.mjs";
import { plateNames } from "./plate-logic.mjs";
import { beyondReach, isVisible, sceneEntries, seatView } from "./scene-logic.mjs";
import { plateNamesOf, reachContext } from "./session.mjs";

/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {import("./constants.mjs").SceneParty} SceneParty */
/** @typedef {import("./handling-logic.mjs").Use} Use */
/** @typedef {{isGM: boolean}} Seat */
/** @typedef {{id: string, place: Actor.Implementation, entry: SceneEntry, label: string}} Near  A thing where the party stands: `id` is its place's uuid and its own id. */

const ROOT = "ACKS-LOCATION.sceneSearch.use.";

/** The turn plan's choice to use a fixture. */
export const USE_KEY = "useThing";

/** @type {(key: string, data?: Record<string, string>) => string} */
const say = (key, data = {}) => game.i18n.format(`${ROOT}${key}`, data);

/** Core's door states. */
const doorStates = () => ({ open: CONST.WALL_DOOR_STATES.OPEN, locked: CONST.WALL_DOOR_STATES.LOCKED });

/**
 * The scene a place's map is: its linked map, else the scene its Region sits on.
 * @param {Actor.Implementation} place
 * @returns {Scene|null}
 */
export const sceneOfPlace = (place) => /** @type {Scene|null} */ (sceneOfLocation(place) ?? regionOfLocation(place)?.parent ?? null);

/**
 * The things of one kind where the party's token stands, as a seat sees them
 * and within the party's search reach. Where a room or a place's own token
 * holds the party, a place that is the whole map is left out.
 * @param {SceneParty} formation
 * @param {string} kind
 * @param {Seat} seat
 * @returns {Near[]}
 */
function thingsNear(formation, kind, seat) {
  const token = getPartyToken(formation);
  const around = token?.parent ? placesAround(token, token.parent) : [];
  const close = around.some(({ area }) => area !== "map") ? around.filter(({ area }) => area !== "map") : around;
  if (close.length === 0) return [];
  const reach = reachContext(formation, null);
  const near = close.flatMap(({ place }) => {
    const entries = seatView(sceneEntries({ things: thingsOf(place) }), seat);
    const names = plateNamesOf(entries);
    return entries
      .filter((entry) => entry.kind === kind && !beyondReach(entry, reach))
      .map((entry) => ({ id: `${place.uuid}::${entry.id}`, place, entry, label: names.get(entry.key) ?? "" }));
  });
  const names = plateNames(near.map(({ id, label }) => ({ key: id, label, kind })), { nameOf: (/** @type {{label?: string}} */ row) => row.label ?? "", kindWord: () => "" });
  return near.map((held) => ({ ...held, label: names.get(held.id) ?? held.label }));
}

/* -------------------------------------------- */
/*  A chest's lock                              */
/* -------------------------------------------- */

/**
 * Open or lock a chest's lock.
 * @param {Actor.Implementation} place
 * @param {string} id
 * @param {{open?: boolean, jammed?: boolean, pickLock?: Record<string, number>}} patch
 */
export function setChestLock(place, id, patch) {
  const lock = lockOf(thingsOf(place).find((thing) => thing.id === id));
  if (!lock) return Promise.resolve(null);
  const { open, jammed, pickLock } = { ...lock, ...patch };
  return updateThingOn(place, id, { state: { lock: { open, jammed, pickLock } } });
}

/**
 * A chest's lock as the door code reads and writes a wall: its state as `ds`,
 * its door flag as the lock's record. It holds no spikes and no seal.
 * @param {Actor.Implementation} place
 * @param {string} id
 */
export function chestWall(place, id) {
  const thing = () => thingsOf(place).find((held) => held.id === id);
  return {
    id,
    uuid: `${place.uuid}::${id}`,
    door: 1,
    flags: {},
    get ds() {
      return lockedShut(thing()) ? doorStates().locked : doorStates().open;
    },
    getFlag: () => lockOf(thing()) ?? {},
    /** @type {(scope: string, key: string, patch: {jammed?: boolean, pickLock?: Record<string, number>}) => Promise<unknown>} */
    setFlag: (_scope, _key, { jammed, pickLock }) => setChestLock(place, id, { ...(jammed === undefined ? {} : { jammed }), ...(pickLock ? { pickLock } : {}) }),
    /** @type {(change: {ds: number}) => Promise<unknown>} */
    update: ({ ds }) => setChestLock(place, id, { open: ds !== doorStates().locked }),
  };
}

/**
 * The chests with a lock where the party stands, as rows of `doorsNear`'s
 * shape marked `chest`; one the players do not see is for the Judges alone.
 * @type {import("../formation/door-reach.mjs").LockReader}
 */
export function chestsNear(formation, { user = game.user } = {}) {
  return thingsNear(/** @type {SceneParty} */ (formation), THING_KINDS.CONTAINER, user)
    .filter(({ entry }) => lockOf(entry)?.locked)
    .map(({ id, place, entry, label }) => ({ id, wall: /** @type {WallDocument} */ (/** @type {unknown} */ (chestWall(place, entry.id))), label, secret: !isVisible(entry), open: !lockedShut(entry), chest: true }));
}

/* -------------------------------------------- */
/*  Using a fixture                             */
/* -------------------------------------------- */

/**
 * Open the doors a fixture works, a secret one shown first.
 * @param {string[]} ids wall ids
 * @param {(Scene|null)[]} scenes where to look, the party's own first
 * @returns {Promise<number>} how many were found and opened
 */
async function openDoors(ids, scenes) {
  let opened = 0;
  for (const id of ids) {
    const wall = scenes.map((scene) => scene?.walls.get(id)).find(Boolean);
    if (!wall) continue;
    await revealSecretDoor(/** @type {Parameters<typeof revealSecretDoor>[0]} */ (/** @type {unknown} */ (wall)));
    await wall.update({ ds: /** @type {CONST.WALL_DOOR_STATES} */ (doorStates().open) });
    opened += 1;
  }
  return opened;
}

/**
 * Set off what a use names on whoever used it, and say what followed.
 * @param {{formation: SceneParty, actorId: string, sets: Use["sets"]}} use
 * @returns {Promise<string[]>} a line each, for the Judges
 */
async function setOff({ formation, actorId, sets }) {
  /** @type {string[]} */
  const lines = [];
  for (const { kind, uuid, name } of sets) {
    const doc = /** @type {unknown} */ (await fromUuid(/** @type {Parameters<typeof fromUuid>[0]} */ (uuid)));
    if (kind === USE_SET.TRAP) {
      const fired = doc ? await springTrapItem(formation, uuid, actorId) : null;
      lines.push(say(fired ? "did.trap" : "did.gone", { name }));
      continue;
    }
    const table = /** @type {RollTable.Implementation|null} */ (doc);
    const drawn = table ? await drawQuietly(table) : null;
    if (table && drawn?.results.length) await showDrawnToJudges(table, drawn);
    const outcome = drawn?.results.length ? "table" : "blank";
    lines.push(say(`did.${table ? outcome : "gone"}`, { name }));
  }
  return lines;
}

/**
 * Use a fixture: tell the table its line, set off its traps and tables on the
 * member who used it, show what it shows and open what it opens. The table reads
 * only who used it and its line; the Judges' card lists what followed, or says
 * that nothing is set or that it worked once already.
 * @param {{formation: SceneParty, place: Actor.Implementation, id: string, actorId: string, said?: Pick<Use, "text"|"sets"|"reveal"|"doors">|null}} request `said` is what the Judge changed for this use, which also works a fixture again
 * @returns {Promise<boolean>} false where there is no such fixture or member, or this seat is no Judge
 */
export async function useThing({ formation, place, id, actorId, said = null }) {
  const entries = sceneEntries({ things: thingsOf(place) });
  const entry = entries.find((held) => held.id === id);
  const use = useOf(entry);
  const actor = memberActorById(formation, actorId);
  if (!game.user.isGM || !entry || !use || !actor) return false;
  const works = said !== null || (use.on && !useSpent(entry));
  const { text, sets, reveal, doors } = works ? (said ?? use) : { text: "", sets: [], reveal: [], doors: [] };
  const names = plateNamesOf(entries);
  const name = names.get(entry.key) ?? "";
  if (works) await updateThingOn(place, id, { state: { used: { times: timesUsed(entry) + 1, by: actorId } } });

  const card = { title: say("title", { name }), subtitle: formation.name, bare: true };
  // Numbered among what the players see, so the table's card tells of no hidden thing.
  const seen = plateNamesOf(seatView(entries)).get(entry.key) ?? name;
  const told = { content: renderRollCard({ ...card, title: say("title", { name: seen }), flavor: say("by", { who: actor.name }), note: text }), speaker: { alias: formation.name } };
  await (isVisible(entry) ? postInChatMode(told) : postToJudges(told));

  const lines = works ? await setOff({ formation, actorId, sets }) : [say(use.on ? "did.spent" : "did.unset")];
  lines.push(...(await showAndOpen({ formation, place, entries: entries.filter(({ key }) => reveal.includes(key)), names, doors })));
  if (lines.length > 0) await postToJudges({ content: renderRollCard({ ...card, flavor: say("followed"), lines }), speaker: { alias: formation.name } });
  return true;
}

/**
 * Show the hidden things and open the doors a use names.
 * @param {{formation: SceneParty, place: Actor.Implementation, entries: SceneEntry[], names: Map<string, string>, doors: string[]}} use
 * @returns {Promise<string[]>} a line each, for the Judges
 */
async function showAndOpen({ formation, place, entries, names, doors }) {
  /** @type {string[]} */
  const lines = [];
  for (const other of entries) await updateThingOn(place, other.id, { state: { shown: true } });
  if (entries.length > 0) lines.push(say("did.shown", { names: entries.map((other) => names.get(other.key) ?? "").join(", ") }));
  const opened = await openDoors(doors, [getPartyToken(formation)?.parent ?? null, sceneOfPlace(place)]);
  if (doors.length > 0) lines.push(say("did.doors", { n: String(opened), of: String(doors.length) }));
  return lines;
}

/**
 * The document a drop on the Use fields names, as a row: a trap or a rollable table, else null.
 * @param {unknown} dropped
 * @returns {{kind: string, uuid: string, name: string}|null}
 */
export function useSetOf(dropped) {
  const doc = /** @type {{documentName?: string, type?: string, uuid: string, name: string}|null} */ (dropped);
  if (doc?.documentName === "RollTable") return { kind: USE_SET.TABLE, uuid: doc.uuid, name: doc.name };
  return doc?.documentName === "Item" && doc.type === `${MODULE_ID}.trap` ? { kind: USE_SET.TRAP, uuid: doc.uuid, name: doc.name } : null;
}

/** Register the turn plan's choice to use a fixture. Called once at init on every client. */
export function registerUseActivity() {
  /** @param {unknown} ctx */
  const contextOf = (ctx) => /** @type {{formation?: SceneParty, user?: Seat}} */ (ctx);
  registerTurnActivity({
    key: USE_KEY,
    pace: "hasty",
    ...{ length: "round", label: `${ROOT}activity` },
    options: (_actor, ctx) => {
      const { formation, user } = contextOf(ctx);
      return formation ? thingsNear(formation, THING_KINDS.FIXTURE, user ?? game.user).map(({ id, label }) => ({ id, group: label })) : [];
    },
    turns: () => 1,
    resolve: async (actor, option, ctx, entry) => {
      const { formation } = contextOf(ctx);
      const near = formation ? thingsNear(formation, THING_KINDS.FIXTURE, seatOf(entry.by ?? null)).find(({ id }) => id === option.id) : null;
      if (formation && near && actor.id) await useThing({ formation, place: near.place, id: near.entry.id, actorId: actor.id });
      return { name: actor.name };
    },
  });
}

/**
 * What using a fixture does, as the rail and the board name it.
 * @param {Use} use
 * @param {Map<string, string>} names the plate names of the place's entries, by key
 * @returns {Array<{id: string, what: "sets"|"reveal"|"doors", label: string}>}
 */
export function effectsOf(use, names) {
  return [
    ...use.sets.map(({ id, kind, uuid, name }) => ({ id, what: /** @type {const} */ ("sets"), label: say(`effect.${kind}`, { name: /** @type {{name?: string}|null} */ (docOf(uuid))?.name ?? name }) })),
    ...use.reveal.map((key) => ({ id: key, what: /** @type {const} */ ("reveal"), label: say("effect.shows", { name: names.get(key) ?? key }) })),
    ...use.doors.map((id, i) => ({ id, what: /** @type {const} */ ("doors"), label: say("effect.door", { n: String(i + 1) }) })),
  ];
}
