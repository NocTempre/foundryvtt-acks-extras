// @ts-check
/**
 * One plan's walls out of its sections' own: each section's traced walls are laid on the plan by the two grids, and
 * stand on the storeys the plan's `walls` block writes down. Nothing about a storey is worked out here.
 */
import { cropsOf, inCrop, pointInRing } from "./wall-storeys.mjs";

/** @typedef {[number, number]} Point */
/** @typedef {{c: number[], door: number, storey?: number, terrain?: true, invisible?: true, held?: unknown}} Wall a traced wall in page points */
/** @typedef {{scene: string, on: Point, storeys: number[]}} Part a section: where its grid's centre lies on the plan, and the plan's storey of each of its own */
/** @typedef {{within: number[], storeys: number[], of?: string, from?: number}} Area a ring of the plan and the storeys its walls stand on, none to leave them out; `of` one section, `from` one of its own storeys */
/** @typedef {{line: number[], storey: number, is: string}} Line a wall drawn on the plan itself */
/** @typedef {{mode: "joined", parts: Part[], areas?: Area[], lines?: Line[], note?: string}} Joined */

/** Foundry's door type for each kind of line a plan may draw. */
const LINE_DOORS = Object.freeze(/** @type {Record<string, number>} */ ({ wall: 0, door: 1, secret: 2 }));
/** The shortest piece kept of a wall cut at a ring, in page points. */
const LEAST_PIECE = 0.05;
/** The numbers a line is drawn with: two ends. */
const LINE = 4;
/** The fewest numbers a ring is drawn with: three corners. */
const SMALLEST_RING = 6;

/**
 * Whether a `walls` block joins other maps' walls and traces no page.
 * @param {unknown} walls
 * @returns {walls is Joined}
 */
export function isJoined(walls) {
  return /** @type {Joined|undefined} */ (walls)?.mode === "joined";
}

/** @type {(walls: unknown) => boolean} Whether a map has walls read off its own page. */
export const isTraced = (walls) => Boolean(walls) && !isJoined(walls);

/**
 * The parts of joined plans that name no traced map, or not each of its storeys.
 * @param {unknown} rows every register row, by id
 * @returns {{id: string, part: string}[]}
 */
export function lostParts(rows) {
  const maps = /** @type {Map<string, {scene?: {walls?: unknown, levels?: unknown[]}}>} */ (rows);
  return [...maps].flatMap(([id, { scene }]) => (isJoined(scene?.walls) ? scene.walls.parts : []).filter((part) => {
    const { walls, levels = [] } = maps.get(part.scene)?.scene ?? {};
    return !isTraced(walls) || levels.length + 1 !== part.storeys.length;
  }).map((part) => ({ id, part: part.scene })));
}

/**
 * The shares of a wall at which it crosses a ring.
 * @param {number[]} c
 * @param {number[]} ring
 * @returns {number[]}
 */
function crossings([ax = 0, ay = 0, bx = 0, by = 0], ring) {
  const [dx, dy] = [bx - ax, by - ay];
  return ring.flatMap((x, i) => {
    if (i % 2) return [];
    const [y = 0, u = 0, v = 0] = [...ring, ...ring].slice(i + 1);
    const den = dx * (v - y) - dy * (u - x);
    const t = ((x - ax) * (v - y) - (y - ay) * (u - x)) / den;
    const s = ((x - ax) * dy - (y - ay) * dx) / den;
    return den && t > 0 && t < 1 && s >= 0 && s <= 1 ? [t] : [];
  });
}

/**
 * A section's wall on the storeys written for it: cut where it crosses an area, a door whole by its middle, and one wall
 * for each storey it stands on.
 * @param {Wall} wall on the plan
 * @param {Area[]} areas that may hold it, a later one over an earlier
 * @param {number[]} storeys where no area holds it
 * @returns {Wall[]}
 */
function standing(wall, areas, storeys) {
  const { c, door } = wall;
  const [ax = 0, ay = 0, bx = 0, by = 0] = c;
  const cuts = door ? [0, 1] : [0, ...areas.flatMap(({ within }) => crossings(c, within)).sort((a, b) => a - b), 1];
  /** @type {(t: number) => Point} */
  const at = (t) => [ax + t * (bx - ax), ay + t * (by - ay)];
  /** @type {{from: number, to: number, on: number[]}[]} */
  const pieces = [];
  cuts.slice(1).forEach((to, i) => {
    const from = cuts[i] ?? 0;
    const [x, y] = at((from + to) / 2);
    const on = areas.findLast(({ within }) => pointInRing(x, y, within))?.storeys ?? storeys;
    const last = pieces.at(-1);
    if (last?.on.join() === on.join()) last.to = to;
    else pieces.push({ from, to, on });
  });
  const long = Math.hypot(bx - ax, by - ay);
  return pieces.filter(({ from, to }) => (to - from) * long >= LEAST_PIECE).flatMap(({ from, to, on }) =>
    on.map((storey) => ({ ...wall, c: [...at(from), ...at(to)], storey })));
}

