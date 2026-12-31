/**
 * Walls read off a plan's own picture at import: the Foundry-free half.
 *
 * An extraction's `walls` block names a tracer `mode`, the gray `threshold` it cuts
 * at, and a short list of `corrections`. The lattice is the extraction's own
 * square `grid`, measured off the page like the rest of the extraction. The
 * importer renders the crop of the Judge's page to gray at `TRACE_PITCH`
 * pixels to the drawn cell and hands it here. What comes back is wall
 * segments in page points, which the scene carries through the same frame as
 * its picture. No traced geometry ships: a correction is an assertion about
 * one cell, one cell edge, one island, one drawn door, one box of terrain, one
 * drawn line, one painted cut, one floor a point names or one stretch of outline,
 * and the cap keeps them a small share of the plan.
 *
 * Four modes, for four ways a plan is drawn:
 * - `grid`: dark rock and light floor on the drawn squares. Each cell is
 *   classed by its floor share, walls run on the cell edges between floor and
 *   rock, and a one-cell throat is read for a door by the ink across it. A
 *   plan that draws a partition as a thick line between two floor cells states
 *   `partitions`, and an edge such a line lies on is a wall too, with a door
 *   drawn as a box along the line read the way a throat is.
 * - `contour`: the same rock and floor, with walls on the floor's own
 *   outline. This mode is for caves, which follow no lattice.
 * - `hatch`: rock drawn as hatching, strokes and wedges with paper between
 *   them, read as `contour` once the rock is closed across that paper. A
 *   contour or hatch block may also state `paper`, the gray at and above which
 *   a pixel is blank page and so rock, and `regions`, boxes that set the
 *   threshold, paper, ink or close within them. With `paper`, `ink` is the gray
 *   under which a drawn line is rock where floor lies on both its sides.
 * - `stroke`: dark wall strokes on a light floor, thinned to their centre
 *   lines, with each door drawn as a box across a wall read as a door and
 *   each window, a gap whose jambs splay, read as a wall that senses pass; a
 *   delve has no windows, so there the gap is a slip of the pen and is wall.
 *
 * A plan of storeys (`levels`) is traced storey by storey with one `walls`
 * block, each storey's walls carried into the first storey's crop and tagged
 * with its ordinal (`traceStoreys`). A storey on the crop's own corner is read
 * off the same drawing: its corrections and places name their `storey`.
 *
 * Whatever the mode, the walls then go through one pass (`wall-tidy.mjs`) that seals
 * their meetings and lays construction straight. `built` says how, for the plan and
 * within a region: `rough` as traced, `straight` as drawn, `square` on the page's
 * axes, `grid` on the drawn grid.
 *
 * Every size below is a share of the drawn cell, so a trace reads the same
 * plan the same way at any render scale.
 */

import { dashedLines } from "./wall-dashes.mjs";
import { cropsOf, drawingsOf, drawingsOverlap, floorBy, inCrop, standingOn, storeyCrops, storeyProblems } from "./wall-storeys.mjs";
import { clearMarks, cutPaper, openDoors, pixel, pointDoors } from "./wall-marks.mjs";
import { BUILT, tidyWalls } from "./wall-tidy.mjs";
import { isJoined, joinedProblems } from "./wall-join.mjs";
import { isIndoors } from "../lib/vocab.mjs";

export { storeyCrops } from "./wall-storeys.mjs";

/** @typedef {{c: number[], door: number, terrain?: boolean, invisible?: boolean}} TracedWall */
/** @typedef {{cols: number, rows: number, pitch: number, ox: number, oy: number, ppx: number, ppy: number, px: number, py: number, x0: number, y0: number, cellX: (i: number) => number, cellY: (j: number) => number}} Lattice the drawn cells, in render pixels */

/** The tracer modes an extraction's `walls.mode` may name. */
export const WALL_MODES = Object.freeze(["grid", "contour", "stroke", "hatch"]);

/** How many pixels one drawn cell spans in the gray render a trace reads. */
export const TRACE_PITCH = 50;

/**
 * Which tracer made a saved trace: bumped with any change to what the tracer
 * returns for the same render and extraction, or to the gray render it reads
 * (`extractPageGray`). It rides in `wallTraceInputs`, so a trace saved by
 * another tracer is not read and its map is traced live.
 */
export const WALL_TRACE_VERSION = 3;

/** A value as JSON with every object's keys in sorted order, so two spellings of one value are one string. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v ?? null)).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/**
 * Everything that decides an extraction's trace besides the page's own pixels, as
 * one string: the tracer's version and render pitch, the page and crop that are
 * rendered, the storeys' corners, the lattice, the `walls` block and, where that block
 * keeps the floor its places stand on, the places. A trace
 * saved with one string is read back only for an extraction that yields the same
 * string, and an extraction edited in any of these is traced again.
 */
export function wallTraceInputs(extraction) {
  return canonical({ tracer: WALL_TRACE_VERSION, pitch: TRACE_PITCH, page: extraction?.page, crop: extraction?.crop, levels: extraction?.levels, grid: extraction?.grid, walls: extraction?.walls, places: extraction?.walls?.floor === "places" ? extraction.places : undefined });
}

/**
 * The share of a plan's lattice cells its corrections may weigh before the
 * lint and the compiler warn: a soft limit, not a refusal.
 */
export const CORRECTION_SHARE = 0.1;

/** The share of a plan's lattice cells past which its corrections are refused. */
export const CORRECTION_CEILING = 0.2;

/** The largest gray render a trace accepts, in pixels; past this the box sums overflow. */
const MAX_TRACE_PIXELS = 16_000_000;

/**
 * How far `hatch` mode closes the rock, as a share of the cell: paper
 * narrower than twice this between two strokes of hatching is rock, and a
 * passage, a cell or more across, stays floor.
 */
const HATCH_CLOSE = 0.2;

/**
 * The largest rock `hatch` mode takes for a speck before it closes the rock,
 * as a share of a cell's area: a grid of small marks on a floor, such as
 * holes in it, would close into one block.
 */
const HATCH_SPECK = 0.05;

/**
 * The radius of stroke mode's opening, as a share of the cell, unless the
 * extraction states its own (`walls.opening`): a stroke thinner than about twice
 * this is no wall.
 */
const STROKE_OPENING = 0.03;

/** The widest opening an extraction may state, as a share of the cell. */
const MAX_OPENING = 0.1;

/**
 * What a `grid` extraction's `partitions` option reads when it states no figure,
 * each a share of the cell or of an edge:
 * - `thickness`: the least width of dark ink across a lattice edge, below which
 *   a stroke is the drawn thin grid line;
 * - `coverage`: the least share of the edge's length that ink of that width must
 *   lie along for the edge to be a wall;
 * - `band`: how far either side of the edge's line the ink may sit;
 * - `stub`: the least share of the first and of the last tenth of a cell's
 *   length that ink must lie along, on an edge short of `coverage`, for a drawn
 *   door's box to be looked for in it.
 * A figure is a drawing's geometry, not a printed value. An extraction may also give
 * `within`, a rect of page points outside which no edge is read.
 */
export const PARTITION_DEFAULTS = Object.freeze({ thickness: 0.08, coverage: 0.4, band: 0.2, stub: 0.2 });

/** What a correction may assert of a cell, of a cell edge, and of an island, per mode. */
const CELL_STATES = Object.freeze({
  grid: ["floor", "solid", "door", "secret", "open"],
  contour: ["floor", "solid", "door", "secret", "open"],
  hatch: ["floor", "solid", "door", "secret", "open"],
  stroke: ["open", "door", "secret"],
});
const EDGE_STATES = Object.freeze(["wall", "door", "secret", "open"]);
const EDGE_SIDES = Object.freeze(["n", "w"]);

/**
 * What a box may assert: walls on the four lattice lines it names, of a kind
 * a token cannot cross and a sense passes one of, such as a raised structure
 * in a room.
 * A box weighs `BOX_WEIGHT` against the cap, one for each side.
 */
const BOX_STATES = Object.freeze(["terrain"]);
const BOX_WEIGHT = 4;

/**
 * What a rect may assert: the same four sides as a box, on a box drawn
 * between two page points and turned about its centre, for a raised
 * structure that stands off the lattice. A rect weighs `BOX_WEIGHT`.
 */
const RECT_STATES = BOX_STATES;

/**
 * What a line may assert, in any mode: a wall, a door or secret door, or a
 * wall that blocks movement and passes senses, as `terrain` (only the second
 * such wall a sense crosses stops it) or `invisible` (no sense is stopped).
 * A line runs between two page points off the lattice, for a door drawn
 * aslant or a drawn edge no cell or edge names.
 */
const LINE_STATES = Object.freeze(["wall", "door", "secret", "terrain", "invisible"]);

/**
 * What a point correction may drop, per mode. Contour and stroke read drawn
 * doors as free segments off the lattice, where a cell asserted open would
 * cut the walls beside one too, so they drop a door by its point. Stroke
 * drops a window by its point too, which leaves its gap as drawn. Hatch
 * drops a wall by its point: the ground behind a way out ends in one, where
 * the drawing stops.
 */
const AT_DROPS = Object.freeze({
  grid: ["island"],
  contour: ["island", "door"],
  hatch: ["island", "door", "wall"],
  stroke: ["island", "door", "window"],
});

/**
 * The modes that take a `paint`: those that trace a mask of rock or ink, where a
 * line drawn into the mask is read like any other pixel. A grid trace reads each
 * cell's floor share, which a line a few pixels wide does not move.
 */
const PAINT_MODES = Object.freeze(["contour", "hatch", "stroke"]);

/** The modes that take a `fill` point: those whose floor is a mask of components a point can name. */
const FILL_MODES = Object.freeze(["contour", "hatch"]);

/** What a point may say of the door drawn at it, whose place and width are read off the plan. */
const DOOR_STATES = Object.freeze(["door", "secret"]);

/** What a point may say of what is drawn at it: a door, or a line of dashes that is a wall (`dashedLines`). */
const POINT_STATES = Object.freeze([...DOOR_STATES, "dashes"]);

/** How far from a line's middle its floor may lie, as a share of the cell. */
const LINE_FLOOR = 0.5;

/** The width a dashed line is laid at, as a share of the cell. */
const DASH_WALL = 0.12;

/**
 * What an `along` may restate a stretch of the traced outline as: a wall that blocks movement and
 * passes every sense (`invisible`), such as a drop.
 */
const ALONG_STATES = Object.freeze(["invisible"]);

/**
 * What a shift region may set besides its `within` box: the gray `threshold`; the `paper` level at
 * and above which a pixel is blank page, not floor (256 reads none so); the `ink` level below which
 * a pixel is rock however light its neighbours (0 reads none so); the `close`, a share of the cell; and
 * how the plan is `built` there, the one setting every mode takes.
 */
const MASK_KEYS = Object.freeze(["threshold", "paper", "ink", "close"]);
const ZONE_KEYS = Object.freeze({ grid: ["built"], stroke: ["built"], contour: [...MASK_KEYS, "built"], hatch: [...MASK_KEYS, "built"] });

/** How each mode's plans are built where a block does not say: walls on cell edges and caves need no laying, building plans stand square. */
const MODE_BUILT = Object.freeze({ grid: "rough", contour: "rough", hatch: "square", stroke: "square" });

/** The most shift regions a `walls` block may state. */
const MAX_REGIONS = 8;

/**
 * What is wrong with a `walls` block's `ink`, which reads drawn lines against its `paper`.
 * @type {(walls: unknown, keys: unknown) => string[]}
 */
function inkProblems(walls, keys) {
  const { ink, paper } = /** @type {{ink?: unknown, paper?: unknown}} */ (walls);
  const reads = Array.isArray(keys) && keys.includes("ink") && paper !== undefined && isInt(ink) && Number(ink) >= 1 && Number(ink) <= 255;
  return ink === undefined || reads ? [] : ["walls.ink must be a whole gray level from 1 to 255, beside walls.paper"];
}

/** Everything wrong with a `walls` block's `paper` and `regions`. */
function zoneProblems(walls, extraction) {
  const out = [];
  const keys = ZONE_KEYS[walls.mode];
  const level = (v) => isInt(v) && v >= 1 && v <= 255;
  if (walls.paper !== undefined) {
    if (!keys?.includes("paper")) out.push(`walls.paper applies in contour and hatch mode only`);
    else if (!level(walls.paper)) out.push("walls.paper must be a whole gray level from 1 to 255");
  }
  out.push(...inkProblems(walls, keys));
  if (walls.built !== undefined && !BUILT.includes(walls.built)) out.push(`walls.built must be ${BUILT.join(", ")}`);
  if (walls.floor !== undefined) {
    if (walls.floor !== "places") out.push('walls.floor must be "places"');
    else if (!FILL_MODES.includes(walls.mode)) out.push(`walls.floor applies in ${FILL_MODES.join(", ")} mode only`);
    else if (!extraction?.places?.length) out.push('walls.floor "places" needs the scene\'s places');
  }
  if (walls.regions === undefined) return out;
  if (!keys) return [...out, `walls.regions apply in ${Object.keys(ZONE_KEYS).join(", ")} mode only`];
  if (!Array.isArray(walls.regions) || walls.regions.length > MAX_REGIONS) return [...out, `walls.regions must be a list of at most ${MAX_REGIONS}`];
  const crop = extraction?.crop;
  walls.regions.forEach((z, i) => {
    const where = `walls.regions[${i}]`;
    if (!z || typeof z !== "object" || Array.isArray(z)) return void out.push(`${where} must be an object`);
    const b = z.within;
    if (!Array.isArray(b) || b.length !== 4 || !b.every(isNum) || !(b[2] > b[0] && b[3] > b[1])) out.push(`${where}.within must be [x, y, x, y] from a top-left corner to a bottom-right`);
    else if (crop && !(inCrop([b[0], b[1]], crop) && inCrop([b[2], b[3]], crop))) out.push(`${where}.within has a corner outside the crop`);
    const set = Object.keys(z).filter((k) => k !== "within");
    if (!set.length) out.push(`${where} sets nothing`);
    for (const k of set) {
      if (!keys.includes(k)) out.push(`${where} has a key "${k}" that ${walls.mode} mode does not take`);
      else if (k === "built") { if (!BUILT.includes(z[k])) out.push(`${where}.built must be ${BUILT.join(", ")}`); } else if (k === "threshold" || k === "paper" || k === "ink") { if (!level(z[k]) && !(k === "paper" && z[k] === 256) && !(k === "ink" && z[k] === 0)) out.push(`${where}.${k} must be a whole gray level from 1 to 255, or 256 for paper read as floor`); } else if (!isNum(z[k]) || z[k] < 0 || z[k] > 0.5) out.push(`${where}.${k} must be a share of the cell from 0 to 0.5`);
    }
  });
  return out;
}

/**
 * The settings each render pixel is traced with: `at[0]` the block's own, `at[k]` region k's laid
 * over them, and `map` each pixel's index, the last region holding it winning. Null when the block
 * states no `paper` and no region that shifts the mask, so such a block is traced with one setting for the whole crop.
 */
function readZones(walls, crop, scale, w, h, base) {
  const shifts = (walls.regions ?? []).filter((z) => MASK_KEYS.some((k) => z[k] !== undefined));
  if (walls.paper === undefined && !shifts.length) return null;
  const at = [{ ...base, threshold: walls.threshold, paper: walls.paper ?? 256, ink: walls.ink ?? 0 }];
  const map = new Uint8Array(w * h);
  for (const z of shifts) {
    const k = at.push({ ...at[0], ...Object.fromEntries(Object.entries(z).filter(([key]) => key !== "within")) }) - 1;
    const x0 = Math.max(0, Math.round((z.within[0] - crop.x) * scale));
    const x1 = Math.min(w, Math.round((z.within[2] - crop.x) * scale));
    const y0 = Math.max(0, Math.round((z.within[1] - crop.y) * scale));
    const y1 = Math.min(h, Math.round((z.within[3] - crop.y) * scale));
    for (let y = y0; y < y1; y++) map.fill(k, y * w + x0, y * w + x1);
  }
  return { at, map };
}

/** How the plan is built at a render pixel: the last region that says and holds it, else the block, else its mode. */
function readBuilt(walls, crop, scale) {
  const whole = walls.built ?? MODE_BUILT[walls.mode];
  const parts = (walls.regions ?? []).filter((z) => z.built !== undefined).reverse();
  return (x, y) => parts.find(({ within: [x0, y0, x1, y1] }) => inCrop([crop.x + x / scale, crop.y + y / scale], { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }))?.built ?? whole;
}

/** A mask worked once for each distinct value `pick` takes among the zones, each pixel taken from its own zone's. */
function perZone(zone, mask, pick, work) {
  const values = [...new Set(zone.at.map(pick))];
  if (values.length === 1) return work(mask, values[0]);
  const done = new Map(values.map((v) => [v, work(Uint8Array.from(mask), v)]));
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < out.length; i++) out[i] = done.get(pick(zone.at[zone.map[i]]))[i];
  return out;
}

/** Core's `WALL_DOOR_TYPES`, spelled out because this file loads without Foundry. */
const DOOR = Object.freeze({ none: 0, door: 1, secret: 2 });

/** What a grid-mode cell edge holds. */
const EDGE = Object.freeze({ open: 0, wall: 1, door: 2, secret: 3, terrain: 4 });

/** A pixel darker than this is ink: a label's ring, a door's outline, a symbol. */
const INK = 128;

/** A pixel at least this light is the paper inside a door drawn across a rock band. */
const PAPER = 160;

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isInt = (v) => Number.isInteger(v);

/**
 * The lattice an extraction's walls are traced and corrected on, in page points:
 * the first grid line at or inside the crop's top-left corner (`x0`, `y0`),
 * the drawn cell's width and height (`px`, `py`), and how many WHOLE cells the
 * crop spans each way. Cell `[0, 0]` is the whole cell at that corner; a
 * partial cell along the crop's edge is no cell. Null without a square grid.
 * @returns {{x0: number, y0: number, px: number, py: number, cols: number, rows: number}|null}
 */
