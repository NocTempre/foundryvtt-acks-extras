// @ts-check
/* global game */
/**
 * What a scene says of a noise: the walls that stop it, the points it may turn
 * at, and how far each lair's entrance stands from where it was made. A lair is
 * a place with a Region on the scene; the sound is measured to its nearest door
 * or open edge, and its own door adds nothing.
 */
import { MODULE_ID } from "../constants.mjs";
import { DOOR_FLAG } from "../../formation/constants.mjs";
import { doorTypeOf } from "../../formation/door-types.mjs";
import { feetPerUnit } from "../../lib/distance-units.mjs";
import { docOf } from "../../lib/util.mjs";
import { regionRings } from "../../lib/regions.mjs";
import { segmentDistance } from "../../lib/wall-geometry.mjs";
import { regionOnScene, sceneOfLocation } from "../scene-link.mjs";
import { reachOf } from "./logic.mjs";
import { soundTo } from "./sound.mjs";

/** @typedef {import("./fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("./fields.mjs").Noise} Noise */
/** @typedef {import("./fields.mjs").Lair} Lair */
/** @typedef {import("./sound.mjs").Point} Point */
/** @typedef {{c: number[], door: number, ds: number, sound: number, getFlag: (scope: string, key: string) => unknown}} WallLike */

const OPEN = 1;
const SECRET = 2;
/** Core's limited sense: one such wall lets a sound past. */
const LIMITED = 10;
/** How far a door may stand off a room's outline and still be its door, and how far off a door its near side is heard, in squares. */
const AT_EDGE = 0.75;
const BESIDE = 0.35;

/** @param {Scene} scene */
const wallsOf = (scene) => /** @type {WallLike[]} */ (/** @type {unknown} */ ([...scene.walls]));

/** @param {Scene} scene */
const feetPerPixel = (scene) => feetPerUnit(scene.grid.units) * scene.grid.distance / scene.grid.size;

/**
 * The scene a place's noise is measured on, null where it has no map.
 * @param {UnrestPlace} place
 * @returns {Scene | null}
 */
export function noiseScene(place) {
  const { scene } = place.system.unrest.noise.spot;
  return /** @type {Scene | null} */ (/** @type {unknown} */ (game.scenes.get(scene) ?? sceneOfLocation(place) ?? null));
}

/**
 * The Region of a lair on a scene.
 * @param {Pick<Lair, "uuid">} lair
 * @param {Scene} scene
 */
export function lairRegion({ uuid }, scene) {
  const place = docOf(uuid);
  const region = /** @type {{parent: unknown, polygonTree?: never, testPoint: (point: {x: number, y: number, elevation: number}) => boolean} | null} */ (/** @type {unknown} */ (place ? regionOnScene(/** @type {Actor.Implementation} */ (place), /** @type {object} */ (scene)) : null));
  return region?.parent === scene ? region : null;
}

/** @param {readonly number[]} c */
const middle = ([ax = 0, ay = 0, bx = 0, by = 0]) => ({ x: (ax + bx) / 2, y: (ay + by) / 2 });

/**
 * How far a point is from a room's outline.
 * @param {number[][]} rings
 * @param {Point} at
 */
const offOutline = (rings, { x, y }) => Math.min(Infinity, ...rings.flatMap((ring) => Array.from({ length: ring.length / 2 }, (_, i) => {
  const next = (i + 1) % (ring.length / 2);
  return segmentDistance([x, y, x, y], [ring[i * 2] ?? 0, ring[i * 2 + 1] ?? 0, ring[next * 2] ?? 0, ring[next * 2 + 1] ?? 0]);
})));

/**
 * The doors on the edge of a lair's room.
 * @param {Scene} scene
 * @param {{polygonTree?: never}} region
 */
function doorsOfRegion(scene, region) {
  const rings = regionRings(region);
  return wallsOf(scene).filter(({ door, c }) => door > 0 && offOutline(rings, middle(c)) <= AT_EDGE * scene.grid.size);
}

/**
 * The two points beside a door, a little off either face.
 * @param {readonly number[]} c
 * @param {number} off
 */
function beside(c, off) {
  const [ax = 0, ay = 0, bx = 0, by = 0] = c;
  const long = Math.hypot(bx - ax, by - ay) || 1;
  const [dx, dy] = [((by - ay) / long) * off, ((ax - bx) / long) * off];
  const { x, y } = middle(c);
  return [{ x: x + dx, y: y + dy }, { x: x - dx, y: y - dy }];
}

/**
 * The middles of the squares within reach of a point.
 * @param {Scene} scene
 * @param {Point} spot
 * @param {number} squares
 */
function squaresAbout(scene, spot, squares) {
  const { size } = scene.grid;
  const { i, j } = scene.grid.getOffset(spot);
  const points = [];
  for (let di = -squares; di <= squares; di++) {
    for (let dj = -squares; dj <= squares; dj++) {
      const at = scene.grid.isGridless ? { x: spot.x + dj * size, y: spot.y + di * size } : scene.grid.getCenterPoint({ i: i + di, j: j + dj });
      if (Math.hypot(at.x - spot.x, at.y - spot.y) <= squares * size) points.push({ x: at.x, y: at.y });
    }
  }
  return points;
}