/**
 * A plan's walls joined out of its sections'.
 * @param {Joined} joined the plan's `walls` block
 * @param {(part: Part) => {walls: Wall[], toPlan: (p: Point) => number[]}} sectionOf a section's own walls, and how a point of its page lies on the plan's
 * @returns {Wall[]} in the plan's page points, each on one storey
 */
export function joinWalls({ parts, areas = [], lines = [] }, sectionOf) {
  const laid = parts.flatMap((part) => {
    const { walls, toPlan } = sectionOf(part);
    return walls.flatMap((wall) => {
      const own = wall.storey ?? 0;
      const [ax = 0, ay = 0, bx = 0, by = 0] = wall.c;
      const near = areas.filter(({ of, from }) => (of === undefined || of === part.scene) && (from === undefined || from === own));
      return standing({ ...wall, c: [...toPlan([ax, ay]), ...toPlan([bx, by])] }, near, [part.storeys[own] ?? 0]);
    });
  });
  return [...laid, ...lines.map(({ line, storey, is }) => ({ c: [...line], door: LINE_DOORS[is] ?? 0, storey }))];
}

/**
 * @param {unknown} list
 * @param {number} least
 * @returns {list is number[]}
 */
function isPoints(list, least) {
  return Array.isArray(list) && list.length >= least && list.length % 2 === 0 && list.every((n) => Number.isFinite(n));
}

/** @type {(value: object, keys: string[], where: string) => string[]} */
const strange = (value, keys, where) => Object.keys(value).filter((key) => !keys.includes(key)).map((key) => `${where} has an unknown key "${key}"`);

/**
 * What is wrong with a plan's `joined` walls, read against the plan alone.
 * @param {Joined} joined
 * @param {unknown} plan the extraction that carries it
 * @returns {string[]}
 */
export function joinedProblems(joined, plan) {
  const crops = cropsOf(plan);
  /** @type {(n: unknown) => boolean} */
  const isStorey = (n) => Number.isInteger(n) && Number(n) >= 0 && Number(n) < crops.length;
  /** @type {(points: number[]) => boolean} */
  const onPlan = (points) => points.every((x, i) => i % 2 || (crops[0] && inCrop([x, points[i + 1] ?? 0], crops[0])));
  const { parts, areas = [], lines = [] } = joined;
  if (!Array.isArray(parts) || !parts.length || !Array.isArray(areas) || !Array.isArray(lines)) return ["joined walls are {parts, areas?, lines?}, each a list"];
  const names = new Set(parts.map(({ scene }) => scene));
  const out = [...strange(joined, ["mode", "parts", "areas", "lines", "note"], "walls")];
  if (names.size !== parts.length) out.push("walls.parts names one map twice");
  parts.forEach((part, i) => {
    out.push(...strange(part, ["scene", "on", "storeys"], `walls.parts[${i}]`));
    if (typeof part.scene !== "string" || !isPoints(part.on, 2) || !Array.isArray(part.storeys) || !part.storeys.length || !part.storeys.every(isStorey)) out.push(`walls.parts[${i}] is {scene, on: [x, y], storeys: [the plan's storey of each of its own]}`);
  });
  areas.forEach((area, i) => {
    out.push(...strange(area, ["within", "storeys", "of", "from"], `walls.areas[${i}]`));
    if (!isPoints(area.within, SMALLEST_RING) || !Array.isArray(area.storeys) || !area.storeys.every(isStorey)) out.push(`walls.areas[${i}] is {within: [x, y, x, y, x, y, ...], storeys: [...]}`);
    if (area.of !== undefined && !names.has(area.of)) out.push(`walls.areas[${i}].of is no part of this plan`);
  });
  lines.forEach((line, i) => {
    out.push(...strange(line, ["line", "storey", "is"], `walls.lines[${i}]`));
    if (!isPoints(line.line, LINE) || line.line.length !== LINE || !onPlan(line.line) || !isStorey(line.storey) || !(line.is in LINE_DOORS)) out.push(`walls.lines[${i}] is {line: [x, y, x, y] on the plan, storey, is: ${Object.keys(LINE_DOORS).join(" or ")}}`);
  });
  return out;
}