export function wallLattice(extraction) {
  const grid = extraction?.grid;
  const crop = extraction?.crop;
  const px = Number(grid?.box?.w);
  const py = Number(grid?.box?.h);
  const c = grid?.centre;
  if (grid?.family !== "square" || !(px > 0) || !(py > 0) || !Array.isArray(c) || !c.every(isNum) || !crop) return null;
  const firstLine = (centre, pitch, from) => {
    const line = centre - pitch / 2;
    return line + Math.ceil((from - line) / pitch - 1e-9) * pitch;
  };
  const x0 = firstLine(c[0], px, crop.x);
  const y0 = firstLine(c[1], py, crop.y);
  const cols = Math.max(0, Math.floor((crop.x + crop.w - x0) / px + 1e-9));
  const rows = Math.max(0, Math.floor((crop.y + crop.h - y0) / py + 1e-9));
  return { x0, y0, px, py, cols, rows };
}

const cellsOf = (lattice) => (lattice?.cols ?? 0) * (lattice?.rows ?? 0);

/** How many corrections a lattice's budget holds: `CORRECTION_SHARE` of its cells on each of `storeys`, rounded down. */
export const correctionBudget = (lattice, storeys = 1) => Math.floor(CORRECTION_SHARE * cellsOf(lattice) * storeys);

/** How many corrections a lattice allows: `CORRECTION_CEILING` of its cells on each of `storeys`, rounded down. */
export const correctionCap = (lattice, storeys = 1) => Math.floor(CORRECTION_CEILING * cellsOf(lattice) * storeys);

/**
 * What corrections weigh against the budget and the cap: one each, a box or a
 * rect `BOX_WEIGHT`, and a point nothing, because a point draws no geometry.
 */
const correctionWeight = (list) => list.reduce((n, k) => n + (k?.at !== undefined ? 0 : k?.box !== undefined || k?.rect !== undefined ? BOX_WEIGHT : 1), 0);

/**
 * A rect's four corners in page points, clockwise from its first: the box
 * between `[x0, y0]` and `[x1, y1]`, turned `turn` degrees clockwise on the
 * page about its centre.
 */
function rectCorners([x0, y0, x1, y1, turn = 0]) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const a = (turn * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos]);
}

/** One correction's identity, so a cell, an edge, an island, a box, a line or a paint is asserted once. */
const correctionKey = (k) => (k.cell ? `cell:${k.cell.join(",")}` : k.edge ? `edge:${k.edge.join(",")}` : k.box ? `box:${k.box.join(",")}`
  : k.rect ? `rect:${k.rect.join(",")}` : k.along ? `along:${k.along.join(",")}` : k.line ? `line:${k.line.join(",")}` : k.paint ? `paint:${k.paint.join(",")}` : `${k.fill ? "fill" : "at"}:${(k.at ?? []).join(",")}`);

/** What a correction's lattice phrase reads in a sentence: the cells it spans on how many storeys. */
const latticeText = (lattice, storeys) => `${storeys > 1 ? `${storeys} storeys of ` : ""}${lattice.cols}x${lattice.rows} cells`;

/** The page points a correction stands on: an `at`'s point, a line's two ends, a rect's corners, a paint's points; none for a lattice form. */
const correctionPoints = (k) => (k.along ? [k.along.slice(0, 2), k.along.slice(2, 4)] : k.paint ? Array.from({ length: k.paint.length >> 1 }, (_, i) => [k.paint[2 * i], k.paint[2 * i + 1]]) : k.at ? [k.at] : k.line ? [k.line.slice(0, 2), k.line.slice(2, 4)] : k.rect ? rectCorners(k.rect) : []);

/**
 * Everything wrong with an extraction's `walls` block, as sentences prefixed
 * `walls`; empty when it holds together. The extraction must carry a square grid,
 * because the corrections are read on its lattice. Corrections are checked
 * against that lattice and the cap, so a row whose corrections weigh more
 * than `CORRECTION_CEILING` of its cells is refused wherever `extractionProblems`
 * runs; `joined` walls trace no page and are held to `joinedProblems`; each correction weighs one, a box `BOX_WEIGHT`, a point nothing. A row past the
 * budget but within the cap holds here and is named by `wallsWarnings`.
 *
 * On a plan of storeys the cap counts every storey's cells, and a correction
 * is placed by its page points in the one storey whose crop holds it: a cell,
 * an edge or a box names a lattice square every storey shares, so it is
 * refused there, as are storeys whose crops overlap.
 */
export function wallsProblems(walls, extraction) {
  if (!walls || typeof walls !== "object" || Array.isArray(walls)) return ["walls must be an object"];
  if (isJoined(walls)) return joinedProblems(walls, extraction);
  const out = [];
  for (const k of Object.keys(walls)) if (!["mode", "threshold", "opening", "partitions", "corrections", "note", "paper", "ink", "regions", "built", "floor"].includes(k)) out.push(`walls has an unknown key "${k}"`);
  if (!WALL_MODES.includes(walls.mode)) out.push(`walls.mode must be ${WALL_MODES.join(", ")}`);
  if (!isInt(walls.threshold) || walls.threshold < 1 || walls.threshold > 254) out.push("walls.threshold must be a whole gray level from 1 to 254");
  if (walls.opening !== undefined) {
    if (walls.mode !== "stroke") out.push("walls.opening applies in stroke mode only");
    else if (!isNum(walls.opening) || walls.opening <= 0 || walls.opening > MAX_OPENING) out.push(`walls.opening must be a share of the cell above 0 and at most ${MAX_OPENING}`);
  }
  if (walls.partitions !== undefined) {
    const p = walls.partitions;
    if (walls.mode !== "grid") out.push("walls.partitions applies in grid mode only");
    else if (p !== true && (!p || typeof p !== "object" || Array.isArray(p))) out.push("walls.partitions must be true or an object of thickness, coverage, band, stub and within");
    else if (p !== true) {
      for (const [k, v] of Object.entries(p)) {
        if (k === "within") {
          if (!Array.isArray(v) || v.length !== 4 || !v.every(isNum) || !(v[2] > v[0] && v[3] > v[1])) out.push("walls.partitions.within must be [x, y, x, y] from a top-left corner to a bottom-right");
        } else if (!(k in PARTITION_DEFAULTS)) out.push(`walls.partitions has an unknown key "${k}"`);
        else if (!isNum(v) || v <= 0 || v > 1) out.push(`walls.partitions.${k} must be a share above 0 and at most 1`);
      }
    }
  }
  out.push(...zoneProblems(walls, extraction));
  const lattice = wallLattice(extraction);
  if (!lattice) return [...out, "walls need a square grid to trace on"];
  if (!lattice.cols || !lattice.rows) return [...out, "walls: the crop spans no whole cell of the grid"];
  const list = walls.corrections ?? [];
  if (!Array.isArray(list)) return [...out, "walls.corrections must be a list"];
  const crops = cropsOf(extraction);
  const storeyed = crops.length > 1;
  if (storeyed && crops.every((c) => isNum(c.x) && isNum(c.y)) && drawingsOverlap(crops)) out.push("walls: two storeys' crops overlap, so a correction's page point names no one storey");
  const cap = correctionCap(lattice, drawingsOf(crops));
  const weight = correctionWeight(list);
  if (weight > cap) {
    out.push(`walls.corrections weigh ${weight} (a box ${BOX_WEIGHT}), over the cap of ${cap} (${CORRECTION_CEILING * 100}% of ${latticeText(lattice, drawingsOf(crops))}); a plan that needs more is left wall-less`);
  }
  // A page-point correction lies wholly inside one storey's crop.
  const placed = (k) => crops.some((_, n) => standingOn([k], crops, n, correctionPoints).length);
  const cellStates = CELL_STATES[walls.mode] ?? [];
  const seen = new Set();
  list.forEach((k, i) => {
    const where = `walls.corrections[${i}]`;
    if (!k || typeof k !== "object" || Array.isArray(k)) return void out.push(`${where} must be an object`);
    const forms = ["cell", "edge", "at", "box", "rect", "line", "paint", "along"].filter((f) => k[f] !== undefined);
    if (forms.length !== 1) return void out.push(`${where} names exactly one of cell, edge, at, box, rect, line, paint or along`);
    const allowed = forms[0] === "at" ? ["at", ["fill", "is"].find((f) => k[f] !== undefined) ?? "drop"] : forms[0] === "paint" ? ["paint", "as", "wide"] : [forms[0], "is"];
    if (storeyed) allowed.push("storey");
    out.push(...storeyProblems(k, extraction, where));
    for (const key of Object.keys(k)) if (!allowed.includes(key)) out.push(`${where} has an unknown key "${key}"`);
    if (storeyed && ["cell", "edge", "box"].includes(forms[0])) {
      return void out.push(`${where}.${forms[0]} names no storey; a plan of storeys is corrected by page points (at, rect, line, paint, along)`);
    }
    if (k.cell !== undefined) {
      const [c, r] = Array.isArray(k.cell) ? k.cell : [];
      if (!Array.isArray(k.cell) || k.cell.length !== 2 || !isInt(c) || !isInt(r)) return void out.push(`${where}.cell must be [column, row]`);
      if (c < 0 || r < 0 || c >= lattice.cols || r >= lattice.rows) out.push(`${where}.cell [${c}, ${r}] lies outside the ${lattice.cols}x${lattice.rows} lattice`);
      if (!cellStates.includes(k.is)) out.push(`${where}.is must be ${cellStates.join(", ")} for a cell in ${walls.mode} mode`);
    } else if (k.edge !== undefined) {
      const [c, r, side] = Array.isArray(k.edge) ? k.edge : [];
      if (!Array.isArray(k.edge) || k.edge.length !== 3 || !isInt(c) || !isInt(r) || !EDGE_SIDES.includes(side)) {
        return void out.push(`${where}.edge must be [column, row, "n" or "w"]`);
      }
      const maxC = side === "w" ? lattice.cols : lattice.cols - 1;
      const maxR = side === "n" ? lattice.rows : lattice.rows - 1;
      if (c < 0 || r < 0 || c > maxC || r > maxR) out.push(`${where}.edge [${c}, ${r}, "${side}"] lies outside the lattice`);
      if (!EDGE_STATES.includes(k.is)) out.push(`${where}.is must be ${EDGE_STATES.join(", ")} for an edge`);
    } else if (k.box !== undefined) {
      const [c0, r0, c1, r1] = Array.isArray(k.box) ? k.box : [];
      if (!Array.isArray(k.box) || k.box.length !== 4 || !k.box.every(isInt)) return void out.push(`${where}.box must be [column, row, column, row]`);
      if (c0 < 0 || r0 < 0 || c1 > lattice.cols || r1 > lattice.rows || c0 >= c1 || r0 >= r1) {
        out.push(`${where}.box [${k.box.join(", ")}] must run from a lattice line to a later one, inside the ${lattice.cols}x${lattice.rows} lattice`);
      }
      if (!BOX_STATES.includes(k.is)) out.push(`${where}.is must be ${BOX_STATES.join(", ")} for a box`);
    } else if (k.rect !== undefined) {
      if (!Array.isArray(k.rect) || ![4, 5].includes(k.rect.length) || !k.rect.every(isNum)) {
        return void out.push(`${where}.rect must be [x, y, x, y] or [x, y, x, y, degrees]`);
      }
      if (!(k.rect[2] > k.rect[0] && k.rect[3] > k.rect[1])) out.push(`${where}.rect must run from its top-left corner to its bottom-right`);
      if (!placed(k)) out.push(storeyed ? `${where}.rect lies inside no one storey's crop` : `${where}.rect has a corner outside the crop`);
      if (!RECT_STATES.includes(k.is)) out.push(`${where}.is must be ${RECT_STATES.join(", ")} for a rect`);
    } else if (k.paint !== undefined) {
      if (!Array.isArray(k.paint) || k.paint.length < 4 || k.paint.length % 2 || !k.paint.every(isNum)) return void out.push(`${where}.paint must be [x, y, x, y, ...]`);
      if (!placed(k)) out.push(storeyed ? `${where}.paint lies inside no one storey's crop` : `${where}.paint has a point outside the crop`);
      if (k.wide !== undefined && !(isNum(k.wide) && k.wide > 0 && k.wide <= PAINT_WIDEST)) out.push(`${where}.wide must be a share of a cell, over 0 and at most ${PAINT_WIDEST}`);
      if (k.as !== "floor" && k.as !== "rock") out.push(`${where}.as must be "floor" or "rock" for a paint`);
      if (!PAINT_MODES.includes(walls.mode)) out.push(`${where}.paint applies in ${PAINT_MODES.join(", ")} mode only`);
    } else if (k.along !== undefined) {
      if (!Array.isArray(k.along) || k.along.length !== 4 || !k.along.every(isNum)) return void out.push(`${where}.along must be [x, y, x, y]`);
      if (!placed(k)) out.push(storeyed ? `${where}.along lies inside no one storey's crop` : `${where}.along has an end outside the crop`);
      if (!ALONG_STATES.includes(k.is)) out.push(`${where}.is must be ${ALONG_STATES.join(", ")} for an along`);
      if (!FILL_MODES.includes(walls.mode)) out.push(`${where}.along applies in ${FILL_MODES.join(", ")} mode only`);
    } else if (k.line !== undefined) {
      if (!Array.isArray(k.line) || k.line.length !== 4 || !k.line.every(isNum)) return void out.push(`${where}.line must be [x, y, x, y]`);
      const [x0, y0, x1, y1] = k.line;
      if (!placed(k)) out.push(storeyed ? `${where}.line lies inside no one storey's crop` : `${where}.line has an end outside the crop`);
      if (x0 === x1 && y0 === y1) out.push(`${where}.line has no length`);
      if (!LINE_STATES.includes(k.is)) out.push(`${where}.is must be ${LINE_STATES.join(", ")} for a line`);
    } else {
      if (!Array.isArray(k.at) || k.at.length !== 2 || !k.at.every(isNum)) return void out.push(`${where}.at must be [x, y]`);
      if (!placed(k)) out.push(storeyed ? `${where}.at lies inside no storey's crop` : `${where}.at lies outside the crop`);
      const drops = AT_DROPS[walls.mode] ?? ["island"];
      if (k.fill !== undefined) {
        if (k.fill !== "floor") out.push(`${where}.fill must be "floor"`);
        if (!FILL_MODES.includes(walls.mode)) out.push(`${where}.fill applies in ${FILL_MODES.join(", ")} mode only`);
      } else if (k.is !== undefined) {
        if (!POINT_STATES.includes(k.is)) out.push(`${where}.is must be ${POINT_STATES.join(", ")} for a point`);
        if (!FILL_MODES.includes(walls.mode)) out.push(`${where}.is applies to a point in ${FILL_MODES.join(", ")} mode only`);
      } else if (!drops.includes(k.drop)) out.push(`${where}.drop must be ${drops.map((v) => `"${v}"`).join(" or ")} in ${walls.mode} mode`);
    }
    const key = `${correctionKey(k)}${k.storey === undefined ? "" : ` on storey ${k.storey}`}`;
    if (seen.has(key)) out.push(`${where} asserts ${key} a second time`);
    seen.add(key);
  });
  return out;
}

/**
 * An extraction's corrections past the budget and within the cap, as one sentence
 * prefixed `walls` for the lint and the compiler to warn with; empty within
 * the budget, and past the cap, which `wallsProblems` refuses.
 */
export function wallsWarnings(walls, extraction) {
  const lattice = wallLattice(extraction);
  const list = walls?.corrections;
  if (!lattice || !Array.isArray(list)) return [];
  const storeys = drawingsOf(cropsOf(extraction));
  const budget = correctionBudget(lattice, storeys);
  const weight = correctionWeight(list);
  if (weight <= budget || weight > correctionCap(lattice, storeys)) return [];
  return [`walls.corrections weigh ${weight} (a box ${BOX_WEIGHT}), over the budget of ${budget} (${CORRECTION_SHARE * 100}% of ${latticeText(lattice, storeys)})`];
}

/* ---------------------------------------------------------------------------
 * Raster primitives over a Uint8Array mask of `w * h`.
 * ------------------------------------------------------------------------- */

/** @typedef {{id: number, area: number, minx: number, miny: number, maxx: number, maxy: number}} Component */

/**
 * The 4-connected pieces of the mask's `value` pixels: each pixel's piece (-1 for none), and every piece's area and box.
 * @param {ArrayLike<number>} mask
 * @param {number} w
 * @param {number} h
 * @param {number} value
 * @returns {{lab: Int32Array, comps: Component[]}}
 */
function components(mask, w, h, value) {
  const lab = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  /** @type {Component[]} */
  const comps = [];
  let sp = 0;
  /** @type {(p: number, id: number) => void} */
  const push = (p, id) => {
    if (mask[p] !== value || lab[p] !== -1) return;
    lab[p] = id;
    stack[sp++] = p;
  };
  for (let i = 0; i < lab.length; i++) {
    if (mask[i] !== value || lab[i] !== -1) continue;
    const c = { id: comps.length, area: 0, minx: w, miny: h, maxx: 0, maxy: 0 };
    push(i, c.id);
    while (sp) {
      const p = pixel(stack, --sp);
      const x = p % w;
      const y = Math.floor(p / w);
      c.area++;
      c.minx = Math.min(c.minx, x);
      c.maxx = Math.max(c.maxx, x);
      c.miny = Math.min(c.miny, y);
      c.maxy = Math.max(c.maxy, y);
      if (x > 0) push(p - 1, c.id);
      if (x < w - 1) push(p + 1, c.id);
      if (y > 0) push(p - w, c.id);
      if (y < h - 1) push(p + w, c.id);
    }
    comps.push(c);
  }
  return { lab, comps };
}

/**
 * The mask grown by `e` pixels each way, or shrunk when `erode`. Past the mask's edge nothing is set.
 * @param {Uint8Array} src
 * @param {number} w
 * @param {number} h
 * @param {number} e
 * @param {boolean} erode
 * @returns {Uint8Array}
 */
function morph(src, w, h, e, erode) {
  const seek = erode ? 0 : 1;
  /** @type {(from: Uint8Array, at: number, k: number, n: number, step: number) => number} */
  const read = (from, at, k, n, step) => {
    for (let d = -e; d <= e; d++) {
      const set = k + d >= 0 && k + d < n && from[at + d * step] ? 1 : 0;
      if (set === seek) return seek;
    }
    return 1 - seek;
  };
  const across = Uint8Array.from(src, (_, i) => read(src, i, i % w, w, 1));
  return Uint8Array.from(src, (_, i) => read(across, i, Math.floor(i / w), h, w));
}

/** How near a drawn door a point names it, as a share of the drawn cell. */
const DOOR_NEAR = 0.5;

/** The width of a painted line whose correction names no `wide`, as a share of the drawn cell, and the widest one may name. */
const PAINT_WIDTH = 0.02;
const PAINT_WIDEST = 3;

