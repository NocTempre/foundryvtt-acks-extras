// @ts-check
/* global Actor, Roll, foundry, fromUuid, game */
/**
 * Draws without putting back. A place holds a pool (`pool-logic.mjs`) and the
 * places inside it draw from it, each its own number the first time the party
 * enters. What a room draws goes on its roster, hidden, and off the pool in one
 * write. The active Judge's window makes every draw, one at a time for a pool,
 * so two seats never take the same body. A draw that cannot be made whole is
 * told to the Judges and changes nothing.
 */
import { creaturesIn, actorOf } from "../formation/encounter-lines.mjs";
import { isRollTable } from "../lib/document-socket.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { allPlaces, occupantRow, parentUuidOf } from "../lib/place.mjs";
import { isLocation } from "../lib/place-kind.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { judgeDeclares, registerHandler, relayToGM } from "../lib/sockets.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { leftIn, less, poolRows, rowAt, standing, takeByHand, withBody, withoutBody } from "./pool-logic.mjs";

/** @typedef {import("./pool-logic.mjs").Pool} Pool */
/** @typedef {import("./pool-logic.mjs").PoolRow} PoolRow */
/** @typedef {import("./pool-logic.mjs").Taken} Taken */
/** @typedef {import("./pool-logic.mjs").Line} Line */
/** @typedef {{id: string, uuid: string, name: string, toObject: () => unknown, update: (change: Record<string, unknown>) => Promise<unknown>}} Place a location actor, as far as a pool reads it */
/** @typedef {{ok: boolean, reason?: string}} Answer `reason` is the words of a refusal */
/** @typedef {{roomUuid: string, total?: number, byHand?: Record<string, number>, entry?: boolean, requestUserId?: string | null}} DrawAsk `total` bodies in all, those picked by hand among them and the rest thrown; an `entry` draws once */
/** @typedef {{row: PoolRow, die: Roll | null}} Pick */
/** @typedef {{pool: Place, room: Place, held: Pool, rows: PoolRow[]}} Bench */

const POOL_PREFIX = `${LANG_PREFIX}.pool`;
const loc = makeLoc(POOL_PREFIX);

const DRAW = "poolDraw";
const PUT_BACK = "poolPutBack";
const RESET = "poolReset";

const lanes = keyedLanes();

/** A refusal in the module's words, raised to stop a press before it writes. */
class Refusal extends Error {}

/** @type {(key: string, data?: Record<string, unknown>) => never} */
const refuse = (key, data = {}) => {
  throw new Refusal(loc(`refuse.${key}`, data));
};

/**
 * A place's own pool fields as plain data.
 * @param {Place} place
 * @returns {Pool}
 */
export const poolOf = (place) => /** @type {{system: {pool: Pool}}} */ (/** @type {unknown} */ (place.toObject())).system.pool;

const rosterOf = (/** @type {Place} */ place) => /** @type {{system: {roster: (ReturnType<typeof occupantRow>)[]}}} */ (/** @type {unknown} */ (place.toObject())).system.roster;

/**
 * The place whose pool a room draws from: itself, else the nearest place around it that holds one.
 * @param {Place} room
 * @returns {Place | null}
 */
export function poolPlaceOf(room) {
  const seen = new Set();
  /** @type {unknown} */
  let at = room;
  while (isLocation(at) && !seen.has(at)) {
    seen.add(at);
    const place = /** @type {Place} */ (at);
    if (poolOf(place).tableUuid) return place;
    at = docOf(/** @type {string | null} */ (parentUuidOf(place)) ?? "");
  }
  return null;
}

/**
 * The rows left in a place's pool; null where its table is gone.
 * @param {Place} place
 * @returns {Promise<PoolRow[] | null>}
 */
export async function rowsLeft(place) {
  const { tableUuid, taken } = poolOf(place);
  /** @type {unknown} */
  const table = await fromUuid(tableUuid).catch(() => null);
  if (!table || !isRollTable(/** @type {{documentName?: string}} */ (table))) return null;
  return poolRows(/** @type {Iterable<import("./pool-logic.mjs").PoolResult>} */ (/** @type {unknown} */ (/** @type {RollTable} */ (table).results)), taken);
}

