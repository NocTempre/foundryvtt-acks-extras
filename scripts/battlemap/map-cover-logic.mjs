// @ts-check
/**
 * Covers for the marks a map was printed with, the Foundry-free half: what a
 * cover is, how one is carried onto a picture, and where on the same picture a
 * clean piece to lay over a mark is found.
 *
 * A cover is a strip: `line` runs along its middle, `wide` is its width, and
 * `from` is the same line laid on the clean piece it is copied from. A box is a
 * strip along its own middle. A line with an `of` copies its piece from another
 * map of the book, `from` then lying on that map, longer or shorter where the
 * two are drawn to different sizes. `shade` fits the piece to this map's tone:
 * under 1 darkens it to that much of its light, over 1 pales it. A cover that names a `secret` number belongs to
 * that secret, and all covers of one number are lifted together; the rest hide
 * keys and notes, and stay.
 */

/** @typedef {[number, number, number, number]} Line */
/** @typedef {{line: Line, wide: number, from: Line, secret?: number, of?: string, shade?: number}} Strip */
/** @typedef {{box?: [number, number, number, number], line?: Line, wide?: number, from: number[], secret?: number, of?: string, shade?: number}} Cover A box is `[x, y, w, h]` and copies from the corner `from`. */
/** @typedef {{gray: Uint8Array, width: number, height: number}} Gray One byte a pixel, top-left first. */
/** @typedef {{x: number, y: number, w: number, h: number}} Rect */

/** How far round a mark a clean piece is looked for, in cells. */
const REACH = 12;

/** Farther pieces cost this much a cell against how well their edge fits, in shades of gray. */
const FAR = 0.25;

/** Darker than this is ink. */
const INK = 100;

/** How much a piece that is ink throughout would cost, in shades of gray. */
const INKED = 2000;

/** How much a band of rock costs for ink it lacks or has over, in shades of gray. */
const BANDED = 100;

/** A band with more of it ink than this is hatched rock: a door's own strokes ink a band less. */
const HATCHED = 0.27;

/** How much of hatched rock is ink. */
const ROCK = 0.35;

/** The shade of the paper between a rock's hatches. */
const PAPER = 255;

/** A shade of ground off costs this many times over: a pale patch shows more than a broken grid line. */
const TONED = 3;

/** A floor piece that fits worse than this is looked for again in halves. */
const POOR = 14;

/** Halves that fit no better than the whole by this much are not worth their seams. */
const SEAMS = 1.25;

/** A box shorter than this is not halved, in pixels. */
const LEAST = 12;

/** How many steps out a piece is looked for close by. */
const NEAR = 32;

/** The steps to a cell close by. */
const NEAR_STEPS = 8;

/** The steps to a cell far off. */
const FAR_STEPS = 4;

/** Half a pixel: the middle of one, and what two bands overlap by. */
const HALF = 0.5;

/** The rings of points read round a strip stand this far apart, in pixels. */
const RIM = 1.5;

/** How many rings are read round a strip, and how many of points past each end of a door. */
const RIMS = 3;

/** A strip is read across at this many points. */
const POINTS = 24;

/** The inside of a strip is read this much more sparsely than its edge. */
const SPARSE = 1.5;

/** How much of the ink its edge meets a piece may hold itself. */
const SPARED = 0.33;

/** How many numbers state a line or a box. */
const FOUR = 4;

/**
 * The length of a line.
 * @type {(line: Line) => number}
 */
const lengthOf = ([x0, y0, x1, y1]) => Math.hypot(x1 - x0, y1 - y0);

/** @type {(v: unknown, n: number) => boolean} */
const numbers = (v, n) => Array.isArray(v) && v.length === n && v.every((x) => typeof x === "number" && Number.isFinite(x));

/**
 * A stated cover as a strip.
 * @param {Cover} cover
 * @returns {Strip}
 */