/**
 * A polyline of render-pixel points stroked into the mask as `value`, one
 * 8-connected pixel line widened to its `wide`: at `PAINT_WIDTH` of a cell
 * it cuts 4-connected components apart, which is all a cut asks of it, and
 * wider it covers a mark, such as a letter drawn against a wall.
 * A `paint` correction is replayed this way and read by nothing else: as
 * `floor` it clears rock (stroke mode: ink) after the small marks are
 * dropped and before the islands are, so what it cuts loose can be dropped by
 * a point; as `rock` it sets rock (ink) before the outline (the paths) is
 * traced, so the tracer draws that edge itself.
 * @param {Uint8Array} mask
 * @param {number} w
 * @param {number} h
 * @param {{pts: number[][], wide: number}} paint
 * @param {number} value
 * @param {number} pitch
 */
function paintStroke(mask, w, h, { pts, wide }, value, pitch) {
  const r = Math.max(0, Math.floor((Math.max(1, Math.round(wide * pitch)) - 1) / 2));
  const dot = (x, y) => {
    for (let yy = y - r; yy <= y + r; yy++) for (let xx = x - r; xx <= x + r; xx++) if (xx >= 0 && yy >= 0 && xx < w && yy < h) mask[yy * w + xx] = value;
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(pts[i + 1][0] - pts[i][0]), Math.abs(pts[i + 1][1] - pts[i][1]))));
    for (let t = 0; t <= n; t++) dot(Math.round(pts[i][0] + ((pts[i + 1][0] - pts[i][0]) * t) / n), Math.round(pts[i][1] + ((pts[i + 1][1] - pts[i][1]) * t) / n));
  }
}

/**
 * Flip the whole component holding pixel `(x, y)`; returns whether one was there.
 * @param {Uint8Array} mask
 * @param {number} w
 * @param {number} h
 * @param {number} x
 * @param {number} y
 */
function flipComponentAt(mask, w, h, x, y) {
  x = Math.round(x);
  y = Math.round(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return false;
  const value = mask[y * w + x];
  const stack = [y * w + x];
  const other = value ? 0 : 1;
  mask[y * w + x] = other;
  while (stack.length) {
    const p = stack.pop();
    const px = p % w;
    for (const n of [px > 0 ? p - 1 : -1, px < w - 1 ? p + 1 : -1, p - w, p + w]) {
      if (n < 0 || n >= w * h || mask[n] !== value) continue;
      mask[n] = other;
      stack.push(n);
    }
  }
  return true;
}

/**
 * Rock where the gray's box mean, over a window of `0.12` cell around each
 * pixel, is darker than `threshold`. A mean rather than a per-pixel cut,
 * because a plan's rock is drawn as speckle that reads as floor pixel by pixel.
 * With a `zone` (`readZones`), each pixel is cut at its own zone's `threshold`
 * and is rock where its own gray is under the zone's `ink`.
 * @param {Uint8Array} gray
 * @param {number} w
 * @param {number} h
 * @param {number} threshold
 * @param {number} pitch
 * @param {{at: Record<string, number>[], map: Uint8Array} | null} [zone]
 */
function rockMask(gray, w, h, threshold, pitch, zone = null) {
  const W = w + 1;
  const I = new Uint32Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x < w; x++) {
      run += gray[y * w + x];
      I[(y + 1) * W + x + 1] = I[y * W + x + 1] + run;
    }
  }
  const r = Math.max(2, Math.round(0.12 * pitch));
  const rock = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const s = I[y1 * W + x1] - I[y0 * W + x1] - I[y1 * W + x0] + I[y0 * W + x0];
      const m = s / ((x1 - x0) * (y1 - y0));
      if (zone) {
        const z = zone.at[zone.map[y * w + x]];
        const g = gray[y * w + x];
        rock[y * w + x] = m < z.threshold || g < z.ink ? 1 : 0;
      } else rock[y * w + x] = m < threshold ? 1 : 0;
    }
  }
  return rock;
}

/**
 * The rock mask cleaned to rooms: a rock blob under `0.3` of a cell (a
 * label's ring, a symbol, rubble) becomes floor, a wall counted with the
 * `doorBoxes` it runs up to, and a floor island under one
 * cell (speckle, lettering) becomes rock. Outside the crop is rock, so a room
 * the crop cuts through is still a room. Each `floorCuts` polyline is then
 * painted floor, and then each `drop: "island"` correction flips the
 * component at its point, never the largest component of its value: that is
 * the plan's floor or the rock framing it, and flipping either inverts the plan. Returns how many points dropped an island and how
 * many were refused.
 * @param {Uint8Array} rock
 * @param {number} w
 * @param {number} h
 * @param {number} pitch
 * @param {{islands: [number, number][], floorCuts: {pts: number[][], wide: number}[], doorBoxes?: Uint8Array | null}} marks
 */
function cleanRock(rock, w, h, pitch, { islands, floorCuts, doorBoxes }) {
  const sq = pitch * pitch;
  {
    const { lab, comps } = components(doorBoxes ? rock.map((v, i) => v | pixel(doorBoxes, i)) : rock, w, h, 1);
    const kill = new Uint8Array(comps.length);
    for (const c of comps) if (c.area < 0.3 * sq) kill[c.id] = 1;
    for (let i = 0; i < rock.length; i++) if (rock[i] && kill[lab[i]]) rock[i] = 0;
  }
  {
    const { lab, comps } = components(rock, w, h, 0);
    const kill = new Uint8Array(comps.length);
    for (const c of comps) if (c.area < sq) kill[c.id] = 1;
    for (let i = 0; i < rock.length; i++) if (!rock[i] && kill[lab[i]]) rock[i] = 1;
  }
  for (const paint of floorCuts) paintStroke(rock, w, h, paint, 0, pitch);
  let dropped = 0;
  let refused = 0;
  for (const [px, py] of islands) {
    const x = Math.round(px);
    const y = Math.round(py);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    // Labelled again for every point, because an island an earlier point
    // flipped has joined whatever surrounded it.
    const { lab, comps } = components(rock, w, h, rock[y * w + x]);
    const largest = comps.reduce((a, b) => (b.area > a.area ? b : a));
    if (lab[y * w + x] === largest.id) refused++;
    else if (flipComponentAt(rock, w, h, x, y)) dropped++;
  }
  return { dropped, refused };
}

