// @ts-check
/**
 * What each door of a traced map is, off the map row's `doors` list. A dot names
 * the door nearest to it and no more: where that door stands and how it lies are
 * the trace's (`wall-trace.mjs`), and a dot is laid some way off its door. An
 * entry with no dot is the book's general rule for the map: it reaches every
 * ordinary door no dot names, never a secret one. A map whose walls are not
 * traced can hold a door all the same: its entry states the `line` it stands on.
 */
import { linkBoxOnFirstStorey } from "./scene-binding.mjs";

/** @typedef {[number, number]} Point a page point */
/** @typedef {[number, number, number, number]} Line a door's two ends, in page points */
/** @typedef {{type?: string, at?: Point, line?: Line, storey?: number, locked?: boolean, stuck?: boolean, open?: boolean, double?: boolean, key?: string|string[]}} DoorEntry `type` is a door type's cookbook id, `key` that of the item which opens it, or of each that does; `line` where the map has no walls to find the door in */
/** @typedef {{uuid: string, name: string, source: string|null}} DoorKey */
/** @typedef {{c: [number, number, number, number], door: number, storey?: number}} Traced one traced segment, in the first storey's page points */
/** @typedef {{doors?: DoorEntry[], walls?: unknown, levels?: object[], crop?: {x: number, y: number, w: number, h: number}}} DoorMap */

const KEYS = Object.freeze(["type", "at", "line", "storey", "locked", "stuck", "open", "double", "key"]);
const MARKS = Object.freeze(["locked", "stuck", "open", "double"]);
/** Core's state of a door by the mark that sets it; a door is one of these at most, and shut without. */
const STATES = Object.freeze({ open: 1, locked: 2, stuck: 2 });
/** A dot is clear when its door is nearer than this share of the way to the next one. */
const CLEAR = 0.7;

/** @type {(key: string|string[]|undefined) => string[]} the items a door's row names as its keys */
const keysOf = (key) => (key === undefined ? [] : [key].flat());

/** @param {unknown} v */
const isPoint = (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);

/** @param {unknown} v */
const isLine = (v) => Array.isArray(v) && isPoint(v.slice(0, 2)) && isPoint(v.slice(2)) && String(v.slice(0, 2)) !== String(v.slice(2));

/** @type {(entry: DoorEntry) => DoorEntry} an entry that states its own line, as a dot on the middle of it */
const dotted = ({ line, ...entry }) => (line ? { ...entry, at: [(line[0] + line[2]) / 2, (line[1] + line[3]) / 2] } : entry);

/**
 * What is wrong with one entry's own keys.
 * @param {Record<string, unknown>} entry
 * @param {number} storeys how many storeys stand on the first
 * @returns {string[]}
 */
function entryProblems(entry, storeys) {
  const { type, at, storey } = entry;
  return [
    ...Object.keys(entry).filter((key) => !KEYS.includes(key)).map((key) => `has an unknown key "${key}"`),
    ...MARKS.filter((key) => entry[key] !== undefined && entry[key] !== true).map((key) => `.${key} must be true when given`),
    ...(type !== undefined && (typeof type !== "string" || type === "") ? [".type must be a door type's id"] : []),
    ...(type === undefined && MARKS.every((key) => !entry[key]) ? ["says nothing of its door"] : []),
    ...(Object.keys(STATES).filter((key) => entry[key]).length > 1 ? ["is open, locked or stuck, and only one of them"] : []),
    ...(entry["key"] !== undefined && !(entry["locked"] && [entry["key"]].flat().every((id) => typeof id === "string" && id)) ? [".key must be an item's id, or a list of them, on a locked door"] : []),
    ...(at !== undefined && !isPoint(at) ? [".at must be [x, y]"] : []),
    ...(entry["line"] !== undefined && !isLine(entry["line"]) ? [".line must be [x0, y0, x1, y1]"] : []),
    ...(storey !== undefined && !(Number.isInteger(storey) && Number(storey) >= 0 && Number(storey) <= storeys) ? [`.storey must be a whole number from 0 to ${storeys}`] : []),
  ];
}

/**
 * Everything wrong with a map row's `doors` list, as sentences prefixed `doors`.
 * @param {unknown} doors
 * @param {DoorMap} extraction the row's `scene` block
 * @returns {string[]}
 */
export function doorsProblems(doors, extraction) {
  if (!Array.isArray(doors) || !doors.length) return ["doors must list at least one door"];
  const storeys = extraction.levels?.length ?? 0;
  const listed = /** @type {({at?: unknown, line?: unknown, storey?: unknown}|null)[]} */ (doors);
  const out = listed.flatMap((entry, i) => (entry && typeof entry === "object" ? entryProblems(entry, storeys).map((said) => `doors[${i}]${said.startsWith(".") ? "" : " "}${said.trim()}`) : [`doors[${i}] must be an object`]));
  const general = listed.filter((entry) => entry?.at === undefined && entry?.line === undefined).map((entry) => entry?.storey ?? "all");
  if (new Set(general).size !== general.length) out.push("doors states two general rules for one storey");
  return out;
}

