// @ts-check
/* global CONFIG, canvas */
/**
 * Where bodies stand on a scene: the one answer to "which free squares lie round
 * this anchor, and who takes which". A flood fill over the grid's neighbours
 * gathers the squares nearest first, held by the walls that stop a step, an
 * optional Region and the tokens already standing; the largest bodies then
 * choose first among the squares whose whole footprint is free and clear of
 * walls, and a body no square fits shares one rather than standing off the map.
 *
 * A grid is a plain object `{key(cell), neighbours(cell), footprint(cell, size)}`
 * over whatever a cell is: an offset on a square or hex grid, a point on a
 * gridless one. `floodSquares`, `seatBodies` and `wallTests` know nothing else
 * and need no Foundry; `sceneGrid`, `freeSquaresFrom`, `layOut` and `bodyPlacer`
 * read a scene.
 */
import { isMarkerActor } from "./place.mjs";
import { tokenSize } from "./token-centre.mjs";
import { movementWalls, segmentTouchesRect, stepCrosses } from "./wall-geometry.mjs";

/** The most squares a flood fill gathers. Past it tokens share squares. */
export const SQUARE_BOUND = 200;

/** How many cells the fill visits for each square it may list, where a crowd of tokens holds it back. */
const VISITS_PER_SQUARE = 12;

/** How far a cell's rectangle is drawn in, in pixels, before a wall is tested against it. */
const WALL_INSET = 2;

/** @typedef {{x: number, y: number}} Point */
/** @typedef {{i: number, j: number}} Offset */
/** @typedef {{w: number, h: number}} Size a body's size in squares */
/** @typedef {import("./wall-geometry.mjs").Rect} Rect */
/** @typedef {import("./wall-geometry.mjs").WallLike} WallLike */

/**
 * What the flood fill reads of a grid; the cell is whatever the grid makes.
 * @template Cell
 * @typedef {{key(cell: Cell): string, neighbours(cell: Cell): Cell[]}} FloodGrid
 */

/**
 * What seating bodies reads of a grid.
 * @template Cell
 * @typedef {{key(cell: Cell): string, footprint(cell: Cell, size: Size): Cell[]}} SeatGrid
 */

/**
 * A scene's grid as the flood reads one: pixel sizes, and cells, their centres and the squares a body covers.
 * @template Cell
 * @typedef {{
 *   gs: number,
 *   sx: number,
 *   sy: number,
 *   key(cell: Cell): string,
 *   neighbours(cell: Cell): Cell[],
 *   centre(cell: Cell): Point,
 *   cellAt(point: Point): Cell,
 *   cornerCell(point: Point, size: Size): Cell,
 *   footprint(cell: Cell, size: Size): Cell[],
 *   topLeft(cell: Cell, size: Size): Point,
 * }} SceneGrid
 */

/**
 * What a layout reads on a scene.
 * @template Cell
 * @typedef {object} SceneRead
 * @property {SceneGrid<Cell>} grid `sceneGrid`'s
 * @property {Cell} start the cell the fill begins on
 * @property {{testPoint(point: {x: number, y: number, elevation: number}): boolean} | null} [region] the Region that holds the bodies
 * @property {{testPoint(point: {x: number, y: number, elevation: number}): boolean} | null} [home] the Region whose squares are taken before any beside it
 * @property {string | null} [level]
 * @property {number} [elevation]
 * @property {string | null} [last] the key of a cell listed after all the rest
 */

/** @typedef {Scene.Implementation} SceneDoc */

/**
 * The squares a flood fill reaches from a start cell, nearest first: a step is taken only
 * where `open` allows it and `held` holds the cell it lands on, and a cell with a token underfoot
 * (`taken`) is crossed but never listed. Stops at `limit` squares, or at a visit count a few
 * times it where a crowd of tokens holds the fill back. `last` names a cell (a pin's own) that is
 * listed after all the rest.
 * @template Cell
 * @param {Cell} start the first cell
 * @param {object} o
 * @param {FloodGrid<Cell>} o.grid
 * @param {(from: Cell, to: Cell) => boolean} [o.open] whether a step between two cells is free of walls
 * @param {(cell: Cell) => boolean} [o.held] whether a cell is inside the Region that holds the bodies
 * @param {(cell: Cell) => boolean} [o.taken] whether a token stands on the cell
 * @param {number} [o.limit]
 * @param {string|null} [o.last] the key of the cell listed last
 * @returns {Cell[]} the free cells in the order bodies take them
 */