/**
 * Douglas–Peucker over an open polyline of `[x, y]` points.
 * @param {number[][]} pts
 * @param {number} eps
 * @returns {number[][]}
 */
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const L = Math.hypot(bx - ax, by - ay) || 1;
    let md = 0;
    let mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps) {
      keep[mi] = 1;
      st.push([a, mi], [mi, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/* ---------------------------------------------------------------------------
 * The lattice in render pixels, and the corrections read onto it.
 * ------------------------------------------------------------------------- */

/** The extraction's lattice carried into the render: line positions in pixels and the mean pitch. */
function renderLattice(lattice, crop, scale) {
  const ox = (lattice.x0 - crop.x) * scale;
  const oy = (lattice.y0 - crop.y) * scale;
  const px = lattice.px * scale;
  const py = lattice.py * scale;
  return { ...lattice, ox, oy, ppx: px, ppy: py, pitch: (px + py) / 2, cellX: (i) => ox + i * px, cellY: (j) => oy + j * py };
}

/**
 * The corrections sorted by what they assert, `at` points carried into render
 * pixels, each line made the wall segment it asserts, each rect made four
 * terrain lines, and each paint a polyline of render pixels kept apart by what
 * it paints.
 */
function readCorrections(list, crop, scale) {
  const cells = new Map();
  const edges = new Map();
  const boxes = [];
  const lines = [];
  const floorCuts = [];
  const rockPaints = [];
  const alongs = [];
  const points = [];
  const px = (x, y) => [(x - crop.x) * scale, (y - crop.y) * scale];
  for (const k of list ?? []) {
    if (k.paint) {
      const pts = [];
      for (let i = 0; i + 1 < k.paint.length; i += 2) pts.push(px(k.paint[i], k.paint[i + 1]));
      (k.as === "rock" ? rockPaints : floorCuts).push({ pts, wide: k.wide ?? PAINT_WIDTH });
    } else if (k.along) alongs.push({ a: px(k.along[0], k.along[1]), b: px(k.along[2], k.along[3]), is: k.is });
    else if (k.cell) cells.set(`${k.cell[0]},${k.cell[1]}`, k.is);
    else if (k.edge) edges.set(`${k.edge[0]},${k.edge[1]},${k.edge[2]}`, k.is);
    else if (k.box) boxes.push(k.box);
    else if (k.rect) {
      const p = rectCorners(k.rect).map(([x, y]) => px(x, y));
      for (let i = 0; i < 4; i++) lines.push({ c: [...p[i], ...p[(i + 1) % 4]], door: DOOR.none, terrain: true });
    } else if (k.line) {
      const c = [...px(k.line[0], k.line[1]), ...px(k.line[2], k.line[3])];
      lines.push(k.is === "terrain" ? { c, door: DOOR.none, terrain: true } : k.is === "invisible" ? { c, door: DOOR.none, invisible: true } : { c, door: doorOf(k.is) });
    } else if (k.at) points.push(k);
  }
  /** @type {function(function(Record<string, unknown>): boolean): number[][]} */
  const pointsOf = (is) => points.filter((k) => is(k)).map((k) => px(k.at[0], k.at[1]));
  return {
    cells, edges, boxes, lines, floorCuts, rockPaints, alongs,
    fills: pointsOf((k) => k.fill !== undefined),
    doorDrops: pointsOf((k) => k.drop === "door"),
    wallDrops: pointsOf((k) => k.drop === "wall"),
    windowDrops: pointsOf((k) => k.drop === "window"),
    islands: pointsOf((k) => k.drop === "island"),
    dashes: pointsOf((k) => k.is === "dashes"),
    doorPoints: points.filter((k) => k.is && k.is !== "dashes").map((k) => ({ at: px(k.at[0], k.at[1]), door: doorOf(k.is) })),
  };
}

/** The four sides of each terrain box, on the lattice lines it names. */
const boxSides = (L, boxes) => boxes.flatMap(([c0, r0, c1, r1]) => {
  const x0 = L.cellX(c0);
  const y0 = L.cellY(r0);
  const x1 = L.cellX(c1);
  const y1 = L.cellY(r1);
  return [[x0, y0, x1, y0], [x1, y0, x1, y1], [x0, y1, x1, y1], [x0, y0, x0, y1]].map((c) => ({ c, door: DOOR.none, terrain: true }));
});

/**
 * How far a point lies from a segment.
 * @param {number} px
 * @param {number} py
 * @param {number[]} c
 */
function pointToSegment(px, py, [ax, ay, bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * How far along a ray from `p` in unit direction `u` it meets segment `c`, or null.
 * @param {number[]} p
 * @param {number[]} u
 * @param {number[]} c
 */
function rayToSegment(p, u, [x1, y1, x2, y2]) {
  const ex = x2 - x1;
  const ey = y2 - y1;
  const den = u[0] * ey - u[1] * ex;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((x1 - p[0]) * ey - (y1 - p[1]) * ex) / den;
  const s = ((x1 - p[0]) * u[1] - (y1 - p[1]) * u[0]) / den;
  return t >= 0 && s >= 0 && s < 1 ? t : null;
}

/**
 * Rays a point casts to tell inside a closed outline from outside, skewed off
 * the axes so none runs along a snapped wall or through its corners.
 */
const PARITY_RAYS = Object.freeze([[1, 0.0137], [-1, 0.0213], [0.0171, 1], [0.0119, -1], [0.7071, 0.7171]].map(([x, y]) => [x / Math.hypot(x, y), y / Math.hypot(x, y)]));

/**
 * Whether `p` lies inside the closed loops `segs` draw: most rays cross them an odd number of times.
 * @param {number[]} p
 * @param {{c: number[]}[]} segs
 */
function insideLoops(p, segs) {
  let odd = 0;
  for (const u of PARITY_RAYS) {
    let n = 0;
    for (const { c } of segs) if (rayToSegment(p, u, c) !== null) n++;
    odd += n % 2;
  }
  return odd > PARITY_RAYS.length / 2;
}

/**
 * A door whose end lies on the floor side of the outline reaches along its
 * line to the nearest wall within `reach`, so the passage it stands in is
 * closed to sight as well as to movement. A closed end crosses its wall by
 * `margin`, so rounding to whole scene pixels cannot reopen a hairline.
 */
function closeDoor(door, outline, reach, margin) {
  const [ax, ay, bx, by] = door.c;
  const len = Math.hypot(bx - ax, by - ay);
  if (!len) return door;
  const u = [(bx - ax) / len, (by - ay) / len];
  const nearest = (p, dir) => {
    let near = Infinity;
    for (const { c } of outline) {
      const t = rayToSegment(p, dir, c);
      if (t !== null && t < near) near = t;
    }
    return near;
  };
  const extend = (p, dir) => {
    const step = insideLoops(p, outline)
      ? (nearest(p, dir) <= reach ? nearest(p, dir) + margin : 0)
      : Math.max(0, margin - nearest(p, [-dir[0], -dir[1]]));
    return [p[0] + dir[0] * step, p[1] + dir[1] * step];
  };
  const a = extend([ax, ay], [-u[0], -u[1]]);
  const b = extend([bx, by], u);
  return { ...door, c: [a[0], a[1], b[0], b[1]] };
}

/** A door type from an asserted state. */
const doorOf = (state) => (state === "secret" ? DOOR.secret : state === "door" ? DOOR.door : DOOR.none);

/**
 * A segment with the part inside a box cut out (Liang–Barsky): none, one or
 * two pieces, each a little longer than nothing and of the segment's kind.
 */
function cutBox(s, x0, y0, x1, y1) {
  const [ax, ay, bx, by] = s.c;
  const dx = bx - ax;
  const dy = by - ay;
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) {
      if (q < 0) return [s];
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return [s];
  }
  const at = (t) => [ax + dx * t, ay + dy * t];
  const out = [];
  if (t0 > 1e-6) out.push({ ...s, c: [ax, ay, ...at(t0)] });
  if (t1 < 1 - 1e-6) out.push({ ...s, c: [...at(t1), bx, by] });
  return out.filter((p) => Math.hypot(p.c[2] - p.c[0], p.c[3] - p.c[1]) >= 1);
}

/**
 * A segment-list mode's cell and edge corrections. A cell asserted `open`
 * cuts every segment where it crosses the cell. An edge cuts the segments
 * that run along it (both ends within a band of its line) over its length,
 * then gains the asserted wall or door along that length unless it was
 * asserted `open`; a wall that only meets the edge at a corner is left whole.
 */
function correctSegments(walls, L, corr) {
  const band = 0.15 * L.pitch;
  let out = walls;
  for (const [key, state] of corr.cells) {
    if (state !== "open") continue;
    const [i, j] = key.split(",").map(Number);
    out = out.flatMap((s) => cutBox(s, L.cellX(i), L.cellY(j), L.cellX(i + 1), L.cellY(j + 1)));
  }
  for (const [key, state] of corr.edges) {
    const [si, sj, side] = key.split(",", 3);
    const i = Number(si);
    const j = Number(sj);
    const north = side === "n";
    const seg = north ? [L.cellX(i), L.cellY(j), L.cellX(i + 1), L.cellY(j)] : [L.cellX(i), L.cellY(j), L.cellX(i), L.cellY(j + 1)];
    const line = north ? seg[1] : seg[0];
    const along = (s) => (north ? Math.abs(s.c[1] - line) <= band && Math.abs(s.c[3] - line) <= band : Math.abs(s.c[0] - line) <= band && Math.abs(s.c[2] - line) <= band);
    const box = north ? [seg[0], line - band, seg[2], line + band] : [line - band, seg[1], line + band, seg[3]];
    out = out.flatMap((s) => (along(s) ? cutBox(s, ...box) : [s]));
    if (state !== "open") out.push({ c: seg, door: doorOf(state) });
  }
  return out;
}

/**
 * A mode's walls without those a point drops: the plain wall nearest each point, within a quarter of
 * a cell, and none where none is that near.
 * @param {TracedWall[]} walls
 * @param {Lattice} L
 * @param {number[][]} points
 * @returns {TracedWall[]}
 */
function dropWalls(walls, L, points) {
  const gone = new Set(points.map(([x, y]) => walls.filter((s) => !s.door).map((s) => ({ s, far: pointToSegment(x, y, s.c) }))
    .reduce((a, b) => (b.far < a.far ? b : a), { s: null, far: 0.25 * L.pitch }).s));
  return walls.filter((s) => !gone.has(s));
}

/**
 * A mode's walls with its line corrections laid over them, last of all. A
 * door or secret line replaces every traced door whose middle lies within half
 * a cell of it, and closes against `outline` when the mode gives one; a line of
 * any kind replaces a traced door or window lying along it, both ends within a
 * few pixels of the line, so a box that is not a door, or a gap read for a
 * window that is a doorway, is restated by one line. Every line then stands
 * as the segment it asserts.
 * @param {TracedWall[]} walls
 * @param {Lattice} L
 * @param {TracedWall[]} lines
 * @param {{c: number[]}[] | null} [outline]
 * @returns {{walls: TracedWall[], replaced: number}} `replaced` counts the traced doors a line replaced
 */
function applyLines(walls, L, lines, outline) {
  const doors = lines.filter((l) => l.door);
  /** @type {(s: TracedWall) => boolean} */
  const near = (s) => doors.some((l) => pointToSegment((s.c[0] + s.c[2]) / 2, (s.c[1] + s.c[3]) / 2, l.c) <= 0.5 * L.pitch);
  const tol = 0.15 * L.pitch;
  /** @type {(s: TracedWall) => boolean} */
  const along = (s) => lines.some((l) => pointToSegment(s.c[0], s.c[1], l.c) <= tol && pointToSegment(s.c[2], s.c[3], l.c) <= tol);
  const doorGone = (s) => s.door && (near(s) || along(s));
  const kept = walls.filter((s) => !doorGone(s) && !(s.invisible && along(s)));
  const drawn = lines.map((l) => (l.door && outline ? closeDoor(l, outline, 0.25 * L.pitch, 0.02 * L.pitch) : l));
  return { walls: [...kept, ...drawn], replaced: walls.filter(doorGone).length };
}

/* ---------------------------------------------------------------------------
 * grid mode
 * ------------------------------------------------------------------------- */

/** The most ink a label ring's band just inside its stroke may hold, as a share of the band's angles. */
const RING_CLEAR = 0.3;

/**
 * The circled room labels, as centres and radii: a ring about one cell
 * across, dark nearly all the way round and light just inside. A ring that
 * touches a wall or a grid crossing is kept too; it is used only to mask its
 * ink, so a label in a one-cell room is not read as a door. A circled label
 * leaves its inside clear to the stroke, so a ring whose inner band is inked
 * (`RING_CLEAR`) is no label: a door's box between two walls, hatching or a
 * flight of steps closes a ring of its own round the same point, and masking
 * its ink would read the throat open.
 * @param {Uint8Array} gray
 * @param {number} w
 * @param {number} h
 * @param {number} pitch
 */
function labelRings(gray, w, h, pitch) {
  const K = 48;
  const cs = [];
  const sn = [];
  for (let k = 0; k < K; k++) {
    cs.push(Math.cos((2 * Math.PI * k) / K));
    sn.push(Math.sin((2 * Math.PI * k) / K));
  }
  const dk = (x, y) => {
    x = Math.round(x);
    y = Math.round(y);
    return x >= 0 && y >= 0 && x < w && y < h && gray[y * w + x] < INK;
  };
  const around = (cx, cy, R, thick) => {
    let n = 0;
    for (let k = 0; k < K; k++) {
      let hit = false;
      for (let t = 0; t <= thick && !hit; t++) hit = dk(cx + (R - t) * cs[k], cy + (R - t) * sn[k]);
      if (hit) n++;
    }
    return n / K;
  };
  const r0 = Math.round(0.38 * pitch);
  const r1 = Math.round(0.58 * pitch);
  const rayHit = (cx, cy, dx, dy) => {
    for (let r = r0; r <= r1; r++) if (dk(cx + dx * r, cy + dy * r)) return true;
    return false;
  };
  const hits = [];
  for (let cy = 0; cy < h; cy += 2) {
    for (let cx = 0; cx < w; cx += 2) {
      if (!rayHit(cx, cy, 1, 0) || !rayHit(cx, cy, -1, 0) || !rayHit(cx, cy, 0, 1) || !rayHit(cx, cy, 0, -1)) continue;
      for (let Rf = 0.4; Rf <= 0.561; Rf += 0.02) {
        const R = Rf * pitch;
        const ring = around(cx, cy, R, 2);
        if (ring < 0.85 || around(cx, cy, R - 0.14 * pitch, 0) > 0.3 || around(cx, cy, R + 0.08 * pitch, 0) > 0.6) continue;
        if (around(cx, cy, R - 0.08 * pitch, 0) > RING_CLEAR) continue;
        hits.push([cx, cy, R, ring]);
        break;
      }
    }
  }
  hits.sort((a, b) => b[3] - a[3]);
  const rings = [];
  for (const hit of hits) if (rings.every((r) => !(Math.hypot(r[0] - hit[0], r[1] - hit[1]) < 0.6 * pitch))) rings.push(hit);
  return rings;
}

/**
 * A rock cell between two floor cells that holds a door drawn across the
 * band: the largest light patch inside the cell (and a tenth of a cell
 * round it), wholly inside that window, longer along the band than across it.
 * A patch that reaches the window's edge is floor, not a drawn door.
 */
function drawnDoorInRock(gray, w, L, i, j, ns) {
  const pad = Math.round(0.1 * L.pitch);
  const x0 = Math.round(L.cellX(i)) - pad;
  const x1 = Math.round(L.cellX(i + 1)) + pad;
  const y0 = Math.round(L.cellY(j)) - pad;
  const y1 = Math.round(L.cellY(j + 1)) + pad;
  const W = x1 - x0;
  const H = y1 - y0;
  const h = gray.length / w;
  if (x0 < 0 || y0 < 0 || x1 > w || y1 > h) return false;
  const seen = new Uint8Array(W * H);
  const lightAt = (xx, yy) => gray[(y0 + yy) * w + x0 + xx] >= PAPER;
  let best = null;
  for (let yy = 0; yy < H; yy++) {
    for (let xx = 0; xx < W; xx++) {
      const k = yy * W + xx;
      if (seen[k] || !lightAt(xx, yy)) continue;
      const st = [k];
      seen[k] = 1;
      let area = 0;
      let mnx = W;
      let mny = H;
      let mxx = 0;
      let mxy = 0;
      let touches = false;
      while (st.length) {
        const q = st.pop();
        area++;
        const qx = q % W;
        const qy = (q / W) | 0;
        if (qx < mnx) mnx = qx;
        if (qx > mxx) mxx = qx;
        if (qy < mny) mny = qy;
        if (qy > mxy) mxy = qy;
        if (qx === 0 || qy === 0 || qx === W - 1 || qy === H - 1) touches = true;
        for (const [ax, ay] of [[qx - 1, qy], [qx + 1, qy], [qx, qy - 1], [qx, qy + 1]]) {
          if (ax < 0 || ay < 0 || ax >= W || ay >= H) continue;
          const a = ay * W + ax;
          if (seen[a] || !lightAt(ax, ay)) continue;
          seen[a] = 1;
          st.push(a);
        }
      }
      if (touches) continue;
      const bw = mxx - mnx + 1;
      const bh = mxy - mny + 1;
      if (!best || area > best.area) best = { area, bw, bh };
    }
  }
  if (!best) return false;
  const along = ns ? best.bw : best.bh;
  const across = ns ? best.bh : best.bw;
  const p = L.pitch;
  return along >= 0.3 * p && across >= 0.12 * p && along >= 1.3 * across && best.area >= 0.6 * best.bw * best.bh && best.area >= 0.05 * p * p;
}

/**
 * The ink across an opening `n` cells long on a wall line, from cell
 * `(i, j)`, its passage running north–south when `ns`. Each scan line runs
 * across the gap and is read along the passage a quarter cell past both cell
 * edges, as runs of ink; the scan lines stop 0.15 cell short of the opening's
 * ends. The grid line hugging a cell edge is dark on nearly every scan line
 * and is dropped, and a label's masked ink is never read.
 * @returns {{lines: {u: number, runs: number[][]}[], start: number, len: number, ink: (u: number, v: number) => boolean}}
 *   `start` and `len` place the opening along the wall line, in render pixels
 */
function scanGap(gray, w, ringMask, L, i, j, ns, n = 1) {
  const x0 = Math.round(L.cellX(i));
  const x1 = Math.round(L.cellX(i + (ns ? n : 1)));
  const y0 = Math.round(L.cellY(j));
  const y1 = Math.round(L.cellY(j + (ns ? 1 : n)));
  const h = gray.length / w;
  const m = Math.round(0.15 * L.pitch);
  const reach = Math.round(0.25 * L.pitch);
  const hug = Math.max(2, Math.round(0.08 * L.pitch));
  const lo = ns ? x0 + m : y0 + m;
  const hi = ns ? x1 - m : y1 - m;
  const a0 = ns ? y0 - reach : x0 - reach;
  const a1 = ns ? y1 + reach : x1 + reach;
  const e0 = ns ? y0 : x0;
  const e1 = ns ? y1 : x1;
  const at = (u, v) => {
    const x = ns ? u : v;
    const y = ns ? v : u;
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    return !ringMask[y * w + x] && gray[y * w + x] < INK;
  };
  const persist = new Set();
  for (let v = a0; v < a1; v++) {
    if (Math.abs(v - e0) > hug && Math.abs(v - e1) > hug) continue;
    let k = 0;
    for (let u = lo; u < hi; u++) if (at(u, v)) k++;
    if (k / (hi - lo) >= 0.85) persist.add(v);
  }
  const ink = (u, v) => !persist.has(v) && at(u, v);
  const lines = [];
  for (let u = lo; u < hi; u++) {
    const runs = [];
    let from = -1;
    for (let v = a0; v <= a1; v++) {
      const d = v < a1 && ink(u, v);
      if (d && from < 0) from = v;
      if (!d && from >= 0) {
        runs.push([from, v - 1]);
        from = -1;
      }
    }
    lines.push({ u, runs });
  }
  const start = ns ? x0 : y0;
  return { lines, start, len: (ns ? x1 : y1) - start, ink };
}

/**
 * How a one-cell throat reads: `open`, a `door` (an outline: two runs of ink
 * across the gap) or a `symbol` (one run: a portcullis, a bar).
 */
function throatKind(gray, w, ringMask, L, i, j, ns) {
  const { lines } = scanGap(gray, w, ringMask, L, i, j, ns);
  const spanned = lines.filter((l) => l.runs.length).length;
  const doubled = lines.filter((l) => l.runs.length >= 2).length;
  const span = lines.length ? spanned / lines.length : 0;
  const dbl = spanned ? doubled / spanned : 0;
  return span < 0.75 ? "open" : dbl >= 0.45 ? "door" : "symbol";
}

/**
 * Where a door box split by a bar draws its centre line, across the passage,
 * and its bar, along the opening; null for any other glyph. Most scan lines
 * across a box cross its two long lines, and the centre line runs midway
 * between them; a scan line on the bar finds the gap between them inked
 * through. A bar counts only in the middle of the opening and with the box's
 * two lines on both sides of it within a fifth of a cell, so the end of a
 * box, where its lines close against the rock, is no bar.
 * @returns {{line: number, bar: number}|null} render-pixel positions: `line` along the passage, `bar` along the opening
 */
function splitBox(gray, w, ringMask, L, i, j, ns, n) {
  const { lines, start, len, ink } = scanGap(gray, w, ringMask, L, i, j, ns, n);
  const two = lines.filter((l) => l.runs.length === 2);
  if (two.length < 3) return null;
  const median = (a) => [...a].sort((p, q) => p - q)[a.length >> 1];
  const line0 = median(two.map((l) => (l.runs[0][0] + l.runs[0][1]) / 2));
  const line1 = median(two.map((l) => (l.runs[1][0] + l.runs[1][1]) / 2));
  const in0 = median(two.map((l) => l.runs[0][1]));
  const in1 = median(two.map((l) => l.runs[1][0]));
  if (in1 - in0 < 2) return null;
  const rows = lines.map(({ u, runs }) => {
    let k = 0;
    for (let v = in0 + 1; v < in1; v++) if (ink(u, v)) k++;
    return { u, bar: k / (in1 - in0 - 1) >= 0.8, two: runs.length === 2 };
  });
  const flank = Math.round(0.2 * L.pitch);
  const gap = Math.max(1, Math.round(0.03 * L.pitch));
  const boxed = (u0, u1) => {
    const near = rows.filter((r) => r.u >= u0 && r.u <= u1);
    return near.length > 0 && near.filter((r) => r.two).length >= 0.6 * near.length;
  };
  for (let k = 0; k < rows.length; k++) {
    if (!rows[k].bar) continue;
    let e = k;
    while (e + 1 < rows.length && rows[e + 1].bar) e++;
    const middle = ((rows[k].u + rows[e].u) / 2 - start) / len;
    if (middle >= 0.3 && middle <= 0.7 && boxed(rows[k].u - flank, rows[k].u - gap) && boxed(rows[e].u + gap, rows[e].u + flank)) {
      return { line: (line0 + line1) / 2, bar: (rows[k].u + rows[e].u) / 2 };
    }
    k = e;
  }
  return null;
}

/**
 * Where a partition's ink lies along a lattice edge. At each point along the
 * edge, its ends (where the walls that meet it cross) left out, the longest run
 * of dark pixels across the edge, within `band` of the line and clear of a
 * label's masked ink, counts when it is `thick` pixels or more. The drawn thin
 * grid line is lighter and narrower, so it never counts, and a run that reaches
 * either side of the band is a blob or rock, not a stroke. `edge` is the line's
 * position in render pixels, `from` and `to` its ends along it, `vertical`
 * whether it runs north-south.
 * @returns {{cover: number, head: number, tail: number}} the share of the edge that holds ink, and the share of its first and last tenth of a cell that does
 */
function partitionInk(gray, w, h, ringMask, L, { vertical, line, from, to }, { thick, band }) {
  const end = Math.round(0.1 * L.pitch);
  const u0 = Math.round(from) + end;
  const u1 = Math.round(to) - end;
  const v0 = Math.round(line - band);
  const v1 = Math.round(line + band);
  let hit = 0;
  let head = 0;
  let tail = 0;
  for (let u = u0; u < u1; u++) {
    let run = 0;
    let best = 0;
    for (let v = v0; v <= v1; v++) {
      const x = vertical ? v : u;
      const y = vertical ? u : v;
      const dark = x >= 0 && y >= 0 && x < w && y < h && !ringMask[y * w + x] && gray[y * w + x] < INK;
      if (dark) run++;
      else {
        if (run > best && v - run > v0) best = run;
        run = 0;
      }
    }
    if (best < thick) continue;
    hit++;
    if (u < u0 + end) head++;
    if (u >= u1 - end) tail++;
  }
  const n = u1 - u0;
  return n > 0 ? { cover: hit / n, head: head / end, tail: tail / end } : { cover: 0, head: 0, tail: 0 };
}

/**
 * grid mode: cells classed by floor share, walls on cell edges, doors in throats.
 * @param {Uint8Array} gray
 * @param {number} w
 * @param {number} h
 * @param {number} threshold
 * @param {Lattice} L
 */
function traceGrid(gray, w, h, threshold, L, corr, opts = {}) {
  const rock = rockMask(gray, w, h, threshold, L.pitch);
  const isl = cleanRock(rock, w, h, L.pitch, corr);
  const { cols: nx, rows: ny } = L;
  const floorCell = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x0 = Math.max(0, Math.round(L.cellX(i)));
      const x1 = Math.min(w, Math.round(L.cellX(i + 1)));
      const y0 = Math.max(0, Math.round(L.cellY(j)));
      const y1 = Math.min(h, Math.round(L.cellY(j + 1)));
      let f = 0;
      let n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; if (!rock[y * w + x]) f++; }
      floorCell[j * nx + i] = n && f / n >= 0.5 ? 1 : 0;
    }
  }
  const isFloor = (i, j) => i >= 0 && j >= 0 && i < nx && j < ny && floorCell[j * nx + i] === 1;

  const rings = labelRings(gray, w, h, L.pitch);
  const ringMask = new Uint8Array(w * h);
  for (const [cx, cy, R] of rings) {
    const Rm = R + 0.14 * L.pitch;
    for (let y = Math.max(0, Math.floor(cy - Rm)); y <= Math.min(h - 1, Math.ceil(cy + Rm)); y++) {
      for (let x = Math.max(0, Math.floor(cx - Rm)); x <= Math.min(w - 1, Math.ceil(cx + Rm)); x++) {
        if (Math.hypot(x - cx, y - cy) <= Rm) ringMask[y * w + x] = 1;
      }
    }
  }

  // A door drawn inside a one-cell rock band reads as rock: such a cell is
  // floor, and a door.
  const passages = new Map();
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (isFloor(i, j)) continue;
      const ns = isFloor(i, j - 1) && isFloor(i, j + 1);
      const ew = isFloor(i - 1, j) && isFloor(i + 1, j);
      if (ns === ew || !drawnDoorInRock(gray, w, L, i, j, ns)) continue;
      floorCell[j * nx + i] = 1;
      passages.set(`${i},${j}`, { i, j, ns, kind: "door" });
    }
  }

  let cellFixes = 0;
  for (const [key, state] of corr.cells) {
    if (state !== "floor" && state !== "solid") continue;
    const [i, j] = key.split(",").map(Number);
    floorCell[j * nx + i] = state === "floor" ? 1 : 0;
    if (state === "solid") passages.delete(key);
    cellFixes++;
  }
  // A door stands between walls: a drawn door whose flank a correction made
  // floor is floor and no door.
  for (const [key, t] of passages) {
    const flanked = t.ns ? !isFloor(t.i - 1, t.j) && !isFloor(t.i + 1, t.j) : !isFloor(t.i, t.j - 1) && !isFloor(t.i, t.j + 1);
    if (!flanked) passages.delete(key);
  }

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!isFloor(i, j) || passages.has(`${i},${j}`)) continue;
      const ns = isFloor(i, j - 1) && isFloor(i, j + 1) && !isFloor(i - 1, j) && !isFloor(i + 1, j);
      const ew = isFloor(i - 1, j) && isFloor(i + 1, j) && !isFloor(i, j - 1) && !isFloor(i, j + 1);
      if (!ns && !ew) continue;
      passages.set(`${i},${j}`, { i, j, ns, kind: throatKind(gray, w, ringMask, L, i, j, ns) });
    }
  }
  let unplaced = 0;
  for (const [key, state] of corr.cells) {
    if (state === "floor" || state === "solid") continue;
    const [i, j] = key.split(",").map(Number);
    const held = passages.get(key);
    if (held) {
      held.kind = state;
      continue;
    }
    const ns = isFloor(i, j - 1) && isFloor(i, j + 1);
    const ew = isFloor(i - 1, j) && isFloor(i + 1, j);
    if (state === "open") continue;
    if (ns === ew) {
      unplaced++;
      continue;
    }
    floorCell[j * nx + i] = 1;
    passages.set(key, { i, j, ns, kind: state });
  }

  // Edge states: a vertical edge (i, j, "w") divides (i-1, j) from (i, j); a
  // horizontal edge (i, j, "n") divides (i, j-1) from (i, j).
  const vEdge = new Uint8Array((nx + 1) * ny);
  const hEdge = new Uint8Array(nx * (ny + 1));
  // Past the lattice's border lies the crop's partial strip. A floor cell on
  // the border is walled there only where that strip is a quarter cell deep
  // or more and mostly rock: a shallower strip is no evidence of a wall, and
  // floor running into it is a room the crop cuts, which the crop's own edge
  // does not close.
  const pastWall = (x0, y0, x1, y1) => {
    x0 = Math.max(0, Math.round(x0));
    y0 = Math.max(0, Math.round(y0));
    x1 = Math.min(w, Math.round(x1));
    y1 = Math.min(h, Math.round(y1));
    if (Math.min(x1 - x0, y1 - y0) < 0.25 * L.pitch) return false;
    let r = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) r += rock[y * w + x];
    return r >= 0.5 * (x1 - x0) * (y1 - y0);
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const wall = i === 0 ? isFloor(0, j) && pastWall(0, L.cellY(j), L.cellX(0), L.cellY(j + 1))
        : i === nx ? isFloor(nx - 1, j) && pastWall(L.cellX(nx), L.cellY(j), w, L.cellY(j + 1))
          : isFloor(i - 1, j) !== isFloor(i, j);
      if (wall) vEdge[j * (nx + 1) + i] = EDGE.wall;
    }
  }
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i < nx; i++) {
      const wall = j === 0 ? isFloor(i, 0) && pastWall(L.cellX(i), 0, L.cellX(i + 1), L.cellY(0))
        : j === ny ? isFloor(i, ny - 1) && pastWall(L.cellX(i), L.cellY(ny), L.cellX(i + 1), h)
          : isFloor(i, j - 1) !== isFloor(i, j);
      if (wall) hEdge[j * nx + i] = EDGE.wall;
    }
  }
  // With `partitions`, an edge between two floor cells is a wall where a
  // partition's ink lies on it. An edge on the mouth of a throat or a drawn door
  // keeps the opening it was read as.
  let partitions, partitionDoors;
  if (opts.partitions) {
    const cfg = { ...PARTITION_DEFAULTS, ...(opts.partitions === true ? {} : opts.partitions) };
    const par = { thick: Math.max(2, Math.round(cfg.thickness * L.pitch)), band: cfg.band * L.pitch };
    const open = (i, j) => isFloor(i, j) && !passages.has(`${i},${j}`);
    // `within` is a page rect; an edge whose middle lies outside it is not read.
    const sx = L.ppx / L.px;
    const sy = L.ppy / L.py;
    const box = cfg.within ? [L.ox + (cfg.within[0] - L.x0) * sx, L.oy + (cfg.within[1] - L.y0) * sy, L.ox + (cfg.within[2] - L.x0) * sx, L.oy + (cfg.within[3] - L.y0) * sy] : null;
    /** @type {(vertical: boolean, i: number, j: number) => boolean} */
    const inside = (vertical, i, j) => {
      if (!box) return true;
      const x = vertical ? L.cellX(i) : (L.cellX(i) + L.cellX(i + 1)) / 2;
      const y = vertical ? (L.cellY(j) + L.cellY(j + 1)) / 2 : L.cellY(j);
      return x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3];
    };
    partitions = 0;
    partitionDoors = 0;
    const doors = [];
    /** @type {(vertical: boolean, i: number, j: number) => void} */
    const read = (vertical, i, j) => {
      const e = vertical ? { vertical, line: L.cellX(i), from: L.cellY(j), to: L.cellY(j + 1) } : { vertical, line: L.cellY(j), from: L.cellX(i), to: L.cellX(i + 1) };
      const { cover, head, tail } = partitionInk(gray, w, h, ringMask, L, e, par);
      if (cover >= cfg.coverage) {
        (vertical ? vEdge : hEdge)[vertical ? j * (nx + 1) + i : j * nx + i] = EDGE.wall;
        partitions++;
      } else if (head >= cfg.stub && tail >= cfg.stub) {
        // A door drawn as a box along the line leaves a stub of partition at
        // either end of the edge; the box is read as a throat is, on a
        // lattice shifted half a cell across it.
        const Ls = vertical ? { ...L, cellX: (k) => L.cellX(k) - L.ppx / 2 } : { ...L, cellY: (k) => L.cellY(k) - L.ppy / 2 };
        const kind = throatKind(gray, w, ringMask, Ls, i, j, !vertical);
        if (kind === "door") doors.push([vertical, i, j]);
      }
    };
    for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) if (open(i - 1, j) && open(i, j) && inside(true, i, j)) read(true, i, j);
    for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) if (open(i, j - 1) && open(i, j) && inside(false, i, j)) read(false, i, j);
    // A door stands between two lengths of its wall: it holds where the partition runs on from both its ends.
    const wallAt = (vertical, i, j) => (vertical ? i >= 0 && i <= nx && j >= 0 && j < ny && vEdge[j * (nx + 1) + i] === EDGE.wall : i >= 0 && i < nx && j >= 0 && j <= ny && hEdge[j * nx + i] === EDGE.wall);
    for (const [vertical, i, j] of doors) {
      if (!(vertical ? wallAt(true, i, j - 1) && wallAt(true, i, j + 1) : wallAt(false, i - 1, j) && wallAt(false, i + 1, j))) continue;
      (vertical ? vEdge : hEdge)[vertical ? j * (nx + 1) + i : j * nx + i] = EDGE.door;
      partitionDoors++;
    }
  }
  // A terrain box's side stands wherever no traced wall does; an edge
  // correction then overrides either.
  for (const [c0, r0, c1, r1] of corr.boxes) {
    for (let i = c0; i < c1; i++) for (const j of [r0, r1]) hEdge[j * nx + i] ||= EDGE.terrain;
    for (let j = r0; j < r1; j++) for (const i of [c0, c1]) vEdge[j * (nx + 1) + i] ||= EDGE.terrain;
  }
  for (const [key, state] of corr.edges) {
    const [si, sj, side] = key.split(",", 3);
    const i = Number(si);
    const j = Number(sj);
    if (side === "w") vEdge[j * (nx + 1) + i] = EDGE[state];
    else hEdge[j * nx + i] = EDGE[state];
  }

  // Along one lattice line, a run of wall edges joins into one segment and a
  // run of terrain into another; each door edge is a segment of its own.
  const walls = [];
  const kindOf = (s) => (s === EDGE.terrain ? { door: DOOR.none, terrain: true } : { door: s === EDGE.secret ? DOOR.secret : s === EDGE.door ? DOOR.door : DOOR.none });
  /** @type {(count: number, stateAt: (k: number) => number, seg: (a: number, b: number) => number[]) => void} */
  const runLine = (count, stateAt, seg) => {
    let from = null;
    let kind = EDGE.open;
    for (let k = 0; k <= count; k++) {
      const s = k < count ? stateAt(k) : EDGE.open;
      if (from !== null && s !== kind) {
        walls.push({ c: seg(from, k), ...kindOf(kind) });
        from = null;
      }
      if ((s === EDGE.wall || s === EDGE.terrain) && from === null) {
        from = k;
        kind = s;
      }
      if (s === EDGE.door || s === EDGE.secret) walls.push({ c: seg(k, k + 1), ...kindOf(s) });
    }
  };
  for (let i = 0; i <= nx; i++) runLine(ny, (j) => vEdge[j * (nx + 1) + i], (a, b) => [L.cellX(i), L.cellY(a), L.cellX(i), L.cellY(b)]);
  for (let j = 0; j <= ny; j++) runLine(nx, (i) => hEdge[j * nx + i], (a, b) => [L.cellX(a), L.cellY(j), L.cellX(b), L.cellY(j)]);

  // An opening is a run of door cells along one wall line, which only
  // asserted cells form, for a traced throat has rock on both flanks. A door
  // box split by a bar is a double door: two leaves on the box's centre line,
  // one from each end of the opening, meeting at the bar. Any other door
  // stands across each cell's middle. A secret door stands on both mouths of
  // its cell, so the wall reads whole from either side.
  const kinds = { door: 0, symbol: 0, secret: 0, open: 0 };
  let splitBoxes = 0;
  const doorAt = (i, j, ns) => {
    const t = passages.get(`${i},${j}`);
    return Boolean(t) && t.kind === "door" && t.ns === ns;
  };
  const middleDoor = (i, j, ns) => {
    const cx = L.cellX(i) + L.ppx / 2;
    const cy = L.cellY(j) + L.ppy / 2;
    walls.push({ c: ns ? [L.cellX(i), cy, L.cellX(i + 1), cy] : [cx, L.cellY(j), cx, L.cellY(j + 1)], door: DOOR.door });
  };
  for (const t of passages.values()) {
    kinds[t.kind] = (kinds[t.kind] ?? 0) + 1;
    if (t.kind === "open") continue;
    const x0 = L.cellX(t.i);
    const y0 = L.cellY(t.j);
    const x1 = L.cellX(t.i + 1);
    const y1 = L.cellY(t.j + 1);
    if (t.kind === "secret") {
      for (const c of t.ns ? [[x0, y0, x1, y0], [x0, y1, x1, y1]] : [[x0, y0, x0, y1], [x1, y0, x1, y1]]) walls.push({ c, door: DOOR.secret });
      continue;
    }
    if (t.kind !== "door") {
      middleDoor(t.i, t.j, t.ns);
      continue;
    }
    if (t.ns ? doorAt(t.i - 1, t.j, true) : doorAt(t.i, t.j - 1, false)) continue;
    let n = 1;
    while (t.ns ? doorAt(t.i + n, t.j, true) : doorAt(t.i, t.j + n, false)) n++;
    const box = splitBox(gray, w, ringMask, L, t.i, t.j, t.ns, n);
    if (box) {
      splitBoxes++;
      const a = t.ns ? x0 : y0;
      const b = t.ns ? L.cellX(t.i + n) : L.cellY(t.j + n);
      const v = box.line;
      for (const [p, q] of [[a, box.bar], [box.bar, b]]) walls.push({ c: t.ns ? [p, v, q, v] : [v, p, v, q], door: DOOR.door });
    } else {
      for (let k = 0; k < n; k++) middleDoor(t.ns ? t.i + k : t.i, t.ns ? t.j : t.j + k, t.ns);
    }
  }

  // Floor regions, joined through their doors (a door cell is a floor cell).
  const comp = new Int32Array(nx * ny).fill(-1);
  const sizes = [];
  for (let s = 0; s < nx * ny; s++) {
    if (comp[s] !== -1 || !floorCell[s]) continue;
    const st = [s];
    comp[s] = sizes.length;
    let n = 0;
    while (st.length) {
      const c = st.pop();
      n++;
      const i = c % nx;
      const j = (c / nx) | 0;
      for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        if (isFloor(a, b) && comp[b * nx + a] === -1) {
          comp[b * nx + a] = sizes.length;
          st.push(b * nx + a);
        }
      }
    }
    sizes.push(n);
  }
  const floorCells = floorCell.reduce((s, v) => s + v, 0);
  return {
    walls,
    digest: {
      cells: nx * ny, floorCells, regions: sizes.length, largestRegion: sizes.length ? Math.max(...sizes) : 0,
      throats: kinds, splitBoxes, labels: rings.length, islandsDropped: isl.dropped, islandsRefused: isl.refused, cellFixes, unplaced,
      ...(partitions === undefined ? {} : { partitions, partitionDoors }),
    },
  };
}

