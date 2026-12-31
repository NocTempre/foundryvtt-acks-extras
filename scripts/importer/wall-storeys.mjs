// @ts-check
/** The storeys of one plan: which drawing each is read off, and what stands on each. */

/** @typedef {[number, number]} Point */
/** @typedef {{x: number, y: number, w: number, h: number}} Crop */
/** @typedef {{crop: Crop, levels?: (Corner|undefined)[]}} Plan */
/** @typedef {{x: number, y: number}} Corner */

/**
 * The crop of each storey above a plan's first, bottom up: `crop` moved to each corner `levels` lists.
 * @type {(plan: unknown) => Crop[]}
 */
export const storeyCrops = (plan) => {
  const { crop, levels } = /** @type {Plan} */ (plan ?? {});
  return Array.isArray(levels) ? levels.map((l) => ({ ...crop, x: l?.x ?? Number.NaN, y: l?.y ?? Number.NaN })) : [];
};

/**
 * The crop of every storey, the first first.
 * @type {(plan: unknown) => Crop[]}
 */
export const cropsOf = (plan) => [/** @type {Plan} */ (plan).crop, ...storeyCrops(plan)];

/**
 * Whether a page point lies in a crop, its edge included.
 * @type {(p: Point, c: Crop) => boolean}
 */
export const inCrop = ([x, y], c) => x >= c.x && y >= c.y && x <= c.x + c.w && y <= c.y + c.h;

/**
 * Whether a point lies inside a flat `[x, y, ...]` ring, even-odd.
 * @param {number} x
 * @param {number} y
 * @param {number[]|null|undefined} ring
 * @returns {boolean}
 */
export function pointInRing(x, y, ring) {
  let inside = false;
  const list = ring ?? [];
  const n = Math.floor(list.length / 2);
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi = 0, yi = 0] = list.slice(i * 2, i * 2 + 2);
    const [xj = 0, yj = 0] = list.slice(j * 2, j * 2 + 2);
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Whether two storeys are read off one drawing: a passage that runs under a room drawn over it.
 * @type {(a: Crop, b: Crop) => boolean}
 */
const sameCorner = (a, b) => a.x === b.x && a.y === b.y;

/**
 * How many drawings a plan's storeys are read off.
 * @type {(crops: Crop[]) => number}
 */
export const drawingsOf = (crops) => crops.filter((c, i) => crops.findIndex((d) => sameCorner(c, d)) === i).length;

/**
 * Whether any two storeys' drawings overlap without being one drawing.
 * @type {(crops: Crop[]) => boolean}
 */
export const drawingsOverlap = (crops) =>
  crops.some((a, i) => crops.some((b, j) => j > i && !sameCorner(a, b) && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h));

/**
 * What stands on a storey: the entries that name it, and of those that name none the ones its crop
 * holds whole; a place naming none stands on the first storey holding it.
 * @template {{storey?: number, at?: Point}} T
 * @param {T[]} list
 * @param {Crop[]} crops the storeys' crops, the first first
 * @param {number} storey
 * @param {((entry: T) => Point[])} [pointsOf] a correction's points; a place's own when absent
 * @returns {T[]}
 */
export function standingOn(list, crops, storey, pointsOf) {
  return list.filter((entry) => {
    if (entry.storey !== undefined && entry.storey !== storey) return false;
    const points = pointsOf?.(entry) ?? (entry.at ? [entry.at] : []);
    const holds = crops.flatMap((crop, n) => (points.length && points.every((p) => inCrop(p, crop)) ? [n] : []));
    return pointsOf || entry.storey !== undefined ? holds.includes(storey) : holds[0] === storey;
  });
}

/**
 * Whether any floor lies within `far` of a line's middle.
 * @type {(rock: Uint8Array, w: number, h: number, c: number[], far: number) => boolean}
 */
export function floorBy(rock, w, h, [ax = 0, ay = 0, bx = 0, by = 0], far) {
  const [cx, cy] = [(ax + bx) / 2, (ay + by) / 2];
  for (let y = Math.max(0, Math.floor(cy - far)); y <= Math.min(h - 1, cy + far); y++) {
    for (let x = Math.max(0, Math.floor(cx - far)); x <= Math.min(w - 1, cx + far); x++) if (!rock[y * w + x]) return true;
  }
  return false;
}

/**
 * Whether a storey is read off the first one's drawing, so its level shows the same picture.
 * @type {(plan: unknown, storey: number) => boolean}
 */
export const onFirstDrawing = (plan, storey) => {
  const { crop } = /** @type {Plan} */ (plan);
  return sameCorner(cropsOf(plan)[storey] ?? crop, crop);
};

/**
 * What is wrong with the storey a place or a correction names; empty where it names none.
 * @type {(entry: unknown, plan: unknown, where: string) => string[]}
 */
export function storeyProblems(entry, plan, where) {
  const { storey } = /** @type {{storey?: unknown}} */ (entry);
  const top = storeyCrops(plan).length;
  return storey === undefined || (Number.isInteger(storey) && Number(storey) >= 0 && Number(storey) <= top && top > 0) ? [] : [`${where}.storey must name a storey of this map, 0 the first`];
}