export function floodSquares(start, { grid, open = () => true, held = () => true, taken = () => false, limit = SQUARE_BOUND, last = null }) {
  const seen = new Set([grid.key(start)]);
  const queue = [start];
  /** @type {Cell[]} */
  const seats = [];
  let visits = 0;
  for (const cell of queue) {
    if (seats.length >= limit || visits++ >= limit * VISITS_PER_SQUARE) break;
    if (!taken(cell)) seats.push(cell);
    for (const next of grid.neighbours(cell)) {
      const key = grid.key(next);
      if (seen.has(key) || !held(next) || !open(cell, next)) continue;
      seen.add(key);
      queue.push(next);
    }
  }
  const at = last == null ? -1 : seats.findIndex((c) => grid.key(c) === last);
  if (at >= 0) seats.push(...seats.splice(at, 1));
  return seats;
}

/**
 * Give each body a cell: the first of the squares whose whole footprint is free, no other body's
 * and clear of walls (`clear`); the largest bodies choose first, so a small one does not shut a
 * large one out. A body no square fits gets null, and shares one.
 * @template Cell
 * @param {Size[]} sizes the bodies' sizes in squares, in the order they are placed
 * @param {Cell[]} squares from `floodSquares`
 * @param {object} o
 * @param {SeatGrid<Cell>} o.grid
 * @param {(cell: Cell, size: Size) => boolean} [o.clear] whether the footprint at a cell is clear of walls
 * @returns {{cells: (Cell|null)[], shared: number}} a cell or null for each body, and how many got none
 */
export function seatBodies(sizes, squares, { grid, clear = () => true }) {
  const free = new Set(squares.map((c) => grid.key(c)));
  const claimed = new Set();
  /** @type {(Cell | null)[]} */
  const cells = Array.from({ length: sizes.length }, () => null);
  const order = sizes.map((size, i) => ({ size, i })).sort((a, b) => b.size.w * b.size.h - a.size.w * a.size.h || a.i - b.i);
  for (const { size, i } of order) {
    for (const cell of squares) {
      const footprint = grid.footprint(cell, size);
      if (footprint.some((c) => !(free.has(grid.key(c)) && !claimed.has(grid.key(c))))) continue;
      if (!clear(cell, size)) continue;
      for (const c of footprint) claimed.add(grid.key(c));
      cells[i] = cell;
      break;
    }
  }
  return { cells, shared: cells.filter((c) => c == null).length };
}

/**
 * The step test of a scene's walls on one level: whether a straight step between two points crosses
 * a wall that stops movement, as core decides it (`stepCrosses`). Walls are read once, and each step
 * tests only those whose box it overlaps.
 * @param {Iterable<WallLike | null | undefined> | null | undefined} walls wall documents or their data
 * @param {string|null} [level]
 * @returns {{open: (a: Point, b: Point) => boolean, clear: (rect: Rect) => boolean}}
 *   `open` is true where a step is free; `clear` is true where no wall runs through a body's footprint
 */
export function wallTests(walls, level = null) {
  const stops = movementWalls(walls, level);
  /**
   * @param {import("./wall-geometry.mjs").Segment} c a wall's segment
   * @param {Rect} box
   * @returns {boolean} whether the segment's own box meets `box`
   */
  const overlaps = (c, box) => Math.max(c[0], c[2]) >= box.minX && Math.min(c[0], c[2]) <= box.maxX && Math.max(c[1], c[3]) >= box.minY && Math.min(c[1], c[3]) <= box.maxY;
  return {
    open(a, b) {
      const stepBox = { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) };
      const close = stops.filter((w) => overlaps(w.c, stepBox));
      return !close.length || !stepCrosses(close, a, b);
    },
    // The rectangle is drawn in by two pixels: a wall along the edge of a cell is the room's, not the body's.
    clear(rect) {
      const inner = { minX: rect.minX + WALL_INSET, minY: rect.minY + WALL_INSET, maxX: rect.maxX - WALL_INSET, maxY: rect.maxY - WALL_INSET };
      return stops.every((w) => !(overlaps(w.c, inner) && segmentTouchesRect(w.c, inner)));
    },
  };
}

/**
 * The cell a token that no square holds takes: one of the squares in turn, else the start. Bodies
 * past the squares pile up on the squares already taken rather than off the room.
 * @template Cell
 * @param {Cell[]} squares
 * @param {number} i the body's place in the order
 * @param {Cell} start
 * @returns {Cell}
 */
export const sharedCell = (squares, i, start) => (squares.length ? squares[i % squares.length] ?? start : start);

/**
 * A scene's grid as the flood reads one: a cell is an offset `{i, j}` on a square or hex
 * grid, and a point `{x, y}` on a gridless one, where core's own neighbour list is empty (eight
 * steps one `grid.size` apart stand in for it). `topLeft` is where a token of a size stands for a
 * cell, before the scene snaps it; `cornerCell` is the cell a token whose top-left corner is at a
 * point, of a size, stands on.
 * @param {SceneDoc} scene
 * @returns {SceneGrid<Point> | SceneGrid<Offset>}
 */