/**
 * The bodies out of a place's pool, each with whether it still stands in its room.
 * @param {Place} pool
 */
export const bodiesOut = (pool) => standing(poolOf(pool).taken, (uuid) => {
  /** @type {unknown} */
  const room = docOf(uuid);
  return isLocation(room) ? /** @type {Line[]} */ (rosterOf(/** @type {Place} */ (room))) : [];
});

/**
 * What a draw works on, read inside the pool's own queue.
 * @param {string} roomUuid
 * @returns {Promise<Bench>}
 */
async function benchOf(roomUuid) {
  const room = /** @type {Place | null} */ (/** @type {unknown} */ (await actorOf(roomUuid)));
  if (!room) return refuse("roomGone");
  const pool = poolPlaceOf(room);
  if (!pool) return refuse("noPool", { room: room.name });
  const rows = await rowsLeft(pool);
  if (!rows) return refuse("tableGone", { place: pool.name });
  return { pool, room, held: poolOf(pool), rows };
}

/**
 * The bodies of one draw: the ones picked by hand, then a throw for each still
 * owed over what is left after the last. It stops short where the pool is empty.
 * @param {PoolRow[]} rows
 * @param {{total: number, byHand: Record<string, number>}} asked
 * @returns {Promise<Pick[]>}
 */
async function pickBodies(rows, { total, byHand }) {
  const hand = takeByHand(rows, byHand);
  if (hand.gone) return refuse("rowGone");
  if (hand.short) return refuse("rowEmpty", { name: hand.short.name, left: hand.short.left });
  /** @type {Pick[]} */
  const picks = hand.picks.map((row) => ({ row, die: null }));
  let left = hand.rows;
  while (picks.length < total && leftIn(left) > 0) {
    const die = await new Roll(`1d${leftIn(left)}`).evaluate();
    const row = rowAt(left, die.total);
    if (!row) return refuse("badThrow");
    picks.push({ row, die });
    left = less(left, row.id);
  }
  return picks;
}

/**
 * The creature each row drawn names, "" where it names none. A named creature that is gone stops the draw.
 * @param {Pick[]} picks
 * @returns {Promise<Map<string, Actor | null>>}
 */
async function creaturesOf(picks) {
  const found = /** @type {Map<string, Actor | null>} */ (new Map());
  for (const { row } of picks) {
    if (found.has(row.id)) continue;
    const [named] = creaturesIn(/** @type {TableResult[]} */ (/** @type {unknown} */ ([{ documentUuid: row.uuid, name: row.name, description: row.note }])));
    const actor = named ? await actorOf(named.uuid) : null;
    if (named && !actor) return refuse("creatureGone", { name: row.name });
    found.set(row.id, actor);
  }
  return found;
}

/**
 * Write changes to several places at once: all of them, or none.
 * @param {{place: Place, change: Record<string, unknown>}[]} changes
 */
async function writeAll(changes) {
  const byId = /** @type {Map<string, Record<string, unknown>>} */ (new Map());
  for (const { place, change } of changes) byId.set(place.id, { _id: place.id, ...byId.get(place.id), ...change });
  await Actor.implementation.updateDocuments(/** @type {never} */ ([...byId.values()]));
}

/**
 * Take the picks off the pool and stand them in the room. The party's entry then finds
 * a room that has all it draws, or was drawn for by an entry, already settled.
 * @param {Bench} bench
 * @param {Pick[]} picks
 * @param {boolean} entry
 */