/* ---------------------------------------------------------------------------
 * contour mode
 * ------------------------------------------------------------------------- */

/**
 * The floor kept to what the `fill` points name: each point names the floor component it stands
 * in (or the nearest floor within a tenth of a cell), and every floor component no point names
 * becomes rock. No point, no change. Returns how many points named a component and how many
 * stood on no floor.
 * @param {Uint8Array} rock
 * @param {number} w
 * @param {number} h
 * @param {[number, number][]} fills
 * @param {number} pitch
 */
function fillFloor(rock, w, h, fills, pitch) {
  if (!fills.length) return {};
  const { lab } = components(rock, w, h, 0);
  const keep = new Set();
  let unplaced = 0;
  const reach = Math.max(1, Math.round(0.1 * pitch));
  for (const [fx, fy] of fills) {
    const x = Math.round(fx);
    const y = Math.round(fy);
    let id = -1;
    for (let d = 0; d <= reach && id < 0; d++) {
      for (let dy = -d; dy <= d && id < 0; dy++) {
        for (let dx = -d; dx <= d && id < 0; dx++) {
          const X = x + dx;
          const Y = y + dy;
          if (X >= 0 && Y >= 0 && X < w && Y < h && lab[Y * w + X] >= 0) id = lab[Y * w + X];
        }
      }
    }
    if (id < 0) unplaced++;
    else keep.add(id);
  }
  for (let i = 0; i < rock.length; i++) if (!rock[i] && !keep.has(lab[i])) rock[i] = 1;
  return { fills: keep.size, fillsUnplaced: unplaced };
}

/**
 * Each `along` restates the stretch of one traced outline between the two outline segments nearest
 * its ends, each within half a cell, as its kind: the shorter way round the loop, by length. The
 * stretch is the page's own edge; the points only say where it starts and stops. An end with no
 * outline that near, or ends on two loops, restates nothing. Returns how many stretches were
 * restated and how many were not.
 */
function restateAlong(walls, alongs, pitch) {
  if (!alongs.length) return {};
  let restated = 0;
  let missed = 0;
  for (const { a, b, is } of alongs) {
    /** @type {(p: number[]) => (TracedWall & {loop: number, k: number}) | null} */
    const near = (p) => {
      let best = -1;
      let d = 0.5 * pitch;
      walls.forEach((s, i) => { const e = pointToSegment(p[0], p[1], s.c); if (e <= d) { d = e; best = i; } });
      return best < 0 ? null : walls[best];
    };
    const sa = near(a);
    const sb = near(b);
    if (!sa || sa.loop !== sb?.loop) { missed++; continue; }
    const ring = walls.filter((s) => s.loop === sa.loop).sort((p, q) => p.k - q.k);
    const ia = ring.indexOf(sa);
    const ib = ring.indexOf(sb);
    const len = (s) => Math.hypot(s.c[2] - s.c[0], s.c[3] - s.c[1]);
    const fwd = [];
    const back = [];
    for (let i = ia; ; i = (i + 1) % ring.length) { fwd.push(ring[i]); if (i === ib) break; }
    for (let i = ia; ; i = (i - 1 + ring.length) % ring.length) { back.push(ring[i]); if (i === ib) break; }
    const pick = fwd.reduce((n, s) => n + len(s), 0) <= back.reduce((n, s) => n + len(s), 0) ? fwd : back;
    for (const s of pick) s[is] = true;
    restated++;
  }
  return { alongRestated: restated, alongMissed: missed };
}

/**
 * The floor's outlines as closed loops of pixel-corner points, floor kept on
 * the left. Each loop walks the cracks between floor and rock pixels, turning
 * left before straight before right, so two rooms touching at a corner stay
 * two loops.
 * @param {Uint8Array} rock
 * @param {number} w
 * @param {number} h
 * @returns {number[][][]}
 */
function floorLoops(rock, w, h) {
  const W = w + 1;
  const isFloor = (x, y) => x >= 0 && y >= 0 && x < w && y < h && !rock[y * w + x];
  const out = new Map();
  const add = (x0, y0, x1, y1) => {
    const k = y0 * W + x0;
    let a = out.get(k);
    if (!a) out.set(k, (a = []));
    a.push([x1, y1]);
  };
  for (let y = 0; y <= h; y++) {
    for (let x = 0; x <= w; x++) {
      if (x < w) {
        const up = isFloor(x, y - 1);
        const dn = isFloor(x, y);
        if (up !== dn) dn ? add(x + 1, y, x, y) : add(x, y, x + 1, y);
      }
      if (y < h) {
        const lf = isFloor(x - 1, y);
        const rt = isFloor(x, y);
        if (lf !== rt) rt ? add(x, y, x, y + 1) : add(x, y + 1, x, y);
      }
    }
  }
  const loops = [];
  for (const [k0, list0] of out) {
    while (list0.length) {
      const sx = k0 % W;
      const sy = (k0 / W) | 0;
      const pts = [[sx, sy]];
      let [nx, ny] = list0.pop();
      let dx = nx - sx;
      let dy = ny - sy;
      let guard = 0;
      while (!(nx === sx && ny === sy) && guard++ < 1e7) {
        pts.push([nx, ny]);
        const cand = out.get(ny * W + nx);
        if (!cand?.length) break;
        let pick = -1;
        for (const [ex, ey] of [[dy, -dx], [dx, dy], [-dy, dx]]) {
          pick = cand.findIndex(([cx, cy]) => cx - nx === ex && cy - ny === ey);
          if (pick >= 0) break;
        }
        if (pick < 0) pick = 0;
        const [qx, qy] = cand.splice(pick, 1)[0];
        dx = qx - nx;
        dy = qy - ny;
        nx = qx;
        ny = qy;
      }
      loops.push(pts);
    }
  }
  return loops;
}

/**
 * The doors a contour plan draws: a light rectangle about a third to one
 * cell long, standing on floor, with rock within a quarter cell of both ends
 * and floor beyond both long sides. A door stands in a passage; a light
 * sliver between a rock edge and a grid line has rock on one side.
 * @param {Uint8Array} gray
 * @param {Uint8Array} rock
 * @param {number} w
 * @param {number} h
 * @param {number} pitch
 */
function contourDoors(gray, rock, w, h, pitch) {
  const light = new Uint8Array(w * h);
  for (let i = 0; i < light.length; i++) light[i] = gray[i] >= INK ? 1 : 0;
  const { comps } = components(light, w, h, 1);
  const rockAt = (x, y) => x >= 0 && y >= 0 && x < w && y < h && rock[y * w + x];
  const reach = Math.round(0.25 * pitch);
  const doors = [];
  for (const c of comps) {
    const bw = c.maxx - c.minx + 1;
    const bh = c.maxy - c.miny + 1;
    const long = Math.max(bw, bh);
    const short = Math.min(bw, bh);
    if (long < 0.3 * pitch || long > pitch || short < 0.08 * pitch || short > 0.5 * pitch) continue;
    if (long / short < 1.6 || c.area / (bw * bh) < 0.6) continue;
    const cx = (c.minx + c.maxx) >> 1;
    const cy = (c.miny + c.maxy) >> 1;
    if (rock[cy * w + cx]) continue;
    const horiz = bw >= bh;
    let endA = false;
    let endB = false;
    for (let d = 1; d <= reach; d++) {
      if (horiz) {
        endA ||= rockAt(c.minx - d, cy);
        endB ||= rockAt(c.maxx + d, cy);
      } else {
        endA ||= rockAt(cx, c.miny - d);
        endB ||= rockAt(cx, c.maxy + d);
      }
    }
    const side = Math.round(short / 2 + 0.3 * pitch);
    const passage = horiz ? !rockAt(cx, cy - side) && !rockAt(cx, cy + side) : !rockAt(cx - side, cy) && !rockAt(cx + side, cy);
    if (endA && endB && passage) doors.push({ c: horiz ? [c.minx, cy, c.maxx + 1, cy] : [cx, c.miny, cx, c.maxy + 1], door: DOOR.door });
  }
  return doors;
}

/**
 * The doors a plan that cuts its paper draws: a box of paper, a third of a cell to a cell long, with
 * rock or ink within a quarter cell of both ends and the floor's tint beyond both long sides. Read
 * before the paper is cut; each door's own paper is marked in `keep`.
 * @param {Uint8Array} gray
 * @param {Uint8Array} rock
 * @param {number} w
 * @param {number} h
 * @param {number} pitch
 */