export function stripOf({ box, line, wide, from, secret, of, shade }) {
  const mark = { ...(secret ? { secret } : {}), ...(of ? { of } : {}), ...(shade ? { shade } : {}) };
  if (!box) return { line: /** @type {Line} */ (line), wide: Number(wide), from: /** @type {Line} */ (from), ...mark };
  const [x, y, w, h] = box;
  const [fx = 0, fy = 0] = from;
  return { line: [x, y + h / 2, x + w, y + h / 2], wide: h, from: [fx, fy + h / 2, fx + w, fy + h / 2], ...mark };
}

/**
 * What is wrong with how a cover borrows its piece: the map it names and the tone.
 * @param {Cover} cover
 * @param {number} i
 * @returns {string[]}
 */
function borrowProblems({ of, shade, box }, i) {
  const out = [];
  if (of !== undefined && (typeof of !== "string" || !of || box)) out.push(`covers[${i}].of must name the map a line is copied from`);
  if (shade !== undefined && !(shade > 0 && shade < 2)) out.push(`covers[${i}].shade must lie between 0 and 2`);
  return out;
}

/**
 * Everything wrong with a map's stated covers, as sentences.
 * @param {unknown} covers
 * @param {(x: number, y: number) => boolean} inside whether a point lies on the picture
 * @returns {string[]}
 */
export function coverProblems(covers, inside) {
  if (!Array.isArray(covers) || !covers.length) return ["covers must be a list of covers"];
  return covers.flatMap((/** @type {Cover} */ c, i) => {
    const shaped = c.box ? numbers(c.box, FOUR) && c.box[2] > 0 && c.box[3] > 0 && numbers(c.from, 2) : numbers(c.line, FOUR) && Number(c.wide) > 0 && numbers(c.from, FOUR);
    if (!shaped) return [`covers[${i}] needs a box [x, y, w, h] and the corner it copies from, or a line, its width and the line it copies from`];
    const out = [];
    if (c.secret !== undefined && !(Number.isInteger(c.secret) && c.secret > 0)) out.push(`covers[${i}].secret must be a whole number from 1`);
    out.push(...borrowProblems(c, i));
    const { line, from } = stripOf(c);
    if (!inside(line[0], line[1]) || !inside(line[2], line[3]) || (!c.of && !inside(from[0], from[1]))) out.push(`covers[${i}] lies off the map`);
    return out;
  });
}

/**
 * A strip carried onto a picture.
 * @param {Strip} strip
 * @param {(x: number, y: number) => [number, number]} toPicture
 * @param {number} scale
 * @param {(x: number, y: number) => [number, number]} [toSource] onto the picture its piece is copied from; the same one where left out
 * @returns {Strip}
 */
export function carryStrip({ line, wide, from, ...rest }, toPicture, scale, toSource = toPicture) {
  /** @type {(l: Line, to: (x: number, y: number) => [number, number]) => Line} */
  const carry = (l, to) => [...to(l[0], l[1]), ...to(l[2], l[3])];
  return { ...rest, line: carry(line, toPicture), wide: wide * scale, from: carry(from, toSource) };
}

/**
 * The whole-pixel rectangle a strip fills, a pixel over on each side.
 * @param {Strip} strip
 * @returns {Rect}
 */
export function boundsOf({ line, wide }) {
  const [x0, y0, x1, y1] = line;
  const long = lengthOf(line) || 1;
  const nx = (Math.abs(y1 - y0) / long) * (wide / 2);
  const ny = (Math.abs(x1 - x0) / long) * (wide / 2);
  const x = Math.floor(Math.min(x0, x1) - nx) - 1;
  const y = Math.floor(Math.min(y0, y1) - ny) - 1;
  return { x, y, w: Math.ceil(Math.max(x0, x1) + nx) + 1 - x, h: Math.ceil(Math.max(y0, y1) + ny) + 1 - y };
}

/**
 * The one rectangle round several.
 * @param {Rect[]} rects
 * @returns {Rect}
 */
export function roundAll(rects) {
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
}

/**
 * Whether two rectangles share ground.
 * @param {Rect} a
 * @param {Rect} b
 */