async function settle({ pool, room, held }, picks, entry) {
  const creatures = await creaturesOf(picks);
  let roster = rosterOf(room);
  const taken = picks.map(({ row }) => {
    const actor = creatures.get(row.id) ?? null;
    const one = { id: foundry.utils.randomID(), row: row.id, name: row.name, room: room.uuid, uuid: actor?.uuid ?? "", note: row.note };
    if (actor) roster = withBody(roster, one, () => occupantRow(actor, { quantity: 1, notes: row.note, hidden: true }));
    return one;
  });
  const out = [...held.taken, ...taken];
  const entered = entry || poolOf(room).entered || !owed(room, out);
  await writeAll([
    { place: pool, change: { "system.pool.taken": out } },
    { place: room, change: { "system.pool.entered": entered, "system.roster": roster } },
  ]);
}

/**
 * The Judges' card of one draw: a line for each body, thrown or picked, and how many are left.
 * @param {Bench} bench
 * @param {Pick[]} picks
 * @param {number} total how many were asked for
 */
async function tell({ pool, room, rows }, picks, total) {
  const left = leftIn(rows) - picks.length;
  const short = Math.max(0, total - picks.length);
  const notes = [short ? loc("card.short", { n: short }) : "", loc("card.left", { n: left, place: pool.name })];
  await postToJudges({
    content: renderRollCard({
      title: loc("card.title"),
      subtitle: room.name,
      sections: [{ rows: picks.map(({ row, die }) => ({ name: row.name, detail: row.note, total: die ? die.total ?? 0 : loc("card.byHand"), trace: die ? traceLine(die) : "" })) }],
      footnote: notes.filter(Boolean).join(" "),
      labels: { name: loc("card.name"), total: loc("card.throw") },
    }),
    speaker: { alias: room.name },
    rolls: picks.flatMap(({ die }) => (die ? [die] : [])),
  });
}

/**
 * Run a press on the pool's own queue. A refusal, or an error, comes back as its words; an error is logged besides.
 * @param {string} roomUuid
 * @param {() => Promise<void>} act
 * @returns {Promise<Answer>}
 */
async function guarded(roomUuid, act) {
  const room = /** @type {Place | null} */ (docOf(roomUuid));
  const key = room && isLocation(room) ? (poolPlaceOf(room)?.uuid ?? roomUuid) : roomUuid;
  try {
    await lanes(key, act);
    return { ok: true };
  } catch (error) {
    if (error instanceof Refusal) return { ok: false, reason: error.message };
    console.error(`${MODULE_ID} | a draw from a pool failed`, error);
    return { ok: false, reason: loc("refuse.failed") };
  }
}

/**
 * How many bodies a room still owes: its number less those it has out.
 * @param {Place} room
 * @param {Taken[]} taken
 */
export const owed = (room, taken) => Math.max(0, poolOf(room).draws - taken.filter((one) => one.room === room.uuid).length);

/** Make one draw, on the active Judge's window. */
const drawHere = (/** @type {DrawAsk} */ { roomUuid, total, byHand = {}, entry = false, requestUserId = null }) => guarded(roomUuid, async () => {
  if (!judgeDeclares(requestUserId)) refuse("judge");
  const bench = await benchOf(roomUuid);
  if (entry && poolOf(bench.room).entered) return;
  const wanted = Math.max(0, Math.floor(total ?? owed(bench.room, bench.held.taken)));
  const picks = await pickBodies(bench.rows, { total: wanted, byHand });
  if (!wanted && !picks.length) refuse("nothingOwed", { room: bench.room.name });
  await settle(bench, picks, entry);
  await tell(bench, picks, wanted);
});

/**
 * Put bodies back: each off the pool's record and off its room's roster.
 * @param {Place} pool
 * @param {(one: Taken) => boolean} which
 * @param {boolean} fresh whether the rooms draw again at the party's next entry
 */
async function putBack(pool, which, fresh) {
  const { taken } = poolOf(pool);
  const back = taken.filter((one) => which(one));
  const rooms = /** @type {Map<string, {place: Place, change: Record<string, unknown>}>} */ (new Map());
  for (const one of back) {
    const place = /** @type {Place | null} */ (docOf(one.room));
    if (!isLocation(place) || !place) continue;
    const { change } = rooms.get(one.room) ?? { change: { "system.roster": rosterOf(place) } };
    change["system.roster"] = withoutBody(/** @type {Line[]} */ (change["system.roster"]), one);
    rooms.set(one.room, { place, change });
  }
  const cleared = fresh ? drawnRooms(pool).map((place) => ({ place, change: { "system.pool.entered": false } })) : [];
  await writeAll([...rooms.values(), ...cleared, { place: pool, change: { "system.pool.taken": taken.filter((one) => !which(one)) } }]);
}

