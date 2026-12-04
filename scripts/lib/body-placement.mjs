/* global CONFIG */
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

/**
 * The squares a flood fill reaches from a start cell, nearest first: a step is taken only
 * where `open` allows it and `held` holds the cell it lands on, and a cell with a token underfoot
 * (`taken`) is crossed but never listed. Stops at `limit` squares, or at a visit count a few
 * times it where a crowd of tokens holds the fill back. `last` names a cell (a pin's own) that is
 * listed after all the rest.
 * @param {*} start the first cell
 * @param {object} o
 * @param {{key: (cell: *) => string, neighbours: (cell: *) => *[]}} o.grid
 * @param {(from: *, to: *) => boolean} [o.open] whether a step between two cells is free of walls
 * @param {(cell: *) => boolean} [o.held] whether a cell is inside the Region that holds the bodies
 * @param {(cell: *) => boolean} [o.taken] whether a token stands on the cell
 * @param {number} [o.limit]
 * @param {string|null} [o.last] the key of the cell listed last
 * @returns {*[]} the free cells in the order bodies take them
 */
export function floodSquares(start, { grid, open = () => true, held = () => true, taken = () => false, limit = SQUARE_BOUND, last = null }) {
  const seen = new Set([grid.key(start)]);
  const queue = [start];
  const seats = [];
  for (let at = 0; at < queue.length && seats.length < limit && at < limit * 12; at++) {
    const cell = queue[at];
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
 * @param {{w: number, h: number}[]} sizes the bodies' sizes in squares, in the order they are placed
 * @param {*[]} squares from `floodSquares`
 * @param {object} o
 * @param {{key: (cell: *) => string, footprint: (cell: *, size: {w: number, h: number}) => *[]}} o.grid
 * @param {(cell: *, size: {w: number, h: number}) => boolean} [o.clear] whether the footprint at a cell is clear of walls
 * @returns {{cells: (*|null)[], shared: number}} a cell or null for each body, and how many got none
 */
export function seatBodies(sizes, squares, { grid, clear = () => true }) {
  const free = new Set(squares.map((c) => grid.key(c)));
  const claimed = new Set();
  const cells = new Array(sizes.length).fill(null);
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b].w * sizes[b].h - sizes[a].w * sizes[a].h || a - b);
  for (const i of order) {
    for (const cell of squares) {
      const footprint = grid.footprint(cell, sizes[i]);
      if (!footprint.every((c) => free.has(grid.key(c)) && !claimed.has(grid.key(c)))) continue;
      if (!clear(cell, sizes[i])) continue;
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
 * @param {Iterable<object>} walls wall documents or their data
 * @param {string|null} [level]
 * @returns {{open: (a: {x: number, y: number}, b: {x: number, y: number}) => boolean, clear: (rect: {minX: number, minY: number, maxX: number, maxY: number}) => boolean}}
 *   `open` is true where a step is free; `clear` is true where no wall runs through a body's footprint
 */
export function wallTests(walls, level = null) {
  const stops = movementWalls(walls, level);
  const overlaps = (c, minX, minY, maxX, maxY) => Math.max(c[0], c[2]) >= minX && Math.min(c[0], c[2]) <= maxX && Math.max(c[1], c[3]) >= minY && Math.min(c[1], c[3]) <= maxY;
  return {
    open(a, b) {
      const close = stops.filter((w) => overlaps(w.c, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)));
      return !close.length || !stepCrosses(close, a, b);
    },
    // The rectangle is drawn in by two pixels: a wall along the edge of a cell is the room's, not the body's.
    clear(rect) {
      const inner = { minX: rect.minX + 2, minY: rect.minY + 2, maxX: rect.maxX - 2, maxY: rect.maxY - 2 };
      return !stops.some((w) => overlaps(w.c, inner.minX, inner.minY, inner.maxX, inner.maxY) && segmentTouchesRect(w.c, inner));
    },
  };
}

/**
 * The cell a token that no square holds takes: one of the squares in turn, else the start. Bodies
 * past the squares pile up on the squares already taken rather than off the room.
 * @param {*[]} squares
 * @param {number} i the body's place in the order
 * @param {*} start
 */
export const sharedCell = (squares, i, start) => (squares.length ? squares[i % squares.length] : start);

/**
 * A scene's grid as the flood reads one: a cell is an offset `{i, j}` on a square or hex
 * grid, and a point `{x, y}` on a gridless one, where core's own neighbour list is empty (eight
 * steps one `grid.size` apart stand in for it). `topLeft` is where a token of a size stands for a
 * cell, before the scene snaps it; `cornerCell` is the cell a token whose top-left corner is at a
 * point, of a size, stands on.
 * @param {Scene} scene
 */
export function sceneGrid(scene) {
  const grid = scene.grid;
  const gs = grid.size;
  if (grid.isGridless) {
    const steps = [-1, 0, 1].flatMap((dx) => [-1, 0, 1].filter((dy) => dx || dy).map((dy) => [dx, dy]));
    return {
      gs,
      sx: gs,
      sy: gs,
      key: (c) => `${Math.round(c.x)},${Math.round(c.y)}`,
      neighbours: (c) => steps.map(([dx, dy]) => ({ x: c.x + dx * gs, y: c.y + dy * gs })),
      centre: (c) => c,
      cellAt: (p) => ({ x: Math.round(p.x), y: Math.round(p.y) }),
      cornerCell: (p, size) => ({ x: Math.round(p.x + (size.w * gs) / 2), y: Math.round(p.y + (size.h * gs) / 2) }),
      footprint: (c) => [c],
      topLeft: (c, size) => ({ x: c.x - (size.w * gs) / 2, y: c.y - (size.h * gs) / 2 }),
    };
  }
  const square = !!grid.isSquare;
  const sx = grid.sizeX ?? gs;
  const sy = grid.sizeY ?? gs;
  return {
    gs,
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
      const cells = [];
      for (let a = 0; a < Math.max(1, Math.ceil(size.h)); a++) for (let b = 0; b < Math.max(1, Math.ceil(size.w)); b++) cells.push({ i: c.i + a, j: c.j + b });
      return cells;
    },
    topLeft: (c) => grid.getTopLeftPoint(c),
  };
}

/** Whether a token stands where a body would: its box (`tokenSize`, which counts a hex token's cells as the grid lays them) holds the cell's centre. A marker (a pin, a faction's banner) is a point of interest and holds none. */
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
 * @param {Scene} scene
 * @param {{grid: object, start: *, region?: ?RegionDocument, level?: ?string, elevation?: number, last?: ?string}} read
 *   `grid` is `sceneGrid`'s, `start` the cell the fill begins on, `region` the Region that holds the bodies,
 *   `last` the key of a cell listed after all the rest
 * @returns {*[]}
 */
export function freeSquaresFrom(scene, read) {
  const { grid, region = null, level = null, elevation = 0 } = read;
  const walls = wallTests(scene.walls, level);
  const centre = (c) => grid.centre(c);
  const rect = scene.dimensions?.sceneRect;
  const onMap = (c) => !rect || (centre(c).x >= rect.x && centre(c).x <= rect.x + rect.width && centre(c).y >= rect.y && centre(c).y <= rect.y + rect.height);
  return floodSquares(read.start, {
    grid,
    open: (a, b) => walls.open(centre(a), centre(b)),
    held: (c) => onMap(c) && (!region || region.testPoint({ ...centre(c), elevation })),
    taken: underfoot(scene, grid),
    last: read.last ?? null,
  });
}

/**
 * Where each body stands: a cell for each size from the squares round a start, a position the scene
 * snaps, and the level and elevation the read names.
 * @param {Scene} scene
 * @param {object} read as `freeSquaresFrom` takes it
 * @param {{w: number, h: number}[]} sizes the bodies' sizes in squares
 * @returns {{positions: {x: number, y: number, elevation: number, level?: string}[], shared: number, free: number}}
 *   `shared` counts bodies that found no free square, `free` the squares the fill found
 */
export function layOut(scene, read, sizes) {
  const { grid } = read;
  const squares = freeSquaresFrom(scene, read);
  const walls = wallTests(scene.walls, read.level ?? null);
  const rectOf = (cell, size) => {
    const at = grid.topLeft(cell, size);
    return { minX: at.x, minY: at.y, maxX: at.x + size.w * grid.sx, maxY: at.y + size.h * grid.sy };
  };
  const { cells, shared } = seatBodies(sizes, squares, {
    grid,
    clear: (cell, size) => (size.w > 1 || size.h > 1 ? walls.clear(rectOf(cell, size)) : true),
  });
  const probe = new CONFIG.Token.documentClass({ name: "probe" }, { parent: scene });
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
 * @param {Scene} scene
 * @param {{x: number, y: number, elevation?: number, level?: string}} anchor the top-left corner of the first body
 * @param {{w: number, h: number}[]} sizes the bodies' sizes in squares, in the order they are placed
 * @returns {{x: number, y: number, elevation?: number, level?: string}[]} one position per body; `elevation` and `level` only where the anchor names them
 */
export function placeBodies(scene, anchor, sizes) {
  if (!sizes.length) return [];
  const grid = sceneGrid(scene);
  // An anchor off the playable map starts the fill at the nearest point on it, where the fill can reach squares.
  const rect = scene.dimensions?.sceneRect;
  const corner = rect
    ? { x: Math.max(rect.x, Math.min(anchor.x, rect.x + rect.width - grid.sx)), y: Math.max(rect.y, Math.min(anchor.y, rect.y + rect.height - grid.sy)) }
    : anchor;
  const { positions } = layOut(scene, { grid, start: grid.cornerCell(corner, sizes[0]), level: anchor.level ?? null, elevation: anchor.elevation ?? 0 }, sizes);
  return positions.map(({ x, y, elevation, level }) => ({
    x,
    y,
    ...(anchor.elevation != null ? { elevation } : {}),
    ...(level ? { level } : {}),
  }));
}