function paperDoors(gray, rock, w, h, pitch, zone, keep) {
  const light = new Uint8Array(w * h);
  for (let i = 0; i < light.length; i++) light[i] = gray[i] >= zone.at[zone.map[i]].paper ? 1 : 0;
  const { lab, comps } = components(light, w, h, 1);
  const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && (rock[y * w + x] || gray[y * w + x] < INK);
  // The floor's tint is a field of it: a box a fifth of a cell wide, almost none of it paper or ink,
  // where hatching mixes the two.
  const r = Math.max(1, Math.round(0.1 * pitch));
  const tint = (x, y) => {
    let n = 0;
    let off = 0;
    for (let j = y - r; j <= y + r; j++) {
      for (let i = x - r; i <= x + r; i++) {
        n++;
        if (i < 0 || j < 0 || i >= w || j >= h || rock[j * w + i] || light[j * w + i] || gray[j * w + i] < INK) off++;
      }
    }
    return off <= 0.15 * n;
  };
  const reach = Math.round(0.25 * pitch);
  const doors = [];
  const kept = new Set();
  for (const c of comps) {
    const bw = c.maxx - c.minx + 1;
    const bh = c.maxy - c.miny + 1;
    const long = Math.max(bw, bh);
    const short = Math.min(bw, bh);
    if (long < 0.3 * pitch || long > 1.25 * pitch || short < 0.08 * pitch || short > 0.5 * pitch) continue;
    if (long / short < 1.6 || c.area / (bw * bh) < 0.5) continue;
    const cx = (c.minx + c.maxx) >> 1;
    const cy = (c.miny + c.maxy) >> 1;
    const horiz = bw >= bh;
    let endA = false;
    let endB = false;
    for (let d = 1; d <= reach; d++) {
      endA ||= horiz ? solid(c.minx - d, cy) : solid(cx, c.miny - d);
      endB ||= horiz ? solid(c.maxx + d, cy) : solid(cx, c.maxy + d);
    }
    const side = Math.round(short / 2 + 0.3 * pitch);
    const passage = horiz ? tint(cx, cy - side) && tint(cx, cy + side) : tint(cx - side, cy) && tint(cx + side, cy);
    if (!endA || !endB || !passage) continue;
    doors.push({ c: horiz ? [c.minx, cy, c.maxx + 1, cy] : [cx, c.miny, cx, c.maxy + 1], door: DOOR.door });
    kept.add(c.id);
  }
  for (let i = 0; i < keep.length; i++) if (light[i] && kept.has(lab[i])) keep[i] = 1;
  return doors;
}

/**
 * Close a rock mask in place by a square of radius `e`: paper narrower than
 * the square between two rocks becomes rock. Outside the crop is rock, as
 * `cleanRock` counts it, so rock running off the crop's edge is not eaten
 * back from that edge.
 * @param {Uint8Array} rock
 * @param {number} w
 * @param {number} h
 * @param {number} e
 */
function closeRock(rock, w, h, e) {
  const W = w + 2 * e;
  const H = h + 2 * e;
  const pad = new Uint8Array(W * H).fill(1);
  for (let y = 0; y < h; y++) pad.set(rock.subarray(y * w, (y + 1) * w), (y + e) * W + e);
  const shut = morph(morph(pad, W, H, e, false), W, H, e, true);
  for (let y = 0; y < h; y++) rock.set(shut.subarray((y + e) * W + e, (y + e) * W + e + w), y * w);
}

/**
 * hatch mode: contour mode over rock cleared of `HATCH_SPECK` marks and closed by `HATCH_CLOSE`.
 * @type {typeof traceContour}
 */
const traceHatch = (gray, w, h, threshold, L, corr) => traceContour(gray, w, h, threshold, L, corr, { close: HATCH_CLOSE, speck: HATCH_SPECK });

/**
 * contour mode: walls on the floor's own outline, snapped to grid lines where
 * they run along one. A `close` share closes the rock first (`closeRock`),
 * once each rock under a `speck` share of a cell's area is floor, and before
 * islands are judged on it.
 * @param {Uint8Array} gray
 * @param {number} w
 * @param {number} h
 * @param {number} threshold
 * @param {Lattice} L
 */
function traceContour(gray, w, h, threshold, L, corr, { close = 0, speck = 0 } = {}) {
  /** @type {import("./wall-marks.mjs").Zone | null} */
  const zone = corr.zone ? { ...corr.zone, at: corr.zone.at.map((z) => ({ close, ...z })) } : null;
  const read = zone ? clearMarks({ gray, w, h, pitch: L.pitch, zone }, (ink) => components(ink, w, h, 1)) : gray;
  let rock = rockMask(read, w, h, threshold, L.pitch, zone);
  const dropSpecks = (mask, share) => {
    if (!share) return mask;
    const { lab, comps } = components(mask, w, h, 1);
    const kill = new Uint8Array(comps.length);
    for (const c of comps) if (c.area < share * L.pitch * L.pitch) kill[c.id] = 1;
    for (let i = 0; i < mask.length; i++) if (mask[i] && kill[lab[i]]) mask[i] = 0;
    return mask;
  };
  const shut = (mask, share) => {
    if (share) closeRock(mask, w, h, Math.max(1, Math.round(share * L.pitch)));
    return mask;
  };
  /** @type {{c: import("./wall-marks.mjs").Segment, door: number}[]} */
  let paperDoorList = [];
  let doorBoxes = null;
  if (zone) {
    dropSpecks(rock, speck);
    // Blank page is rock: read per pixel, after the specks are dropped, so a patch of paper between
    // strokes holds the strokes' rock together for the close.
    // A door is a light box drawn in a passage: found on the mask before the paper is cut, it
    // keeps its own paper as floor through the cut and the close.
    const keep = new Uint8Array(rock.length);
    doorBoxes = keep;
    paperDoorList = paperDoors(read, rock, w, h, L.pitch, zone, keep);
    cutPaper(rock, { gray: read, w, h, pitch: L.pitch, zone }, keep, (mask, by) => morph(mask, w, h, by, false));
    rock = perZone(zone, rock, (z) => z.close, shut);
    for (let i = 0; i < rock.length; i++) if (keep[i]) rock[i] = 0;
  } else {
    dropSpecks(rock, speck);
    shut(rock, close);
  }
  const isl = cleanRock(rock, w, h, L.pitch, { ...corr, doorBoxes });
  let cellFixes = 0;
  for (const [key, state] of corr.cells) {
    if (state !== "floor" && state !== "solid") continue;
    const [i, j] = key.split(",").map(Number);
    const v = state === "solid" ? 1 : 0;
    for (let y = Math.max(0, Math.round(L.cellY(j))); y < Math.min(h, Math.round(L.cellY(j + 1))); y++) {
      for (let x = Math.max(0, Math.round(L.cellX(i))); x < Math.min(w, Math.round(L.cellX(i + 1))); x++) rock[y * w + x] = v;
    }
    cellFixes++;
  }
  const dashed = dashedLines(corr.dashes.length ? components(Uint8Array.from(gray, (g) => (g < threshold ? 1 : 0)), w, h, 1) : { lab: new Int32Array(), comps: [] }, { w, h, pitch: L.pitch }, /** @type {[number, number][]} */ (corr.dashes));
  for (const pts of dashed.lines) paintStroke(rock, w, h, { pts, wide: DASH_WALL }, 1, L.pitch);
  for (const paint of corr.rockPaints) paintStroke(rock, w, h, paint, 1, L.pitch);
  if (zone) openDoors({ rock, w, h, pitch: L.pitch }, zone, paperDoorList, corr.lines);
  const filled = fillFloor(rock, w, h, corr.fills, L.pitch);
  /**
   * Where places name the floor, a door or line of another storey on the same drawing has none by it.
   * @type {(l: {c: number[], terrain?: boolean}) => boolean}
   */
  const standsBy = (l) => corr.fills.length === 0 || l.terrain === true || floorBy(/** @type {Uint8Array} */ (rock), w, h, l.c, LINE_FLOOR * L.pitch);
  corr.lines = corr.lines.filter(standsBy);
  const pointed = pointDoors({ rock, w, h, pitch: L.pitch }, corr.doorPoints, (at) => paperDoorList.find((d) => pointToSegment(...at, d.c) <= DOOR_NEAR * L.pitch));
  corr.lines.push(...pointed.lines);
  const eps = Math.max(1.5, 0.045 * L.pitch);
  const segs = [];
  let loops = 0;
  // The crop's own edge is no wall: an outline running along the render's
  // border is floor the crop cuts. Simplifying can drop the corner where the
  // outline leaves the border, so a segment runs along it when both its ends
  // lie within the simplifying tolerance of one edge.
  /** @type {(a: number[], b: number[]) => boolean} */
  const onBorder = ([ax, ay], [bx, by]) => Math.max(ax, bx) <= eps || Math.min(ax, bx) >= w - eps || Math.max(ay, by) <= eps || Math.min(ay, by) >= h - eps;
  for (const loop of floorLoops(rock, w, h)) {
    if (loop.length < 2 * L.pitch) continue;
    loops++;
    let far = 0;
    let fd = -1;
    for (let i = 0; i < loop.length; i++) {
      const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]);
      if (d > fd) { fd = d; far = i; }
    }
    const a = simplify(loop.slice(0, far + 1), eps);
    const b = simplify(loop.slice(far).concat([loop[0]]), eps);
    const poly = a.concat(b.slice(1));
    for (let i = 0; i + 1 < poly.length; i++) if (!onBorder(poly[i], poly[i + 1])) segs.push([...poly[i], ...poly[i + 1], loops, i]);
  }
  const tol = 0.12 * L.pitch;
  const snapX = (x) => {
    const g = L.ox + Math.round((x - L.ox) / L.ppx) * L.ppx;
    return Math.abs(g - x) <= tol ? g : x;
  };
  const snapY = (y) => {
    const g = L.oy + Math.round((y - L.oy) / L.ppy) * L.ppy;
    return Math.abs(g - y) <= tol ? g : y;
  };
  // Construction laid as drawn keeps its tilt, so nothing of it is carried to a grid line.
  const snap = (x, y) => (corr.built(x, y) === "straight" ? [x, y] : [snapX(x), snapY(y)]);
  let walls = segs
    .map(([x0, y0, x1, y1, loop, k]) => ({ c: [...snap(x0, y0), ...snap(x1, y1)], door: DOOR.none, loop, k }))
    .filter(({ c }) => Math.hypot(c[2] - c[0], c[3] - c[1]) >= 1);
  const restated = restateAlong(walls, corr.alongs, L.pitch);
  walls = walls.map(({ loop, k, ...rest }) => rest);
  // A zone that cuts its paper reads its doors before the cut, and the doors read off the final mask count
  // only outside the cut zones; without a zone the final mask is the only read.
  /** @type {(x: number, y: number) => boolean} */
  const cut = (x, y) => zone && zone.at[zone.map[Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))]].paper <= 255;
  const drawnDoors = zone ? [...paperDoorList, ...contourDoors(gray, rock, w, h, L.pitch).filter((d) => !cut((d.c[0] + d.c[2]) / 2, (d.c[1] + d.c[3]) / 2))] : contourDoors(gray, rock, w, h, L.pitch);
  walls.push(...drawnDoors.filter(standsBy));

  // A dropped door is the drawn door nearest the correction's point, within
  // half a cell; a point with none that near drops nothing.
  let doorsDropped = 0;
  for (const [px, py] of corr.doorDrops) {
    let best = -1;
    let near = 0.5 * L.pitch;
    walls.forEach((s, k) => {
      if (!s.door) return;
      const d = pointToSegment(px, py, s.c);
      if (d <= near) {
        near = d;
        best = k;
      }
    });
    if (best < 0) continue;
    walls.splice(best, 1);
    doorsDropped++;
  }

  // A door asserted on a cell lies across it, perpendicular to the axis whose
  // two neighbours hold more floor; a secret door lies on both mouths of the
  // cell instead, so the wall reads whole from either side. A cell that is
  // itself rock (a door drawn as dark ink) has the outline running along both
  // its mouths: the outline is cut there, over the cell's width alone, and
  // the cell's flanks stand as walls where rock lies beyond them, so the
  // passage is closed at its sides. The outline elsewhere is left as traced.
  let unplaced = 0;
  const floorShare = (i, j) => {
    let f = 0;
    let n = 0;
    for (let y = Math.max(0, Math.round(L.cellY(j))); y < Math.min(h, Math.round(L.cellY(j + 1))); y++) {
      for (let x = Math.max(0, Math.round(L.cellX(i))); x < Math.min(w, Math.round(L.cellX(i + 1))); x++) { n++; if (!rock[y * w + x]) f++; }
    }
    return n ? f / n : 0;
  };
  for (const [key, state] of corr.cells) {
    if (state !== "door" && state !== "secret") continue;
    const [i, j] = key.split(",").map(Number);
    const nsFloor = floorShare(i, j - 1) + floorShare(i, j + 1);
    const ewFloor = floorShare(i - 1, j) + floorShare(i + 1, j);
    if (nsFloor === ewFloor) {
      unplaced++;
      continue;
    }
    const ns = nsFloor > ewFloor;
    const x0 = L.cellX(i);
    const y0 = L.cellY(j);
    const x1 = L.cellX(i + 1);
    const y1 = L.cellY(j + 1);
    const inCell = ({ c }) => c[0] >= x0 && c[0] <= x1 && c[2] >= x0 && c[2] <= x1 && c[1] >= y0 && c[1] <= y1 && c[3] >= y0 && c[3] <= y1;
    walls = walls.filter((s) => !(s.door && inCell(s)));
    if (floorShare(i, j) < 0.5) {
      const band = 0.1 * L.pitch;
      const mouths = ns ? [[x0, y0 - band, x1, y0 + band], [x0, y1 - band, x1, y1 + band]] : [[x0 - band, y0, x0 + band, y1], [x1 - band, y0, x1 + band, y1]];
      for (const m of mouths) walls = walls.flatMap((s) => (s.door ? [s] : cutBox(s, ...m)));
      const flanks = ns
        ? [[i - 1, j, [x0, y0, x0, y1]], [i + 1, j, [x1, y0, x1, y1]]]
        : [[i, j - 1, [x0, y0, x1, y0]], [i, j + 1, [x0, y1, x1, y1]]];
      for (const [fi, fj, c] of flanks) if (floorShare(fi, fj) < 0.5) walls.push({ c, door: DOOR.none });
    }
    const cx = x0 + L.ppx / 2;
    const cy = y0 + L.ppy / 2;
    const across = state === "secret"
      ? (ns ? [[x0, y0, x1, y0], [x0, y1, x1, y1]] : [[x0, y0, x0, y1], [x1, y0, x1, y1]])
      : [ns ? [x0, cy, x1, cy] : [cx, y0, cx, y1]];
    for (const c of across) walls.push({ c, door: doorOf(state) });
  }
  // Simplifying and snapping move the outline off the drawn jambs, so a door
  // can stop short of its wall; it is closed against the outline before any
  // cell or edge correction opens a loop.
  const outline = walls.filter((s) => !s.door);
  walls = walls.map((s) => (s.door ? closeDoor(s, outline, 0.25 * L.pitch, 0.02 * L.pitch) : s));
  walls = correctSegments([...walls, ...boxSides(L, corr.boxes)], L, corr);
  return {
    walls,
    outline,
    digest: { cells: L.cols * L.rows, loops, islandsDropped: isl.dropped, islandsRefused: isl.refused, doorsDropped, doorsUnread: pointed.unread, dashesUnread: dashed.missed, cellFixes, unplaced, ...filled, ...restated },
  };
}

/* ---------------------------------------------------------------------------
 * stroke mode
 * ------------------------------------------------------------------------- */

/**
 * Zhang–Suen thinning of a mask to a one-pixel skeleton, in place.
 * @param {Uint8Array} sk
 * @param {number} w
 * @param {number} h
 */
function thin(sk, w, h) {
  const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? sk[y * w + x] : 0);
  const del = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (const pass of [0, 1]) {
      del.length = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (!sk[y * w + x]) continue;
          const p2 = at(x, y - 1);
          const p3 = at(x + 1, y - 1);
          const p4 = at(x + 1, y);
          const p5 = at(x + 1, y + 1);
          const p6 = at(x, y + 1);
          const p7 = at(x - 1, y + 1);
          const p8 = at(x - 1, y);
          const p9 = at(x - 1, y - 1);
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let A = 0;
          for (let k = 0; k < 8; k++) if (!seq[k] && seq[k + 1]) A++;
          if (A !== 1) continue;
          const keep = pass === 0 ? p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0 : p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0;
          if (!keep) del.push(y * w + x);
        }
      }
      for (const q of del) sk[q] = 0;
      if (del.length) changed = true;
    }
  }
  return sk;
}

/**
 * How deep each stroke pixel lies in its stroke: the chamfer distance, in
 * pixels, to the nearest pixel off it. At a skeleton pixel it is half the
 * stroke's width there.
 * @param {Uint8Array} mask
 * @param {number} w
 * @param {number} h
 */
function strokeDepth(mask, w, h) {
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 1e9 : 0;
  const D = Math.SQRT2;
  const at = (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? d[y * w + x] : 0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + D, at(x + 1, y - 1) + D);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + D, at(x - 1, y + 1) + D);
    }
  }
  return d;
}

/**
 * A skeleton as a graph. Pixels with other than two skeleton neighbours are
 * nodes, and nodes that touch are one node at their centroid, so a junction
 * or a staircase corner is one point every path through it ends on. Each
 * path runs from node to node (`a`, `b`, node ids) as pixel points, its ends
 * on the nodes' centroids; a ring with no node is a closed path of its own
 * (`a` and `b` -1).
 * @param {Uint8Array} sk
 * @param {number} w
 * @param {number} h
 * @returns {{nodes: {x: number, y: number, px: number[]}[], paths: {a: number, b: number, pts: number[][], closed: boolean}[]}}
 */