export function sceneGrid(scene) {
  return scene.grid.isGridless ? gridlessGrid(scene.grid) : offsetGrid(scene.grid);
}

/**
 * The grid of a gridless scene: cells are points, and eight steps one `grid.size` apart stand in for core's empty neighbour list.
 * @param {SceneDoc["grid"]} grid
 * @returns {SceneGrid<Point>}
 */
function gridlessGrid(grid) {
  const gs = grid.size;
  const steps = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].filter((dy) => dx || dy).map((dy) => ({ dx, dy })));
  return {
    gs,
    sx: gs,
    sy: gs,
    key: (c) => `${Math.round(c.x)},${Math.round(c.y)}`,
    neighbours: (c) => steps.map(({ dx, dy }) => ({ x: c.x + dx * gs, y: c.y + dy * gs })),
    centre: (c) => c,
    cellAt: (p) => ({ x: Math.round(p.x), y: Math.round(p.y) }),
    cornerCell: (p, size) => ({ x: Math.round(p.x + (size.w * gs) / 2), y: Math.round(p.y + (size.h * gs) / 2) }),
    footprint: (c) => [c],
    topLeft: (c, size) => ({ x: c.x - (size.w * gs) / 2, y: c.y - (size.h * gs) / 2 }),
  };
}

/**
 * The grid of a square or hex scene: cells are offsets `{i, j}`.
 * @param {SceneDoc["grid"]} grid
 * @returns {SceneGrid<Offset>}
 */
function offsetGrid(grid) {
  const square = grid.isSquare;
  const sx = grid.sizeX;
  const sy = grid.sizeY;
  return {
    gs: grid.size,
    sx,
    sy,
    key: (c) => `${c.i},${c.j}`,
    neighbours: (c) => grid.getAdjacentOffsets(c),
    centre: (c) => grid.getCenterPoint(c),
    cellAt: (p) => grid.getOffset(p),
    cornerCell: (p) => grid.getOffset({ x: p.x + sx / 2, y: p.y + sy / 2 }),
    // A body wider than a square covers a block of them; on a hex grid it stands on the one hex it is placed at.
    footprint: (c, size) => {
      if (!square) return [c];
      /** @type {Offset[]} */
      const cells = [];
      for (let a = 0; a < Math.max(1, Math.ceil(size.h)); a++) for (let b = 0; b < Math.max(1, Math.ceil(size.w)); b++) cells.push({ i: c.i + a, j: c.j + b });
      return cells;
    },
    topLeft: (c) => grid.getTopLeftPoint(c),
  };
}

/**
 * Whether a token stands where a body would: its box (`tokenSize`, which counts a hex token's cells as the grid lays them) holds the cell's centre. A marker (a pin, a faction's banner) is a point of interest and holds none.
 * @template Cell
 * @param {SceneDoc} scene
 * @param {SceneGrid<Cell>} grid
 * @returns {(cell: Cell) => boolean}
 */
function underfoot(scene, grid) {
  const boxes = [...scene.tokens]
    .filter((t) => !isMarkerActor(t.actor))
    .map((t) => ({ x: t.x, y: t.y, ...tokenSize(t, scene) }));
  return (cell) => {
    const p = grid.centre(cell);
    return boxes.some((b) => p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h);
  };
}

/**
 * The free squares from a start read on a scene: nearest first, the scene's walls on the read's
 * level, a Region and the tokens underfoot, and never off the playable map; at most `SQUARE_BOUND`.
 * @template Cell
 * @param {SceneDoc} scene
 * @param {SceneRead<Cell>} read
 * @returns {Cell[]}
 */
export function freeSquaresFrom(scene, read) {
  const { grid, region = null, home = null, level = null, elevation = 0 } = read;
  const walls = wallTests(scene.walls, level);
  /** @type {(c: Cell) => Point} */
  const centre = (c) => grid.centre(c);
  const rect = scene.dimensions.sceneRect;
  /** @type {(c: Cell) => boolean} */
  const onMap = (c) => centre(c).x >= rect.x && centre(c).x <= rect.x + rect.width && centre(c).y >= rect.y && centre(c).y <= rect.y + rect.height;
  const squares = floodSquares(read.start, {
    grid,
    open: (a, b) => walls.open(centre(a), centre(b)),
    held: (c) => onMap(c) && (!region || region.testPoint({ ...centre(c), elevation })),
    taken: underfoot(scene, grid),
    last: read.last ?? null,
  });
  if (!home) return squares;
  /** @type {(c: Cell) => boolean} */
  const within = (c) => home.testPoint({ ...centre(c), elevation });
  return [...squares.filter(within), ...squares.filter((c) => !within(c))];
}

