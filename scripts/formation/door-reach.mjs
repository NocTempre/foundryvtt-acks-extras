/* global game */
/**
 * The doors a party can work on from where its token stands (RR ch. 6, "Doors"):
 * the reader the turn plan's door choices list from. Reach is structural, so no
 * page prints one: the token's edge is at most one map cell from the door, on the
 * token's level, with no other movement wall between the token's centre and the
 * door's midpoint. The midpoint is aimed at, never the nearest point, which would
 * land on the shared end of the wall beside the door.
 *
 * Read off the scene's documents, never the canvas, so a seat with no canvas
 * lists what a Judge's does. A scene whose cell is a mile or more has no doors.
 *
 * A secret door is listed to a Judge only, open or shut, as core draws its
 * control; "found" is the wall's type already being an ordinary door. Core draws
 * a locked door as a shut one to a Player, so nothing here reads a door's state
 * past open or shut.
 */
import { makeLoc } from "../lib/util.mjs";
import { centreOffset, tokenCentre } from "../lib/token-centre.mjs";
import { isExpeditionScale } from "../lib/distance-units.mjs";
import { movementWalls, pointSegmentDistance, stepCrosses } from "../lib/wall-geometry.mjs";
import { getPartyToken } from "./formation-model.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The eight bearings a door is named by, clockwise from straight up the map. */
const BEARINGS = Object.freeze(["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"]);

/** Core's door constants, read at the call so a host without them (a suite) gets core's own numbers. */
const kinds = () => ({
  secret: globalThis.CONST?.WALL_DOOR_TYPES?.SECRET ?? 2,
  open: globalThis.CONST?.WALL_DOOR_STATES?.OPEN ?? 1,
});

/**
 * The seat a user id stands for: the user, a seat that is no Judge where the id
 * names none this client knows, and this client's own user where no id is given.
 * @param {string|null} [id]
 * @returns {{isGM: boolean}}
 */
export function seatOf(id = null) {
  return id ? (game.users?.get?.(id) ?? { isGM: false }) : game.user;
}

/**
 * The bearing from one point to another, as one of eight words' keys.
 * @param {{x: number, y: number}} from
 * @param {{x: number, y: number}} to
 * @returns {string}
 */
export function bearingOf(from, to) {
  const angle = Math.atan2(to.x - from.x, -(to.y - from.y));
  const sector = Math.round(angle / (Math.PI / 4));
  return BEARINGS[((sector % 8) + 8) % 8];
}

/** Whether a wall's bounding box meets the box a step covers. */
function boxMeets(c, box) {
  return Math.min(c[0], c[2]) <= box.maxX && Math.max(c[0], c[2]) >= box.minX
    && Math.min(c[1], c[3]) <= box.maxY && Math.max(c[1], c[3]) >= box.minY;
}

/**
 * The doors within reach of a party's token, nearest first.
 * @param {object} formation
 * @param {object} [opts]
 * @param {{isGM: boolean}} [opts.user] The seat the list is for; a secret door is in it for a Judge only.
 * @returns {Array<{id: string, wall: WallDocument, label: string, secret: boolean, open: boolean, bearing: string, distance: number}>}
 *   `id` is the wall's uuid; `label` is the name the seat reads ("Door, north"), numbered only among the doors of its kind that share a bearing.
 */
export function doorsNear(formation, { user = game.user } = {}) {
  const token = getPartyToken(formation);
  const scene = token?.parent;
  if (!scene || isExpeditionScale(scene)) return [];
  const cell = Number(scene.grid?.size) || 0;
  if (!(cell > 0)) return [];
  const { secret: SECRET, open: OPEN } = kinds();
  const centre = tokenCentre(token, scene);
  const half = centreOffset(token, scene);
  const edge = Math.max(half.dx, half.dy);
  const level = token.level ?? token._source?.level ?? null;
  const walls = [...(scene.walls ?? [])].filter((w) => Array.isArray(w?.c) && w.c.length === 4);

  const found = [];
  for (const wall of walls) {
    const type = Number(wall.door);
    if (!(type > 0) || (type === SECRET && !user?.isGM)) continue;
    const levels = wall.levels ? [...wall.levels] : [];
    if (levels.length && level && !levels.includes(level)) continue;
    const distance = Math.max(0, pointSegmentDistance(centre.x, centre.y, wall.c) - edge);
    if (distance > cell) continue;
    const mid = { x: (wall.c[0] + wall.c[2]) / 2, y: (wall.c[1] + wall.c[3]) / 2 };
    const box = { minX: Math.min(centre.x, mid.x), maxX: Math.max(centre.x, mid.x), minY: Math.min(centre.y, mid.y), maxY: Math.max(centre.y, mid.y) };
    const between = walls.filter((other) => other !== wall && other.id !== wall.id && boxMeets(other.c, box));
    if (stepCrosses(movementWalls(between, level), centre, mid)) continue;
    found.push({ id: wall.uuid, wall, secret: type === SECRET, open: wall.ds === OPEN, bearing: bearingOf(centre, mid), distance });
  }
  found.sort((a, b) => a.distance - b.distance || String(a.id).localeCompare(String(b.id)));

  const sharing = new Map();
  for (const door of found) {
    const key = `${door.secret}|${door.bearing}`;
    sharing.set(key, (sharing.get(key) ?? 0) + 1);
  }
  const seen = new Map();
  return found.map((door) => {
    const key = `${door.secret}|${door.bearing}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    const kind = door.secret ? "secret" : "plain";
    const bearing = loc(`plan.door.bearing.${door.bearing}`);
    const label = sharing.get(key) > 1 ? loc(`plan.door.name.${kind}Numbered`, { n, bearing }) : loc(`plan.door.name.${kind}`, { bearing });
    return { ...door, label };
  });
}

/** @typedef {{id: string, wall: WallDocument, label: string, secret: boolean, open: boolean, chest?: boolean}} NearLock  A door within reach, or a chest whose `wall` answers a wall's lock reads and writes. */
/** @typedef {(formation: object, opts: {user?: {isGM: boolean}}) => NearLock[]} LockReader */

/** @type {LockReader[]} What else carries a lock worked as a door's is. */
const lockHolders = [];

/**
 * Name a reader of other things with a door's lock where a party stands, such as chests, each marked `chest`.
 * @param {LockReader} list
 */
export function addLockHolder(list) {
  lockHolders.push(list);
}

/**
 * The doors within reach of a party's token, then everything else there with a lock.
 * @type {LockReader}
 */
export const locksNear = (formation, opts) => [...doorsNear(formation, opts), ...lockHolders.flatMap((list) => list(formation, opts))];