/** The world's rooms that have drawn from a place's pool, that place among them. */
const drawnRooms = (/** @type {Place} */ pool) => /** @type {{uuid: string}[]} */ (allPlaces())
  .map(({ uuid }) => /** @type {unknown} */ (docOf(uuid)))
  .filter((place) => isLocation(place))
  .map((place) => /** @type {Place} */ (place))
  .filter((place) => poolOf(place).entered && poolPlaceOf(place)?.uuid === pool.uuid);

/** @param {{roomUuid: string, takenId: string, requestUserId?: string | null}} ask */
const putBackHere = ({ roomUuid, takenId, requestUserId = null }) => guarded(roomUuid, async () => {
  if (!judgeDeclares(requestUserId)) refuse("judge");
  const room = /** @type {Place | null} */ (/** @type {unknown} */ (await actorOf(roomUuid)));
  const pool = room && poolPlaceOf(room);
  if (!pool) refuse("roomGone");
  else await putBack(pool, (one) => one.id === takenId, false);
});

/** @param {{placeUuid: string, requestUserId?: string | null}} ask */
const resetHere = ({ placeUuid, requestUserId = null }) => guarded(placeUuid, async () => {
  if (!judgeDeclares(requestUserId)) refuse("judge");
  const pool = /** @type {Place | null} */ (/** @type {unknown} */ (await actorOf(placeUuid)));
  if (!pool) refuse("roomGone");
  else await putBack(pool, () => true, true);
});

const relayed = (/** @type {string} */ name, /** @type {(ask: never) => Promise<Answer>} */ here) => {
  registerHandler(name, (ask) => here(/** @type {never} */ (ask)));
  return async (/** @type {unknown} */ ask) => {
    const lost = { ok: false, reason: loc("refuse.failed") };
    try {
      const answer = /** @type {Answer} */ (await relayToGM(name, ask));
      return answer.reason === "relay" ? lost : answer;
    } catch (error) {
      console.error(`${MODULE_ID} | a draw was not answered`, error);
      return lost;
    }
  };
};

/**
 * Draw for a room.
 * @type {(ask: DrawAsk) => Promise<Answer>}
 */
export const drawForRoom = relayed(DRAW, drawHere);

/**
 * Put one body back.
 * @type {(ask: {roomUuid: string, takenId: string}) => Promise<Answer>}
 */
export const putOneBack = relayed(PUT_BACK, putBackHere);

/**
 * Put every body back, so each room draws again when next entered.
 * @type {(ask: {placeUuid: string}) => Promise<Answer>}
 */
export const resetPool = relayed(RESET, resetHere);

/**
 * The party has newly entered places: each that draws and has not yet does so.
 * One that draws only at night owes it still after an entry by day. A draw that
 * was refused is told to the Judges, and the room still owes it.
 * @param {string[]} uuids
 * @param {{night?: boolean}} [when]
 */
export async function drawOnEntry(uuids, { night = false } = {}) {
  if (!game.user.isGM) return;
  for (const uuid of uuids) {
    const room = /** @type {unknown} */ (docOf(uuid));
    if (!isLocation(room)) continue;
    const place = /** @type {Place} */ (room);
    const { draws, entered, night: nightOnly } = poolOf(place);
    if (!draws || entered || (nightOnly && !night)) continue;
    const { ok, reason = "" } = await drawForRoom({ roomUuid: uuid, entry: true });
    if (!ok) await postToJudges({ content: renderRollCard({ title: loc("card.title"), subtitle: place.name, note: reason, footnote: loc("card.retry") }), speaker: { alias: place.name } });
  }
}