function strokeGraph(sk, w, h) {
  const nb = (q) => {
    const x = q % w;
    const y = (q / w) | 0;
    const out = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const X = x + dx;
        const Y = y + dy;
        if (X >= 0 && Y >= 0 && X < w && Y < h && sk[Y * w + X]) out.push(Y * w + X);
      }
    }
    return out;
  };
  const deg = new Uint8Array(w * h);
  for (let q = 0; q < sk.length; q++) if (sk[q]) deg[q] = nb(q).length;
  const node = new Int32Array(w * h).fill(-1);
  const nodes = [];
  for (let q = 0; q < sk.length; q++) {
    if (!sk[q] || deg[q] === 2 || node[q] >= 0) continue;
    const id = nodes.length;
    const px = [q];
    node[q] = id;
    for (let k = 0; k < px.length; k++) {
      for (const n of nb(px[k])) {
        if (deg[n] === 2 || node[n] >= 0) continue;
        node[n] = id;
        px.push(n);
      }
    }
    let sx = 0;
    let sy = 0;
    for (const p of px) {
      sx += p % w;
      sy += (p / w) | 0;
    }
    nodes.push({ x: sx / px.length, y: sy / px.length, px });
  }
  const seen = new Uint8Array(w * h);
  const xy = (q) => [q % w, (q / w) | 0];
  const paths = [];
  for (const [id, n] of nodes.entries()) {
    for (const q of n.px) {
      for (const n0 of nb(q)) {
        if (deg[n0] !== 2 || seen[n0]) continue;
        const pts = [[n.x, n.y]];
        let prev = q;
        let cur = n0;
        while (deg[cur] === 2 && !seen[cur]) {
          seen[cur] = 1;
          pts.push(xy(cur));
          const next = nb(cur).find((z) => z !== prev);
          prev = cur;
          cur = next;
        }
        const b = node[cur];
        if (b < 0) continue;
        pts.push([nodes[b].x, nodes[b].y]);
        paths.push({ a: id, b, pts, closed: false });
      }
    }
  }
  for (let q = 0; q < sk.length; q++) {
    if (!sk[q] || deg[q] !== 2 || seen[q]) continue;
    const pts = [];
    let prev = nb(q)[0];
    let cur = q;
    while (!seen[cur]) {
      seen[cur] = 1;
      pts.push(xy(cur));
      const next = nb(cur).find((z) => z !== prev);
      prev = cur;
      cur = next;
    }
    pts.push(pts[0]);
    paths.push({ a: -1, b: -1, pts, closed: true });
  }
  return { nodes, paths };
}

/** A polyline's length. */
const polyLength = (pts) => {
  let n = 0;
  for (let i = 1; i < pts.length; i++) n += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return n;
};

/** The least area, in cells squared, of a paper component that is a drawn door's box alone. */
const BOX_AREA = 0.012;

/** The least area of one leaf of a split box, in cells squared; a leaf this small stands only beside its other. */
const LEAF_AREA = 0.004;

/**
 * The doors a stroke plan draws: a box of paper closed by its outline, set
 * across a wall line. A paper component (at the stroke's own cut) is a box
 * shape when it fills most of a rectangle a fifth of a cell to two and a
 * half cells long and under half a cell across; an elongated one is read
 * along its principal axis, so a box drawn at an angle stands at its angle,
 * and a near-square one along each axis of the page. Two shapes end to end
 * on one line, a bar's width apart, are one box split by its bar, and a half
 * of such a pair may be smaller than a shape alone may be: a double door's
 * leaf drawn as a sliver of paper reads only beside its other leaf. A box
 * stands as a door when a wall lies within a third of a cell beyond both of
 * its ends and floor beyond both of its long sides: a bed, a bench or a table
 * against a wall has the wall along a long side, and an archway is floor that
 * never closes. Each box is its centre, its unit axis `u`, its half length
 * `hl` and half width `hw`, whether a bar splits it, and where its bar
 * stands when one does.
 * @param {Uint8Array} gray
 * @param {Uint8Array} thick
 * @param {number} w
 * @param {number} h
 * @param {number} cut
 * @param {Lattice} L
 * @returns {{c: number[], u: number[], hl: number, hw: number, split: boolean, bar?: number[]}[]}
 */
function drawnBoxes(gray, thick, w, h, cut, L) {
  const pitch = L.pitch;
  // Paper at the stroke's cut. A lattice line drawn one pixel thin across
  // paper is paper too, so a box the lattice crosses stays one box; then the
  // paper is eroded by a pixel, so an outline the render drew thin still
  // closes its box.
  const paper = new Uint8Array(w * h);
  for (let i = 0; i < paper.length; i++) paper[i] = gray[i] >= cut ? 1 : 0;
  const isPaper = (x, y) => x >= 0 && y >= 0 && x < w && y < h && gray[y * w + x] >= cut;
  for (let k = Math.ceil(-L.ox / L.ppx); L.cellX(k) < w; k++) {
    const gx = L.cellX(k);
    for (let x = Math.max(0, Math.ceil(gx - 1)); x <= Math.min(w - 1, Math.floor(gx + 1)); x++) {
      for (let y = 0; y < h; y++) if (!paper[y * w + x] && isPaper(x - 1, y) && isPaper(x + 1, y)) paper[y * w + x] = 1;
    }
  }
  for (let k = Math.ceil(-L.oy / L.ppy); L.cellY(k) < h; k++) {
    const gy = L.cellY(k);
    for (let y = Math.max(0, Math.ceil(gy - 1)); y <= Math.min(h - 1, Math.floor(gy + 1)); y++) {
      for (let x = 0; x < w; x++) if (!paper[y * w + x] && isPaper(x, y - 1) && isPaper(x, y + 1)) paper[y * w + x] = 1;
    }
  }
  const light = morph(paper, w, h, 1, true);
  const { lab, comps } = components(light, w, h, 1);
  const sums = new Map();
  for (const c of comps) {
    const bw = c.maxx - c.minx + 1;
    const bh = c.maxy - c.miny + 1;
    if (Math.max(bw, bh) < 0.15 * pitch || Math.max(bw, bh) > 2.6 * pitch || c.area > 1.2 * pitch * pitch || c.area < LEAF_AREA * pitch * pitch) continue;
    sums.set(c.id, { small: c.area < BOX_AREA * pitch * pitch, id: c.id, n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0, px: [] });
  }
  for (let i = 0; i < lab.length; i++) {
    const m = sums.get(lab[i]);
    if (!m) continue;
    const x = i % w;
    const y = (i / w) | 0;
    m.n++;
    m.sx += x;
    m.sy += y;
    m.sxx += x * x;
    m.syy += y * y;
    m.sxy += x * y;
    m.px.push(i);
  }
  const shapes = [];
  for (const m of sums.values()) {
    const cx = m.sx / m.n;
    const cy = m.sy / m.n;
    const vxx = m.sxx / m.n - cx * cx;
    const vyy = m.syy / m.n - cy * cy;
    const vxy = m.sxy / m.n - cx * cy;
    const spread = Math.sqrt((vxx - vyy) ** 2 + 4 * vxy * vxy);
    const ratio = Math.sqrt((vxx + vyy + spread) / Math.max(1e-9, vxx + vyy - spread));
    const ang = 0.5 * Math.atan2(2 * vxy, vxx - vyy);
    for (const u of ratio >= 1.4 ? [[Math.cos(ang), Math.sin(ang)]] : [[1, 0], [0, 1]]) {
      let a0 = Infinity;
      let a1 = -Infinity;
      let b0 = Infinity;
      let b1 = -Infinity;
      for (const i of m.px) {
        const dx = (i % w) - cx;
        const dy = ((i / w) | 0) - cy;
        const a = dx * u[0] + dy * u[1];
        const b = -dx * u[1] + dy * u[0];
        if (a < a0) a0 = a;
        if (a > a1) a1 = a;
        if (b < b0) b0 = b;
        if (b > b1) b1 = b;
      }
      // The erosion took a pixel off every side; it is given back here.
      const len = a1 - a0 + 3;
      const wid = b1 - b0 + 3;
      if (len < 0.2 * pitch || len > 2.5 * pitch || wid < 0.06 * pitch || wid > 0.5 * pitch || m.n < 0.6 * (len - 2) * (wid - 2)) continue;
      const c = [cx + u[0] * (a0 + a1) / 2 - u[1] * (b0 + b1) / 2, cy + u[1] * (a0 + a1) / 2 + u[0] * (b0 + b1) / 2];
      shapes.push({ c, u, hl: len / 2, hw: wid / 2, split: false, small: m.small, comps: [m.id] });
    }
  }
  const merged = [];
  for (let i = 0; i < shapes.length; i++) {
    for (let j = i + 1; j < shapes.length; j++) {
      const A = shapes[i];
      const B = shapes[j];
      if (A.comps[0] === B.comps[0] || Math.abs(A.u[0] * B.u[0] + A.u[1] * B.u[1]) < 0.97) continue;
      const dx = B.c[0] - A.c[0];
      const dy = B.c[1] - A.c[1];
      const along = dx * A.u[0] + dy * A.u[1];
      const across = Math.abs(-dx * A.u[1] + dy * A.u[0]);
      const bar = Math.abs(along) - A.hl - B.hl;
      if (across > 0.1 * pitch || bar < -1 || bar > 0.15 * pitch || Math.abs(A.hw - B.hw) > 0.35 * Math.max(A.hw, B.hw)) continue;
      const s = Math.sign(along) || 1;
      const lo = -A.hl;
      const hi = Math.abs(along) + B.hl;
      const mid = (lo + hi) / 2;
      const gap = (A.hl + Math.abs(along) - B.hl) / 2;
      const at = (t) => [A.c[0] + A.u[0] * s * t, A.c[1] + A.u[1] * s * t];
      merged.push({ c: at(mid), u: A.u, hl: (hi - lo) / 2, hw: Math.max(A.hw, B.hw), split: true, bar: at(gap), comps: [A.comps[0], B.comps[0]] });
    }
  }
  const wallAt = (x, y) => {
    x = Math.round(x);
    y = Math.round(y);
    return x >= 0 && y >= 0 && x < w && y < h && thick[y * w + x] === 1;
  };
  const stands = ({ c, u, hl, hw }) => {
    const n = [-u[1], u[0]];
    const at = (a, b) => [c[0] + u[0] * a + n[0] * b, c[1] + u[1] * a + n[1] * b];
    const reach = Math.round(0.33 * pitch);
    const endWall = (sgn) => {
      for (let d = 1; d <= reach; d++) {
        for (const b of [-0.5 * hw, 0, 0.5 * hw]) if (wallAt(...at(sgn * (hl + d), b))) return true;
      }
      return false;
    };
    const side = hw + Math.max(3, 0.12 * pitch);
    const floorSide = (sgn) => [-0.5, 0, 0.5].every((f) => !wallAt(...at(f * hl, sgn * side)));
    return endWall(1) && endWall(-1) && floorSide(1) && floorSide(-1);
  };
  const used = new Set();
  const boxes = [];
  for (const b of [...merged, ...shapes.filter((s) => !s.small)]) {
    if (b.comps.some((id) => used.has(id)) || !stands(b)) continue;
    for (const id of b.comps) used.add(id);
    boxes.push({ c: b.c, u: b.u, hl: b.hl, hw: b.hw, split: b.split, bar: b.bar });
  }
  return boxes;
}

/** A window's throat is no wider than this share of a cell. */
const WINDOW_WIDTH = 0.5;

/** Each jamb of a window runs on along its throat at least this share of a cell... */
const WINDOW_JAMB = 0.4;

/** ...and at least this many times its own band's thickness, so a round blob is no jamb. */
const WINDOW_ELONGATION = 1.5;

/** A window's gap widens past its throat by this factor while both jambs still stand beside it. */
const WINDOW_SPLAY = 1.2;

/**
 * The windows in a stroke plan's opened ink, each as its throat: the
 * narrowest paper crossing between two facing jambs, no wider than
 * `WINDOW_WIDTH` of a cell, whose gap widens past it by `WINDOW_SPLAY` while
 * both jambs still stand on either side. That is a splayed jamb or a notch
 * cut down to a slit; a doorway's square jambs keep their width and are no
 * window. A jamb runs on along the crossing at least `WINDOW_JAMB` of a cell
 * and `WINDOW_ELONGATION` times its band's thickness, read as the
 * second-thinnest of four cross-sections near its end, so a junction behind
 * it is not read as its band and a mark's tapered point is not either. A
 * window dropped by a correction point within half a cell of its throat is
 * left as drawn. Shortest first, one to each third of a cell.
 * @returns {{a: number[], b: number[]}[]} each throat's two ink ends, in render pixels
 */
function windowThroats(thick, w, h, pitch, drops) {
  const wmax = WINDOW_WIDTH * pitch;
  const reach = 2 * wmax;
  const kmax = Math.round(0.3 * pitch);
  const jamb = WINDOW_JAMB * pitch;
  const ink = (x, y) => {
    x = Math.round(x);
    y = Math.round(y);
    return x >= 0 && y >= 0 && x < w && y < h && thick[y * w + x] === 1;
  };
  const K = 32;
  const dirs = [];
  for (let k = 0; k < K; k++) dirs.push([Math.cos((2 * Math.PI * k) / K), Math.sin((2 * Math.PI * k) / K)]);
  // The paper run through a point along ±d to the ink on each side; null where a side has none near.
  const gap = (x, y, d) => {
    if (ink(x, y)) return null;
    let a = 0;
    let b = 0;
    while (a < reach && !ink(x - d[0] * (a + 1), y - d[1] * (a + 1))) a++;
    while (b < reach && !ink(x + d[0] * (b + 1), y + d[1] * (b + 1))) b++;
    return a >= reach || b >= reach ? null : { len: a + b + 1, a, b };
  };
  // The length of the ink run through a point along ±v.
  const band = (x, y, v) => {
    let a = 0;
    let b = 0;
    while (a < pitch && ink(x - v[0] * (a + 1), y - v[1] * (a + 1))) a++;
    while (b < pitch && ink(x + v[0] * (b + 1), y + v[1] * (b + 1))) b++;
    return a + b + 1;
  };
  const found = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (thick[i] !== 1 || (thick[i - 1] && thick[i + 1] && thick[i - w] && thick[i + w])) continue;
      for (const d of dirs) {
        if (ink(x + d[0], y + d[1])) continue;
        let t = 1;
        while (t <= wmax && !ink(x + d[0] * t, y + d[1] * t)) t++;
        if (t > wmax || t < 3) continue;
        let ja = 0;
        let jb = 0;
        while (ja < 2 * pitch && ink(x - d[0] * (ja + 1), y - d[1] * (ja + 1))) ja++;
        while (jb < 2 * pitch && ink(x + d[0] * (t + jb), y + d[1] * (t + jb))) jb++;
        if (ja < jamb || jb < jamb) continue;
        const n = [-d[1], d[0]];
        /** @type {(ox: number, oy: number, sgn: number, run: number) => number | undefined} */
        const thickness = (ox, oy, sgn, run) => [0.15, 0.25, 0.35, 0.5]
          .map((f) => band(ox + sgn * d[0] * Math.min(run, pitch) * f, oy + sgn * d[1] * Math.min(run, pitch) * f, n))
          .sort((p, q) => p - q)[1];
        if (ja < WINDOW_ELONGATION * thickness(x, y, -1, ja) || jb < WINDOW_ELONGATION * thickness(x + d[0] * (t - 1), y + d[1] * (t - 1), 1, jb)) continue;
        const m = [x + (d[0] * t) / 2, y + (d[1] * t) / 2];
        const g0 = gap(m[0], m[1], d);
        if (g0 === null) continue;
        // Step off the throat both ways while each side's ink moves smoothly,
        // which is to say while both jambs still stand beside the gap.
        let widest = g0.len;
        let least = g0.len;
        for (const sgn of [-1, 1]) {
          let prev = g0;
          for (let k = 1; k <= kmax; k++) {
            const gk = gap(m[0] + n[0] * sgn * k, m[1] + n[1] * sgn * k, d);
            if (gk === null || Math.abs(gk.a - prev.a) > 3 || Math.abs(gk.b - prev.b) > 3) break;
            prev = gk;
            least = Math.min(least, gk.len);
            widest = Math.max(widest, gk.len);
          }
        }
        if (least < g0.len - 1 || widest < WINDOW_SPLAY * g0.len) continue;
        found.push({ a: [x, y], b: [x + d[0] * (t - 1), y + d[1] * (t - 1)], t, m });
      }
    }
  }
  found.sort((p, q) => p.t - q.t);
  const throats = [];
  for (const f of found) if (throats.every((g) => !(Math.hypot(g.m[0] - f.m[0], g.m[1] - f.m[1]) < 0.3 * pitch))) throats.push(f);
  const dropped = new Set();
  for (const [px, py] of drops) {
    let best = -1;
    let near = 0.5 * pitch;
    throats.forEach((g, k) => {
      const dd = Math.hypot(g.m[0] - px, g.m[1] - py);
      if (dd <= near) { near = dd; best = k; }
    });
    if (best >= 0) dropped.add(best);
  }
  return throats.filter((_, k) => !dropped.has(k)).map(({ a, b }) => ({ a, b }));
}

/**
 * A throat drawn into a mask as ink `r` pixels about its line, each pixel it adds labelled `id`.
 * @param {Uint8Array} mask
 * @param {Int32Array} label
 * @param {number} w
 * @param {number} h
 * @param {number[]} from
 * @param {number[]} to
 * @param {number} r
 * @param {number} id
 */
function drawBridge(mask, label, w, h, [ax, ay], [bx, by], r, id) {
  const steps = Math.max(1, Math.ceil(2 * Math.hypot(bx - ax, by - ay)));
  for (let i = 0; i <= steps; i++) {
    const cx = ax + ((bx - ax) * i) / steps;
    const cy = ay + ((by - ay) * i) / steps;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = Math.round(cx + dx);
        const y = Math.round(cy + dy);
        if (x < 0 || y < 0 || x >= w || y >= h || dx * dx + dy * dy > r * r || mask[y * w + x]) continue;
        mask[y * w + x] = 1;
        label[y * w + x] = id;
      }
    }
  }
}

/**
 * A path's points cut where they enter or leave a window's bridge, each run
 * sharing its end point with the next and carrying the bridge it lies in, 0
 * for none. A closed path is opened at one of its cuts first.
 * @returns {{id: number, pts: number[][]}[]}
 */
function windowRuns(pts, closed, label, w) {
  const at = ([x, y]) => label[Math.round(y) * w + Math.round(x)];
  if (closed) {
    const k = pts.findIndex((q, i) => at(q) !== at(pts[(i - 1 + pts.length) % pts.length]));
    if (k !== -1) pts = [...pts.slice(k), ...pts.slice(0, k + 1)];
  }
  const runs = [];
  let cur = { id: at(pts[0]), pts: [pts[0]] };
  for (let i = 1; i < pts.length; i++) {
    const id = at(pts[i]);
    if (id !== cur.id) {
      cur.pts.push(pts[i]);
      runs.push(cur);
      cur = { id, pts: [pts[i - 1], pts[i]] };
    } else cur.pts.push(pts[i]);
  }
  runs.push(cur);
  return runs;
}