/** @typedef {{getSnappedPosition(position: {x: number, y: number, width: number, height: number, elevation: number}): {x: number, y: number, elevation: number}}} SnapProbe */

/**
 * A throwaway token document on the scene, which snaps a position as the scene's grid does; `getSnappedPosition` is core's and `fvtt-types` lacks it.
 * @param {SceneDoc} scene
 * @returns {SnapProbe}
 */
function snapProbe(scene) {
  const TokenDocumentClass = CONFIG.Token.documentClass;

  return /** @type {SnapProbe} */ (/** @type {unknown} */ (new TokenDocumentClass({ name: "probe" }, { parent: scene })));
}

/**
 * Where each body stands: a cell for each size from the squares round a start, a position the scene
 * snaps, and the level and elevation the read names.
 * @template Cell
 * @param {SceneDoc} scene
 * @param {SceneRead<Cell>} read as `freeSquaresFrom` takes it
 * @param {Size[]} sizes the bodies' sizes in squares
 * @returns {{positions: {x: number, y: number, elevation: number, level?: string}[], shared: number, free: number}}
 *   `shared` counts bodies that found no free square, `free` the squares the fill found
 */
export function layOut(scene, read, sizes) {
  const { grid } = read;
  const squares = freeSquaresFrom(scene, read);
  const walls = wallTests(scene.walls, read.level ?? null);
  /**
   * @param {Cell} cell
   * @param {Size} size
   * @returns {Rect}
   */
  const rectOf = (cell, size) => {
    const at = grid.topLeft(cell, size);
    return { minX: at.x, minY: at.y, maxX: at.x + size.w * grid.sx, maxY: at.y + size.h * grid.sy };
  };
  const { cells, shared } = seatBodies(sizes, squares, {
    grid,
    clear: (cell, size) => (size.w > 1 || size.h > 1 ? walls.clear(rectOf(cell, size)) : true),
  });
  const probe = snapProbe(scene);
  const elevation = read.elevation ?? 0;
  const positions = sizes.map((size, i) => {
    const cell = cells[i] ?? sharedCell(squares, i, read.start);
    const at = grid.topLeft(cell, size);
    const snapped = probe.getSnappedPosition({ x: at.x, y: at.y, width: size.w, height: size.h, elevation });
    return { x: snapped.x, y: snapped.y, elevation: snapped.elevation, ...(read.level ? { level: read.level } : {}) };
  });
  return { positions, shared, free: squares.length };
}

/**
 * The positions of a crowd set down round an anchor, for a caller that has its own token data and
 * wants only where each stands: the first body on the square its top-left corner is at, the rest
 * on the free squares round it (`layOut`: walls, the tokens standing and each body's size read).
 * @param {SceneDoc} scene
 * @param {{x: number, y: number, elevation?: number, level?: string}} anchor the top-left corner of the first body
 * @param {Size[]} sizes the bodies' sizes in squares, in the order they are placed
 * @returns {{x: number, y: number, elevation?: number, level?: string}[]} one position per body; `elevation` and `level` only where the anchor names them
 */
export function placeBodies(scene, anchor, sizes) {
  const first = sizes[0];
  if (!first) return [];
  const grid = sceneGrid(scene);
  // An anchor off the playable map starts the fill at the nearest point on it, where the fill can reach squares.
  const rect = scene.dimensions.sceneRect;
  const corner = { x: Math.max(rect.x, Math.min(anchor.x, rect.x + rect.width - grid.sx)), y: Math.max(rect.y, Math.min(anchor.y, rect.y + rect.height - grid.sy)) };
  const { positions } = layOut(scene, { grid, start: grid.cornerCell(corner, first), level: anchor.level ?? null, elevation: anchor.elevation ?? 0 }, sizes);
  return positions.map(({ x, y, elevation, level }) => ({
    x,
    y,
    ...(anchor.elevation != null ? { elevation } : {}),
    ...(level ? { level } : {}),
  }));
}

/**
 * Where a token new to the scene in view stands in height: on the floor in view, where it has floors. Core puts one with no level named on the map's first.
 * @returns {{level?: string, elevation?: number}}
 */
export function floorInView() {
  const { level } = /** @type {{level?: {id: string, elevation?: {base?: number}} | null}} */ (/** @type {unknown} */ (canvas));
  return level ? { level: level.id, elevation: level.elevation?.base ?? 0 } : {};
}