export const meet = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The points a strip is judged by: round its edge, and across its inside, each
 * as steps along the line and off it.
 * @param {number} long
 * @param {number} wide
 * @param {number} [side] the one long side judged, 1 or -1; both where it is left out, neither at 0
 */
function samples(long, wide, side) {
  /** @type {[number, number][]} */
  const edge = [];
  /** @type {[number, number][]} */
  const inside = [];
  const step = Math.max(1, Math.min(long, wide) / POINTS);
  for (let ring = 0; ring < RIMS; ring++) {
    const out = HALF + ring * RIM;
    for (let t = -out; t <= long + out; t += step) for (const way of [-1, 1]) if (side === undefined || way === side) edge.push([t, way * (wide / 2 + out)]);
    for (let n = -wide / 2; n <= wide / 2; n += step) edge.push([-out, n], [long + out, n]);
  }
  for (let t = 0; t <= long; t += step * SPARSE) for (let n = -wide / 2; n <= wide / 2; n += step * SPARSE) inside.push([t, n]);
  return { edge, inside };
}

/**
 * A reader of the gray at points stated along and off a line; -1 off the picture.
 * A point is read from the pixel it lies in: a nearer one would shift a piece turned to fit its mark.
 * @param {Gray} image
 * @param {Line} line
 * @returns {(point: [number, number]) => number}
 */
function along({ gray, width, height }, line) {
  const long = lengthOf(line) || 1;
  const ux = (line[2] - line[0]) / long;
  const uy = (line[3] - line[1]) / long;
  return ([t, n]) => {
    const x = Math.floor(line[0] + t * ux - n * uy);
    const y = Math.floor(line[1] + t * uy + n * ux);
    return x < 0 || y < 0 || x >= width || y >= height ? -1 : (gray[y * width + x] ?? -1);
  };
}

/**
 * The shade of the ground among some readings: the middle one of those that are not ink.
 * @param {number[]} grays
 */
function shadeOf(grays) {
  const clear = grays.filter((g) => g >= INK).sort((a, b) => a - b);
  return clear[Math.floor(clear.length / 2)] ?? 0;
}

/**
 * How far the ground at some points differs from the ground elsewhere, in
 * shades of gray a point; without end where a point there is off the picture.
 * @param {[number, number][]} points
 * @param {number[]} ground the shades to be like, -1 where there is none
 * @param {(point: [number, number]) => number} there
 */
function unlike(points, ground, there) {
  let sum = 0;
  let n = 0;
  for (const [i, point] of points.entries()) {
    const a = ground[i] ?? -1;
    if (a < 0) continue;
    const b = there(point);
    if (b < 0) return Infinity;
    sum += Math.abs(a - b);
    n += 1;
  }
  return n ? sum / n : Infinity;
}

/**
 * Of the lines offered, the one whose strip fits best where a mark is: its edge
 * like the ground round the mark, its inside free of ink, and near.
 * @param {Gray} image
 * @param {{line: Line, wide: number}} mark
 * @param {Iterable<Line>} offered
 * @param {{cell: number, avoid?: Rect[], side?: number, own?: Rect, rock?: boolean}} opts `avoid` are the other marks,
 *   never copied; `own` is the whole mark, where this is a band of it; `rock` is asked for hatched rock, else for bare floor
 * @returns {{from: Line, cost: number}|null}
 */
