// @ts-check
/**
 * The colours of a drawn map's Regions: two that touch never share one, so a room is told from the next at a glance.
 * Pure over an extraction's page points, so the import, the compiler's check and a picture of the map all read one answer.
 */

/** The colours a Region is given, each far from every other: the first five carry most maps, the rest stand by. */
const REGION_COLORS = Object.freeze(["#1f5fd6", "#ffd500", "#e0202b", "#17a03b", "#a020c8", "#ff8a00", "#00c2d1", "#7a4a1e"]);

/** How many of them a map draws on before it needs the rest. */
const FIRST = 5;

/** How far apart two outlines may stand and still read as neighbours: in grid cells (a wall, or the doorway between), or on a map with no grid as a share of its width. */
const NEAR_CELLS = 1.5;
const NEAR_SHARE = 0.02;

/** The part of that within which two outlines border: no more than a wall's thickness lies between their sides. */
const BORDER = 0.33;

/** How far apart two neighbours' colours must be, on `farApart`'s scale of 0 to 765. */
const CLEAR = 200;

/** @typedef {{rings: number[][], floor: number, color?: string}} Area  One Region's outlines on one storey, with the colour its row states. */
/** @typedef {{outline?: number[] | number[][], holes?: number[][], storey?: number, color?: string, id?: string, place?: string}} Row */
/** @typedef {{crop: {w: number}, grid?: {box?: {w: number}} | null, districts?: Row[], places?: Row[]}} Drawn */

/**
 * The squared distance from a point to a segment.
 * @param {number} x
 * @param {number} y
 * @param {number[]} s `[x1, y1, x2, y2]`
 */
function toSegment(x, y, [x1 = 0, y1 = 0, x2 = 0, y2 = 0]) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
  return (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2;
}

/** @type {(ring: number[]) => number[][]} A ring's sides, the closing one included. */
const sidesOf = (ring) => ring.flatMap((x, k) => (k % 2 ? [] : [[x, ring[k + 1] ?? 0, ring[(k + 2) % ring.length] ?? 0, ring[(k + 2 + 1) % ring.length] ?? 0]]));