/**
 * `doorsProblems` over a map row's `scene` block; nothing for a row that states no doors.
 * @param {unknown} scene
 * @returns {string[]}
 */
export function mapDoorsProblems(scene) {
  const { doors, ...extraction } = /** @type {DoorMap & {walls?: unknown}} */ (scene ?? {});
  if (doors === undefined) return [];
  const stated = /** @type {(DoorEntry|null)[]} */ ([doors].flat()).filter((entry) => entry?.line).length;
  const misplaced = extraction.walls ? stated > 0 && "doors states a line on a map whose walls are traced" : stated < [doors].flat().length && "doors needs the walls that hold them, or each door's own line";
  return [...(misplaced ? [misplaced] : []), ...doorsProblems(doors, extraction)];
}

/**
 * The doors a map states by their own lines, as the trace would give them; none on a map whose walls are traced.
 * @param {DoorMap} extraction
 * @returns {Traced[]}
 */
export const standingDoors = ({ walls, doors = [] }) =>
  (walls ? [] : doors.flatMap(({ line, storey }) => (line ? [{ c: line, door: 1, ...(storey && { storey }) }] : [])));

/**
 * How far a point stands from a segment.
 * @param {Point} point
 * @param {Traced["c"]} segment
 */
function reach([px, py], [x0, y0, x1, y1]) {
  const [dx, dy] = [x1 - x0, y1 - y0];
  const along = Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - x0 - along * dx, py - y0 - along * dy);
}

/**
 * The door each dot names, and what is not settled: the dots with no clear
 * nearest door, or naming a door another dot names, and the doors nothing names.
 * @param {Traced[]} walls
 * @param {DoorMap} extraction
 * @returns {{named: Map<Traced, DoorEntry>, unclear: number[], bare: Traced[]}} `unclear` holds places in the `doors` list
 */
export function readDots(walls, extraction) {
  const entries = (extraction.doors ?? []).map((entry) => dotted(entry));
  const standing = walls.filter(({ door }) => door > 0);
  /** @type {Map<Traced, DoorEntry>} */
  const named = new Map();
  /** @type {number[]} */
  const unclear = [];
  for (const [i, entry] of entries.entries()) {
    if (!entry.at) continue;
    const [x, y] = entry.at;
    const storey = entry.storey ?? 0;
    const box = linkBoxOnFirstStorey({ x0: x, x1: x, y0: y, y1: y }, extraction, storey);
    /** @type {Point} */
    const dot = box ? [box.x0, box.y0] : entry.at;
    const [first, second] = standing.filter((wall) => (wall.storey ?? 0) === storey).map((wall) => ({ wall, far: reach(dot, wall.c) })).sort((a, b) => a.far - b.far);
    if (!first || named.has(first.wall) || (second && first.far > CLEAR * second.far)) unclear.push(i);
    else named.set(first.wall, entry);
  }
  const bare = [];
  for (const wall of standing) {
    if (named.has(wall)) continue;
    const general = entries.filter((entry) => !entry.at).sort((a) => (a.storey === undefined ? 1 : -1))
      .find(({ storey }) => storey === undefined || storey === (wall.storey ?? 0));
    if (general && wall.door === 1) named.set(wall, general);
    else bare.push(wall);
  }
  return { named, unclear, bare };
}

/**
 * The traced walls with each named door's state on it: what the wall stores of
 * its type, whether it is of two leaves and whether it is stuck, and core's
 * state of it. A dot that names no one door is left out.
 * @param {Traced[]|null} walls
 * @param {DoorMap} extraction
 * @param {(id: string) => Promise<string>} refOf the reference a wall keeps for a door type's id
 * @param {(id: string) => Promise<DoorKey|null>} [keyOf] the key a lock lists for an item's id
 * @returns {Promise<(Traced & {held?: {ds: number, state: {type?: string, double?: true, stuck?: true, keys?: DoorKey[]}}})[]|null>}
 */
export async function typedDoors(walls, extraction, refOf, keyOf = () => Promise.resolve(null)) {
  if (!walls || !extraction.doors) return walls;
  const { named } = readDots(walls, extraction);
  /** @type {Map<string, string>} */
  const refs = new Map();
  for (const { type } of named.values()) if (type && !refs.has(type)) refs.set(type, await refOf(type));
  /** @type {Map<string, DoorKey|null>} */
  const keyed = new Map();
  for (const { key } of named.values()) for (const id of keysOf(key)) if (!keyed.has(id)) keyed.set(id, await keyOf(id));
  return walls.map((wall) => {
    const entry = named.get(wall);
    if (!entry) return wall;
    const { type, double, stuck, open, locked, key } = entry;
    const keys = keysOf(key).flatMap((id) => keyed.get(id) ?? []);
    const ref = refs.get(type ?? "");
    const shut = locked || stuck ? STATES.locked : 0;
    return { ...wall, held: { ds: open ? STATES.open : shut, state: { ...(ref && { type: ref }), ...(double && { double }), ...(stuck && { stuck }), ...(keys.length && { keys }) } } };
  });
}