function bestOf(image, { line, wide }, offered, { cell, avoid = [], side, own, rock }) {
  const { edge, inside } = samples(lengthOf(line), wide, side);
  const banned = own ?? boundsOf({ line, wide, from: line });
  const here = along(image, line);
  const ground = edge.map(here);
  // Ink the edge meets belongs there: a wall the mark stands on, not a mark to shun.
  const inked = ground.filter((g) => g >= 0 && g < INK).length / ground.length;
  // Past a door drawn on it, a band's own ground shows; a mark on open floor may hide all of its own.
  const shade = rock ? PAPER : shadeOf(own ? inside.map(here) : ground);
  const spared = own ? 0 : inked * SPARED;
  /** @type {{from: Line, cost: number}|null} */
  let best = null;
  for (const from of offered) {
    const bounds = boundsOf({ line: from, wide, from });
    if (meet(bounds, banned) || avoid.some((r) => meet(r, bounds))) continue;
    const there = along(image, from);
    let cost = FAR * (Math.hypot(from[0] - line[0], from[1] - line[1]) / cell) + unlike(edge, ground, there);
    if (cost >= (best?.cost ?? Infinity)) continue;
    const within = inside.map(there);
    if (within.some((g) => g < 0)) continue;
    const ink = within.filter((g) => g < INK).length / within.length;
    cost += (rock ? BANDED * Math.abs(ink - ROCK) : INKED * Math.max(0, ink - spared)) + TONED * Math.abs(shadeOf(within) - shade);
    if (!best || cost < best.cost) best = { from, cost };
  }
  return best;
}

/**
 * A line moved by every whole number of steps up to a reach, each way.
 * @param {Line} line
 * @param {number} reach
 * @param {number} step
 * @returns {Line[]}
 */
function round([x0, y0, x1, y1], reach, step) {
  /** @type {Line[]} */
  const out = [];
  for (let i = -reach; i <= reach; i++) {
    for (let j = -reach; j <= reach; j++) {
      const [dx, dy] = [Math.round(i * step), Math.round(j * step)];
      out.push([x0 + dx, y0 + dy, x1 + dx, y1 + dy]);
    }
  }
  return out;
}

/**
 * One piece of floor for a boxed mark: a whole number of cells away, so the
 * printed grid runs on through it, or from close by at any step where a room
 * lies askew; then nudged by a pixel either way where that fits better.
 * @param {Gray} image
 * @param {Rect} box
 * @param {{cell: number, avoid?: Rect[]}} opts
 * @returns {{from: Line, cost: number}|null}
 */
function onePiece(image, box, opts) {
  const { line, wide } = stripOf({ box: [box.x, box.y, box.w, box.h], from: [box.x, box.y] });
  let found = bestOf(image, { line, wide }, round(line, REACH, opts.cell), opts);
  if (!found || found.cost > POOR / 2) {
    const near = bestOf(image, { line, wide }, round(line, NEAR, opts.cell / NEAR_STEPS), opts);
    if (near && !(found && found.cost <= near.cost)) found = near;
    const far = found && found.cost <= POOR ? null : bestOf(image, { line, wide }, round(line, REACH * FAR_STEPS, opts.cell / FAR_STEPS), opts);
    if (far && !(found && found.cost <= far.cost)) found = far;
  }
  return found && (bestOf(image, { line, wide }, round(found.from, 2, 1), opts) ?? found);
}

/**
 * The clean pieces of floor to lay over a boxed mark: one where one fits, and
 * halves of it, down to an eighth, where a wall or a corner lets none.
 * @param {Gray} image
 * @param {Rect} box
 * @param {{cell: number, avoid?: Rect[]}} opts
 * @param {number} [deep]
 * @returns {{box: Rect, from: [number, number], cost: number}[]}
 */
export function floorPieces(image, box, opts, deep = 3) {
  const { x, y, w, h } = box;
  const whole = onePiece(image, box, opts);
  const one = whole ? [{ box, from: /** @type {[number, number]} */ ([whole.from[0], whole.from[1] - h / 2]), cost: whole.cost }] : [];
  if (!deep || Math.max(w, h) < LEAST || (whole && whole.cost <= POOR)) return one;
  const [a, b] = w >= h ? [Math.floor(w / 2), h] : [w, Math.floor(h / 2)];
  const halves = [{ x, y, w: a, h: b }, w >= h ? { x: x + a, y, w: w - a, h } : { x, y: y + b, w, h: h - b }];
  // The other half still bears the mark, so it is shunned like the rest.
  const parts = halves.map((half) => floorPieces(image, half, { ...opts, avoid: [...(opts.avoid ?? []), box] }, deep - 1));
  if (parts.some((p) => !p.length)) return one;
  const pieces = parts.flat();
  const area = pieces.reduce((n, p) => n + p.box.w * p.box.h, 0);
  const cost = pieces.reduce((n, p) => n + p.cost * p.box.w * p.box.h, 0) / area;
  return whole && whole.cost <= cost * SEAMS ? one : pieces;
}