/** @type {(area: Area) => number[]} The box round an area: left, top, right, bottom. */
function boxOf({ rings }) {
  const xs = rings.flatMap((ring) => ring.filter((_, k) => k % 2 === 0));
  const ys = rings.flatMap((ring) => ring.filter((_, k) => k % 2 === 1));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

/** @type {(sides: number[][]) => number[][]} The points a set of sides turns at. */
const cornersOf = (sides) => sides.map(([x = 0, y = 0]) => [x, y]);

/** @type {(step: number) => (sides: number[][]) => number[][]} Points along each side, `step` apart and clear of its ends, or its middle where it is short. */
const alongBy = (step) => (sides) => sides.flatMap(([x1 = 0, y1 = 0, x2 = 0, y2 = 0]) => {
  const n = Math.max(2, Math.floor(Math.hypot(x2 - x1, y2 - y1) / step));
  return Array.from({ length: n - 1 }, (_, k) => [x1 + ((x2 - x1) * (k + 1)) / n, y1 + ((y2 - y1) * (k + 1)) / n]);
});

/** @type {(points: number[][], others: number[][], near: number) => boolean} Whether one of the points stands within reach of a side. */
const reaches = (points, others, near) => points.some(([x = 0, y = 0]) => others.some((side) => toSegment(x, y, side) <= near * near));

/**
 * Whether two areas stand within `near` of one another on one storey, asked at `pointsOf` each one's sides.
 * @param {Area} a
 * @param {Area} b
 * @param {number} near
 * @param {(sides: number[][]) => number[][]} pointsOf
 */
function touching(a, b, near, pointsOf) {
  const [l = 0, t = 0, r = 0, u = 0] = boxOf(a);
  const [l2 = 0, t2 = 0, r2 = 0, u2 = 0] = boxOf(b);
  if (a.floor !== b.floor || l > r2 + near || l2 > r + near || t > u2 + near || t2 > u + near) return false;
  const [one, two] = [a.rings.flatMap(sidesOf), b.rings.flatMap(sidesOf)];
  return reaches(pointsOf(one), two, near) || reaches(pointsOf(two), one, near);
}

/** A colour's three channels as `#rrggbb` writes them: where each starts and how much an eye makes of it. */
const CHANNELS = Object.freeze([{ at: 1, weight: 3 }, { at: 3, weight: 4 }, { at: 5, weight: 2 }]);
const HEX = 16;

/** @type {(color: string, at: number) => number} One channel of a colour. */
const channel = (color, at) => Number.parseInt(color.slice(at, at + 2), HEX);

/** @type {(a: string, b: string) => number} How unlike two `#rrggbb` colours look. */
const farApart = (a, b) => Math.sqrt(CHANNELS.reduce((sum, { at, weight }) => sum + weight * (channel(a, at) - channel(b, at)) ** 2, 0));

/**
 * Each area's neighbours, by index.
 * @param {Area[]} areas
 * @param {number} near
 * @param {(sides: number[][]) => number[][]} [pointsOf]
 */
const neighboursOf = (areas, near, pointsOf = cornersOf) => areas.map((a, i) => areas.flatMap((b, j) => (i !== j && touching(a, b, near, pointsOf) ? [j] : [])));

/**
 * A colour for each area: its row's own where it states one, else one no bordering area wears, of those the one the
 * fewest areas at its corners wear, then the fewest near it, then the least used. The area with the fewest choices left is coloured first.
 * @param {Area[]} areas
 * @param {number[][]} beside those it borders
 * @param {number[][]} corners those it meets at a corner as well
 * @param {number[][]} around those it stands near
 * @returns {string[]}
 */
function paint(areas, beside, corners, around) {
  const worn = areas.map((area) => area.color ?? "");
  /** @type {(i: number) => string[]} */
  const near = (i) => [...new Set((beside[i] ?? []).map((j) => worn[j] ?? "").filter(Boolean))];
  /** @type {(color: string) => number} */
  const used = (color) => worn.filter((held) => held === color).length;
  for (;;) {
    const [next] = worn.flatMap((color, i) => (color ? [] : [i])).sort((a, b) => near(b).length - near(a).length || (beside[b]?.length ?? 0) - (beside[a]?.length ?? 0) || a - b);
    if (next === undefined) return worn;
    const clear = REGION_COLORS.filter((color) => near(next).every((held) => farApart(color, held) >= CLEAR));
    /** @type {(others: number[][], color: string) => number} */
    const alikeIn = (others, color) => (others[next] ?? []).filter((j) => worn[j] && farApart(worn[j] ?? "", color) < CLEAR).length;
    /** @type {(color: string) => number} */
    const spare = (color) => Number(REGION_COLORS.indexOf(color) >= FIRST);
    const [best] = clear.toSorted((a, b) => alikeIn(corners, a) - alikeIn(corners, b) || alikeIn(around, a) - alikeIn(around, b) || spare(a) - spare(b) || used(a) - used(b));
    worn[next] = best ?? REGION_COLORS[0] ?? "";
  }
}

/**
 * The colours of a map's Regions.
 * @param {unknown} extraction a map's extraction, with its `districts` and `places`
 * @returns {{of: (row: unknown) => string|null, clashes: string[]}} `of` answers a row's colour, null for a row that draws no Region;
 *   `clashes` names each two bordering areas whose colours are not clearly apart (two that the print itself colours, only where they match)
 */
export function regionColors(extraction) {
  const { crop, grid, districts = [], places = [] } = /** @type {Drawn} */ (extraction);
  const near = grid?.box ? grid.box.w * NEAR_CELLS : crop.w * NEAR_SHARE;
  const areas = [...districts, ...places].flatMap((row) => {
    const { outline, holes = [], storey = 0, color, id, place } = row;
    if (!outline?.length) return [];
    // A room cut out of another borders it along the hole.
    const rings = [.../** @type {number[][]} */ (Array.isArray(outline[0]) ? outline : [outline]), ...holes];
    return [{ row, name: id ?? place ?? "", rings, floor: storey, ...(color && { color }) }];
  });
  const beside = neighboursOf(areas, near * BORDER, alongBy(near * BORDER));
  const worn = paint(areas, beside, neighboursOf(areas, near * BORDER), neighboursOf(areas, near));
  /** @type {(i: number, j: number) => boolean} */
  const alike = (i, j) => farApart(worn[i] ?? "", worn[j] ?? "") < (areas[i]?.color && areas[j]?.color ? 1 : CLEAR);
  const clashes = areas.flatMap(({ name }, i) => (beside[i] ?? []).filter((j) => j > i && alike(i, j)).map((j) => `${name} and ${areas[j]?.name ?? ""} touch and their colours are not clearly apart`));
  const byRow = new Map(areas.map(({ row }, i) => [/** @type {unknown} */ (row), worn[i] ?? null]));
  return { of: (row) => byRow.get(row) ?? null, clashes };
}