/**
 * stroke mode: dark strokes opened, each window's throat bridged, compact
 * marks dropped, thinned, and walked node to node; a stroke's corner tines
 * are pruned, each drawn door box stands as a door in its wall, and where a
 * wall runs through a window's bridge it is a wall that senses pass.
 * `opening` is the opening's radius as a share of the cell.
 * @param {Uint8Array} gray
 * @param {number} w
 * @param {number} h
 * @param {number} threshold
 * @param {Lattice} L
 */
function traceStroke(gray, w, h, threshold, L, corr, { opening = STROKE_OPENING } = {}) {
  const pitch = L.pitch;
  const inkMask = new Uint8Array(w * h);
  for (let i = 0; i < inkMask.length; i++) inkMask[i] = gray[i] < threshold ? 1 : 0;
  // The opening takes away what is thinner than a wall: the lattice, a
  // door's or a bed's outline, hatching and speckle.
  const e = Math.max(1, Math.round(opening * pitch));
  const thick = morph(morph(inkMask, w, h, e, true), w, h, e, false);
  // Bridged before the size cut, so a wall of short blocks between slits is
  // one stroke network, and before thinning, so the centre line runs through
  // each throat.
  const bridges = new Int32Array(w * h);
  windowThroats(thick, w, h, pitch, corr.windowDrops).forEach((g, k) => drawBridge(thick, bridges, w, h, g.a, g.b, e, k + 1));
  {
    // A stroke network spans most of a cell; a component shorter than that on
    // its long side is furniture, a label or an ornament.
    const { lab, comps } = components(thick, w, h, 1);
    const kill = new Uint8Array(comps.length);
    for (const c of comps) if (Math.max(c.maxx - c.minx, c.maxy - c.miny) < 0.9 * pitch) kill[c.id] = 1;
    for (let i = 0; i < thick.length; i++) if (thick[i] && kill[lab[i]]) thick[i] = 0;
  }
  // A painted cut clears ink, so a mark it frees is dropped by a point below.
  for (const paint of corr.floorCuts) paintStroke(thick, w, h, paint, 0, pitch);
  // A dropped mark is never the largest stroke network, which is the plan
  // itself. Dropping a mark only erases it, so one labelling serves every point.
  let dropped = 0;
  let refused = 0;
  const strokes = components(thick, w, h, 1);
  const largest = strokes.comps.reduce((a, b) => (b.area > a.area ? b : a), { id: -1, area: 0 });
  for (const [px, py] of corr.islands) {
    const x = Math.round(px);
    const y = Math.round(py);
    if (x < 0 || y < 0 || x >= w || y >= h || !thick[y * w + x]) continue;
    if (strokes.lab[y * w + x] === largest.id) refused++;
    else if (flipComponentAt(thick, w, h, x, y)) dropped++;
  }
  for (const paint of corr.rockPaints) paintStroke(thick, w, h, paint, 1, pitch);
  const doorBoxes = drawnBoxes(gray, thick, w, h, threshold, L);
  const depth = strokeDepth(thick, w, h);
  const skel = thin(thick, w, h);
  const { nodes, paths } = strokeGraph(skel, w, h);
  const nodeDepth = (k) => nodes[k].px.reduce((m, q) => Math.max(m, depth[q]), 0);

  // A band's end thins to a fork whose tines run to its corners, no longer
  // than the band is wide; such a tine is pruned, so the band ends in one
  // point. A short path with no node at either end is a mark, not a wall.
  // A path that runs along a drawn door's axis into the door's end is the wall
  // the door hangs in, however short, and is never a tine.
  const boxEnds = doorBoxes.flatMap((b) => [-1, 1].map((s) => ({ x: b.c[0] + b.u[0] * s * b.hl, y: b.c[1] + b.u[1] * s * b.hl, ux: b.u[0] * s, uy: b.u[1] * s, hw: b.hw })));
  const intoDoor = (free, root) => {
    const f = nodes[free];
    const r = nodes[root];
    const len = Math.hypot(f.x - r.x, f.y - r.y) || 1;
    return boxEnds.some((e) => {
      const ax = f.x - e.x;
      const ay = f.y - e.y;
      const along = ax * e.ux + ay * e.uy;
      const across = Math.abs(-ax * e.uy + ay * e.ux);
      return along >= -0.05 * pitch && along <= 0.33 * pitch && across <= e.hw && -((f.x - r.x) * e.ux + (f.y - r.y) * e.uy) / len >= 0.9;
    });
  };
  const ends = new Int32Array(nodes.length);
  const live = paths.map((p) => {
    const len = polyLength(p.pts);
    return { ...p, len, alive: !(p.closed ? len < pitch : p.a === p.b ? len < 0.5 * pitch : false) };
  });
  for (const p of live) if (p.alive && !p.closed) { ends[p.a]++; ends[p.b]++; }
  let spurs = 0;
  for (let pass = 0, changed = true; changed && pass < 4; pass++) {
    changed = false;
    for (const p of live) {
      if (!p.alive || p.closed) continue;
      const freeA = ends[p.a] === 1;
      const freeB = ends[p.b] === 1;
      const tine = (freeA && ends[p.b] >= 3 && p.len <= 1.5 * nodeDepth(p.b) + 0.1 * pitch && !intoDoor(p.a, p.b))
        || (freeB && ends[p.a] >= 3 && p.len <= 1.5 * nodeDepth(p.a) + 0.1 * pitch && !intoDoor(p.b, p.a));
      const mark = freeA && freeB && p.len < 0.25 * pitch;
      if (!tine && !mark) continue;
      p.alive = false;
      ends[p.a]--;
      ends[p.b]--;
      spurs += tine ? 1 : 0;
      changed = true;
    }
  }

  const eps = Math.max(2, 0.04 * pitch);
  let walls = [];
  /** @type {(p: [number, number]) => boolean} */
  const onBridge = ([x, y]) => bridges[Math.round(y) * w + Math.round(x)] > 0;
  for (const p of live) {
    if (!p.alive) continue;
    if (p.pts.some(onBridge)) {
      // Each run is simplified alone, so a window keeps its own segment.
      for (const run of windowRuns(p.pts, p.closed, bridges, w)) {
        const poly = simplify(run.pts, eps);
        for (let i = 0; i + 1 < poly.length; i++) {
          const c = [...poly[i], ...poly[i + 1]];
          walls.push(run.id && !corr.underground ? { c, door: DOOR.none, invisible: true, win: run.id } : { c, door: DOOR.none });
        }
      }
      continue;
    }
    let poly;
    if (p.closed) {
      let far = 0;
      let fd = -1;
      for (let i = 0; i < p.pts.length; i++) {
        const dd = Math.hypot(p.pts[i][0] - p.pts[0][0], p.pts[i][1] - p.pts[0][1]);
        if (dd > fd) { fd = dd; far = i; }
      }
      poly = simplify(p.pts.slice(0, far + 1), eps).concat(simplify(p.pts.slice(far), eps).slice(1));
    } else poly = simplify(p.pts, eps);
    for (let i = 0; i + 1 < poly.length; i++) walls.push({ c: [...poly[i], ...poly[i + 1]], door: DOOR.none });
  }

  // A box is never wall: whatever the trace ran through or around it is cut,
  // and the door stands along its axis from end to end, reaching on to the
  // wall end that the cut or the band's own end left within a third of a
  // cell. A split box is two leaves on its centre line, one from each end,
  // meeting at its bar.
  const rectCut = (s, b, padA, padB) => {
    const n = [-b.u[1], b.u[0]];
    const toBox = ([x, y]) => [(x - b.c[0]) * b.u[0] + (y - b.c[1]) * b.u[1], (x - b.c[0]) * n[0] + (y - b.c[1]) * n[1]];
    const fromBox = ([a, v]) => [b.c[0] + b.u[0] * a + n[0] * v, b.c[1] + b.u[1] * a + n[1] * v];
    const p = toBox([s.c[0], s.c[1]]);
    const q = toBox([s.c[2], s.c[3]]);
    return cutBox({ ...s, c: [...p, ...q] }, -b.hl - padA, -b.hw - padB, b.hl + padA, b.hw + padB).map((r) => ({ ...r, c: [...fromBox([r.c[0], r.c[1]]), ...fromBox([r.c[2], r.c[3]])] }));
  };
  const padA = Math.max(1, 0.03 * pitch);
  const padB = Math.max(2, 0.08 * pitch);
  for (const b of doorBoxes) walls = walls.flatMap((s) => rectCut(s, b, padA, padB));
  const reach = 0.33 * pitch;
  const reachWall = (b, sgn) => {
    const end = [b.c[0] + b.u[0] * sgn * b.hl, b.c[1] + b.u[1] * sgn * b.hl];
    let best = null;
    let bd = Infinity;
    for (const s of walls) {
      if (s.door) continue;
      for (const p of [[s.c[0], s.c[1]], [s.c[2], s.c[3]]]) {
        const dx = p[0] - end[0];
        const dy = p[1] - end[1];
        const along = sgn * (dx * b.u[0] + dy * b.u[1]);
        const across = Math.abs(-dx * b.u[1] + dy * b.u[0]);
        if (along < -padA - 1 || along > reach || across > b.hw + 0.05 * pitch) continue;
        const dd = Math.hypot(dx, dy);
        if (dd < bd) { bd = dd; best = p; }
      }
    }
    return best ?? [end[0] + b.u[0] * sgn * padA, end[1] + b.u[1] * sgn * padA];
  };
  const kinds = { door: 0, split: 0 };
  doorBoxes.forEach((b, id) => {
    const p0 = reachWall(b, -1);
    const p1 = reachWall(b, 1);
    if (!b.split) {
      kinds.door++;
      walls.push({ c: [...p0, ...p1], door: DOOR.door, box: id });
      return;
    }
    kinds.split++;
    walls.push({ c: [...p0, ...b.bar], door: DOOR.door, box: id }, { c: [...b.bar, ...p1], door: DOOR.door, box: id });
  });

  // A cell asserted a door or a secret door: the box whose centre lies in it
  // takes that kind; a cell with no box is unplaced.
  let unplaced = 0;
  for (const [key, state] of corr.cells) {
    if (state !== "door" && state !== "secret") continue;
    const [i, j] = key.split(",").map(Number);
    const x0 = L.cellX(i);
    const y0 = L.cellY(j);
    const x1 = L.cellX(i + 1);
    const y1 = L.cellY(j + 1);
    const id = doorBoxes.findIndex((b) => b.c[0] >= x0 && b.c[0] < x1 && b.c[1] >= y0 && b.c[1] < y1);
    if (id === -1) {
      unplaced++;
      continue;
    }
    for (const s of walls) if (s.box === id && s.door) s.door = doorOf(state);
  }
  // A dropped door is the drawn door nearest the correction's point, within
  // half a cell, with the rest of its box; its box stays cut from the wall,
  // so the opening stands open.
  let doorsDropped = 0;
  for (const [px, py] of corr.doorDrops) {
    let best = -1;
    let near = 0.5 * pitch;
    for (const s of walls) {
      if (!s.door) continue;
      const dd = pointToSegment(px, py, s.c);
      if (dd <= near) {
        near = dd;
        best = s.box;
      }
    }
    if (best < 0) continue;
    walls = walls.filter((s) => s.box !== best);
    doorsDropped++;
  }
  const windows = new Set(walls.filter((s) => s.win).map((s) => s.win)).size;
  walls = correctSegments([...walls.map(({ c, door, invisible }) => (invisible ? { c, door, invisible } : { c, door })), ...boxSides(L, corr.boxes)], L, corr);
  return {
    walls,
    digest: { cells: L.cols * L.rows, paths: live.filter((p) => p.alive).length, spurs, boxes: kinds, windows, islandsDropped: dropped, islandsRefused: refused, doorsDropped, unplaced },
  };
}

/* ---------------------------------------------------------------------------
 * The entry point.
 * ------------------------------------------------------------------------- */

/**
 * Trace an extraction's walls off a gray render of its crop.
 *
 * `image` is the crop rendered at `scale` pixels to the page point, one byte
 * of gray per pixel, top-left first. The extraction's `walls` block says the mode,
 * the threshold and the corrections; its `grid` gives the lattice. Walls come
 * back in page points, unrounded, with Foundry's door type (0 none, 1 door,
 * 2 secret), a wall that only stops movement marked `terrain` or `invisible`
 * as its correction asserted; the digest counts what the trace found, for
 * the import's report and the live gate. Throws on an extraction `wallsProblems`
 * refuses, a plan of storeys (`traceStoreys` traces one) or a render too
 * large to sum.
 *
 * @param {{gray: Uint8Array|Uint8ClampedArray, width: number, height: number}} image
 * @param {object} extraction a compiled scene extraction carrying `walls`
 * @param {number} scale render pixels per page point
 * @returns {{walls: {c: number[], door: number, terrain?: true, invisible?: true}[], digest: object}}
 */
export function traceWalls(image, extraction, scale) {
  const problems = wallsProblems(extraction?.walls, extraction);
  if (problems.length) throw new Error(problems.join("; "));
  if (storeyCrops(extraction).length) throw new Error("walls: a plan of storeys is traced storey by storey (traceStoreys)");
  return traceCrop(image, extraction, scale);
}

/**
 * Trace a plan of storeys. `images[k]` is storey `k`'s crop rendered as
 * `traceWalls` takes one: the extraction's own crop first, then each of `levels`
 * bottom up. Every storey is traced with the one mode and threshold and the
 * corrections inside its own crop, and its walls are carried into the first
 * storey's page points, because one frame serves every storey; each wall is
 * tagged with its `storey`, 0 the first. The digest sums the storeys' counts
 * and states how many storeys there were. Throws as `traceWalls` does, and
 * when the renders are not one per storey.
 *
 * @param {{gray: Uint8Array|Uint8ClampedArray, width: number, height: number}[]} images
 * @param {object} extraction a compiled scene extraction carrying `walls` and `levels`
 * @param {number} scale render pixels per page point
 * @returns {{walls: {c: number[], door: number, storey: number, terrain?: true, invisible?: true}[], digest: object}}
 */
export function traceStoreys(images, extraction, scale) {
  const problems = wallsProblems(extraction?.walls, extraction);
  if (problems.length) throw new Error(problems.join("; "));
  const crops = cropsOf(extraction);
  const stated = /** @type {{places?: {storey?: number, at?: [number, number]}[], walls: {corrections?: {storey?: number}[]}}} */ (extraction);
  if (!Array.isArray(images) || images.length !== crops.length) throw new Error(`walls: a plan of ${crops.length} storeys is traced off one render of each`);
  const walls = [];
  const digest = {};
  crops.forEach((crop, storey) => {
    const corrections = standingOn(stated.walls.corrections ?? [], crops, storey, correctionPoints);
    const places = standingOn(stated.places ?? [], crops, storey);
    const one = traceCrop(images[storey], { ...extraction, crop, places, levels: undefined, walls: { ...extraction.walls, corrections } }, scale);
    const dx = crop.x - extraction.crop.x;
    const dy = crop.y - extraction.crop.y;
    for (const s of one.walls) walls.push({ ...s, c: [s.c[0] - dx, s.c[1] - dy, s.c[2] - dx, s.c[3] - dy], storey });
    for (const [key, v] of Object.entries(one.digest)) if (typeof v === "number") digest[key] = (digest[key] ?? 0) + v;
  });
  return { walls, digest: { mode: extraction.walls.mode, ...digest, storeys: crops.length } };
}

/**
 * The scene's places that stand on a crop, in render pixels.
 * @type {(extraction: {places: {at?: [number, number]}[], crop: {x: number, y: number, w: number, h: number}}, scale: number) => [number, number][]}
 */
const placesOn = ({ places, crop }, scale) => places.filter((p) => p.at && inCrop(p.at, crop)).map(({ at }) => [(at[0] - crop.x) * scale, (at[1] - crop.y) * scale]);

/** One crop's trace, its extraction already checked. */
function traceCrop(image, extraction, scale) {
  const { gray, width: w, height: h } = image ?? {};
  if (!gray || !(w > 0) || !(h > 0) || gray.length !== w * h) throw new Error("walls: the render is not a gray image of its stated size");
  if (w * h > MAX_TRACE_PIXELS) throw new Error(`walls: a ${w}x${h} render is past the trace's ${MAX_TRACE_PIXELS} pixels`);
  const { mode, threshold, corrections } = extraction.walls;
  const L = renderLattice(wallLattice(extraction), extraction.crop, scale);
  const corr = readCorrections(corrections, extraction.crop, scale);
  corr.zone = readZones(extraction.walls, extraction.crop, scale, w, h, {});
  corr.underground = isIndoors(extraction.travel) && !extraction.windows;
  if (extraction.walls.floor === "places") corr.fills.push(...placesOn(extraction, scale));
  corr.built = readBuilt(extraction.walls, extraction.crop, scale);
  const run = { grid: traceGrid, contour: traceContour, hatch: traceHatch, stroke: traceStroke }[mode];
  const { walls: traced, outline, digest } = run(gray, w, h, threshold, L, corr, extraction.walls);
  const { walls, replaced } = applyLines(dropWalls(traced, L, corr.wallDrops), L, corr.lines, outline);
  tidyWalls(walls, L, corr.built);
  const toPage = (v, origin) => origin + v / scale;
  const out = [];
  for (const { c, door, terrain, invisible } of walls) {
    const seg = [toPage(c[0], extraction.crop.x), toPage(c[1], extraction.crop.y), toPage(c[2], extraction.crop.x), toPage(c[3], extraction.crop.y)];
    if (!(Math.hypot(seg[2] - seg[0], seg[3] - seg[1]) > 0)) continue;
    out.push(terrain ? { c: seg, door, terrain: true } : invisible ? { c: seg, door, invisible: true } : { c: seg, door });
  }
  return {
    walls: out,
    digest: {
      mode,
      ...digest,
      doorsReplaced: replaced,
      walls: out.filter((s) => !s.door && !s.terrain && !s.invisible).length,
      doors: out.filter((s) => s.door === DOOR.door).length,
      secret: out.filter((s) => s.door === DOOR.secret).length,
      terrain: out.filter((s) => s.terrain).length,
      invisible: out.filter((s) => s.invisible).length,
      corrections: (corrections ?? []).length,
    },
  };
}