/** How wide the band of a wall's own line is, in cells. */
const LINE_BAND = 0.2;

/** How far off a wall's traced line its ink is looked for, in cells. */
const OFF = 0.12;

/** How far off a wall its hatching is looked for, in cells. */
const ROCK_OFF = 0.5;

/** Along a wall a piece is looked for at this many places to the cell. */
const PLACES = 12;

/** How far off a wall its hatching is looked for, a step at a time, in pixels. */
const ROCK_STEP = 3;

/** The narrowest band taken for a wall's line, in pixels. */
const THIN = 4;

/** A shade more this far from the traced line, a pixel, before the ink there is taken for the wall's. */
const STRAY = 8;

/** The pixels past a door's end where its wall's ink is looked for. */
const PAST = Array.from({ length: FOUR }, (_, k) => k);

/** How far past a door the wall it stands in is read, in pixels. */
const ENDS = Array.from({ length: RIMS }, (_, i) => 1 + i * RIM);

/** A door's length is read at this many places. */
const READS = 16;

/** Ground is taken for no lighter than this. */
const BRIGHT = 200;

/**
 * A line moved at each end onto the ink of the wall it runs along.
 * @param {Gray} image
 * @param {Line} line
 * @param {number} cell
 * @returns {Line}
 */
function onInk(image, line, cell) {
  const long = lengthOf(line);
  const read = along(image, line);
  const most = Math.max(2, Math.round(cell * OFF));
  /** @type {(t: number) => number} */
  const best = (t) => {
    let off = 0;
    let least = Infinity;
    for (let n = -most; n <= most; n++) {
      const sum = PAST.reduce((all, k) => all + [-1, 0, 1].reduce((a, m) => a + Math.max(0, read([t < 0 ? t - k : t + k, n + m])), 0), 0) + Math.abs(n) * STRAY;
      if (sum < least) [least, off] = [sum, n];
    }
    return off;
  };
  const [a, b] = [best(-1), best(long + 1)];
  const [ux, uy] = [(line[2] - line[0]) / long, (line[3] - line[1]) / long];
  return [line[0] - a * uy, line[1] + a * ux, line[2] - b * uy, line[3] + b * ux];
}

/** @typedef {"line"|"rock"|"floor"} Part what a band of a wall is: its drawn line, the hatching in it, or the ground beside it */

/**
 * The clean piece for one band of a wall that a door is drawn on: slid along
 * any wall near it, or for bare floor from the open floor round it as well.
 * @param {Gray} image
 * @param {{line: Line, wide: number}} band
 * @param {Part} part
 * @param {Line[]} walls the map's walls that hold no door
 * @param {{cell: number, own: Rect, avoid?: Rect[], side?: number}} opts `own` is the ground of the whole door
 * @returns {(Strip & {cost: number})|null}
 */
export function wallPart(image, { line, wide }, part, walls, { cell, own, avoid = [], side = 0 }) {
  const long = lengthOf(line);
  const slack = part === "floor" ? 0 : Math.round(cell * (part === "line" ? OFF : ROCK_OFF));
  /** @type {Line[]} */
  const offers = part === "floor" ? round(line, NEAR, cell / NEAR_STEPS) : [];
  for (const wall of walls) {
    const run = lengthOf(wall);
    if (part === "floor" || run < long || Math.hypot(wall[0] - line[0], wall[1] - line[1]) > REACH * cell + run) continue;
    const [ux, uy] = [(wall[2] - wall[0]) / run, (wall[3] - wall[1]) / run];
    for (let t = 0; t <= run - long; t += Math.max(2, cell / PLACES)) {
      for (let off = -slack; off <= slack; off += part === "line" ? 1 : ROCK_STEP) {
        const [x, y] = [wall[0] + t * ux - off * uy, wall[1] + t * uy + off * ux];
        offers.push([x, y, x + long * ux, y + long * uy], [x + long * ux, y + long * uy, x, y]);
      }
    }
  }
  const found = part === "line" ? bestLine(image, { line, wide }, offers, { own, avoid, cell }) : bestOf(image, { line, wide }, offers, { cell, avoid, side, own, rock: part === "rock" });
  return found && { line, wide, ...found };
}