/**
 * How far each lair stands from where the noise was made, in feet, Infinity past
 * the farthest any loudness wakes; a lair with no room on the map has none.
 * @param {UnrestPlace} place
 * @param {Noise} noise
 * @returns {Map<string, number>}
 */
export function measureLairs(place, noise) {
  /** @type {Map<string, number>} */
  const out = new Map();
  const { spot, levels, lairs, barrier } = noise;
  const scene = spot.scene ? noiseScene(place) : null;
  const limit = Math.max(0, ...levels.map(reachOf));
  if (!scene || !limit) return out;
  const perPixel = feetPerPixel(scene);
  const extra = barrier ?? 0;
  const points = squaresAbout(scene, spot, Math.ceil(limit / perPixel / scene.grid.size));
  const rooms = lairs.flatMap((lair) => {
    const region = lairRegion(lair, scene);
    if (!region) return [];
    const inside = (/** @type {Point} */ at) => region.testPoint({ ...at, elevation: 0 });
    const doors = doorsOfRegion(scene, region).flatMap(({ c }) => beside(c, BESIDE * scene.grid.size)).filter((at) => !inside(at));
    return [{ id: lair.id, inside, doors }];
  });
  const all = [...points, ...rooms.flatMap(({ doors }) => doors)];
  // An open door and a wall that does not stop sound let it through.
  const barriers = wallsOf(scene).filter(({ door, ds, sound }) => sound > LIMITED && !(door > 0 && ds === OPEN)).map(({ c, door }) => ({ c, door: door > 0 }));
  const feet = soundTo(spot, { points: all, barriers, feetPerPixel: perPixel, barrier: extra, limit });
  for (const { id, inside, doors } of rooms) {
    const near = all.reduce((best, at, i) => ((feet[i] ?? Infinity) < best && (doors.includes(at) || inside(at)) ? /** @type {number} */ (feet[i]) : best), Infinity);
    out.set(id, inside(spot) ? 0 : Math.round(near));
  }
  return out;
}

/**
 * Leave a cleared room's doors open: those in plain view, or its hidden ones where it has no other.
 * @param {Scene | null} scene
 * @param {string} uuid the room
 * @returns {Promise<number>} how many were opened
 */
export async function openRoom(scene, uuid) {
  const region = scene ? lairRegion({ uuid }, scene) : null;
  if (!scene || !region) return 0;
  const doors = /** @type {(WallLike & {id: string})[]} */ (doorsOfRegion(scene, region));
  const plain = doors.filter(({ door }) => door !== SECRET);
  const shut = (plain.length ? plain : doors).filter(({ ds }) => ds !== OPEN);
  if (shut.length) await scene.updateEmbeddedDocuments("Wall", /** @type {WallDocument.UpdateData[]} */ (/** @type {unknown} */ (shut.map(({ id }) => ({ _id: id, ds: OPEN, [`flags.${MODULE_ID}.${DOOR_FLAG}`]: { stuck: false, jammed: false, wedged: false } })))));
  return shut.length;
}

/**
 * The middle of a room on a scene, null where it has no Region there.
 * @param {Scene} scene
 * @param {string} uuid
 * @returns {Point | null}
 */
export function middleOf(scene, uuid) {
  const ring = regionRings(lairRegion({ uuid }, scene)).flat();
  if (!ring.length) return null;
  const [xs, ys] = [0, 1].map((side) => ring.filter((_, i) => i % 2 === side));
  const between = (/** @type {number[]} */ at = []) => Math.round((Math.min(...at) + Math.max(...at)) / 2);
  return { x: between(xs), y: between(ys) };
}

/** A door type as one name, however a wall writes it. */
const whole = (/** @type {string} */ ref) => doorTypeOf(ref)?.ref ?? ref;

/**
 * The way out a lair's own doors say: the first way that stands for the type of
 * one of them, a door hidden from view before the rest.
 * @param {Lair} lair
 * @param {Noise} noise
 * @param {Scene | null} scene
 */
export function wayOf(lair, { ways }, scene) {
  const typed = ways.find(({ id }) => id === lair.way);
  if (typed || !scene) return typed ?? null;
  const region = lairRegion(lair, scene);
  if (!region) return null;
  const doors = doorsOfRegion(scene, region).toSorted((a, b) => Number(b.door === SECRET) - Number(a.door === SECRET));
  if (doors.some(({ ds }) => ds === OPEN)) return ways.find(({ time }) => !time) ?? null;
  const types = doors.map((wall) => /** @type {{type?: string} | undefined} */ (wall.getFlag(MODULE_ID, DOOR_FLAG))?.type ?? "");
  // One plain door lets them out at once, whatever else is shut.
  const found = types.flatMap((type) => ways.filter(({ door }) => door && whole(door) === whole(type)));
  return found.find(({ time }) => !time) ?? found[0] ?? (doors.length ? null : ways.find(({ time }) => !time) ?? null);
}