/**
 * The pieces to lay over a secret door: the wall's own line, and what is on
 * each side of it.
 * @param {Gray} image
 * @param {{line: Line, wide: number}} mark the strip the door is drawn in
 * @param {Line[]} walls the map's walls that hold no door
 * @param {{cell: number, avoid?: Rect[]}} opts
 * @returns {(Strip & {cost: number})[]}
 */
export function wallPieces(image, mark, walls, { cell, avoid = [] }) {
  const line = onInk(image, mark.line, cell);
  const long = lengthOf(line);
  const own = boundsOf({ line, wide: mark.wide, from: line });
  const thin = Math.max(THIN, cell * LINE_BAND);
  const beside = Math.max(2, (mark.wide - thin) / 2);
  const [ux, uy] = [(line[2] - line[0]) / long, (line[3] - line[1]) / long];
  const read = along(image, line);
  const pieces = [-1, 1].map((side) => {
    const off = (side * (thin + beside)) / 2;
    const seen = samples(long, beside, 0).inside.map(([t, n]) => read([t, n + off]));
    const part = seen.filter((g) => g < INK).length > HATCHED * seen.length ? "rock" : "floor";
    return wallPart(image, { line: [line[0] - off * uy, line[1] + off * ux, line[2] - off * uy, line[3] + off * ux], wide: beside + HALF }, part, walls, { cell, own, avoid, side });
  });
  const all = [...pieces, wallPart(image, { line, wide: thin }, "line", walls, { cell, own, avoid })];
  return all.every((p) => p !== null) ? all : [];
}

/**
 * Of the lines offered, the one whose ink runs on from the wall's at both ends
 * and is as thick all the way.
 * @param {Gray} image
 * @param {{line: Line, wide: number}} mark
 * @param {Line[]} offered
 * @param {{cell: number, avoid: Rect[], own: Rect}} opts
 * @returns {{from: Line, cost: number}|null}
 */
function bestLine(image, { line, wide }, offered, { cell, avoid, own }) {
  const long = lengthOf(line);
  const rows = Array.from({ length: Math.round(wide) }, (_, i) => i + HALF - wide / 2);
  const steps = Array.from({ length: READS }, (_, i) => (long * i) / (READS - 1));
  const here = along(image, line);
  /** @type {(read: (p: [number, number]) => number, n: number, ts: number[]) => number} */
  const mean = (read, n, ts) => ts.reduce((sum, t) => sum + Math.min(BRIGHT, read([t, n])), 0) / ts.length;
  const ground = rows.map((n) => mean(here, n, ENDS.flatMap((t) => [-t, long + t])));
  /** @type {{from: Line, cost: number}|null} */
  let best = null;
  for (const from of offered) {
    const bounds = boundsOf({ line: from, wide, from });
    if (meet(bounds, own) || avoid.some((r) => meet(r, bounds))) continue;
    const read = along(image, from);
    if (read([0, 0]) < 0 || read([long, 0]) < 0) continue;
    const cost = rows.reduce((sum, n, i) => sum + Math.abs(mean(read, n, steps) - (ground[i] ?? 0)), 0) / rows.length + FAR * (Math.hypot(from[0] - line[0], from[1] - line[1]) / cell);
    if (!best || cost < best.cost) best = { from, cost };
  }
  return best;
}
