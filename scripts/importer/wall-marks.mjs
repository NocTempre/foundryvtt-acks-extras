// @ts-check
/**
 * What a wall trace reads off a plan whose floor is tinted on blank paper: the lettering and symbols
 * taken off the floor, the line drawn round the paper, and the door drawn at a point a row names.
 * Every size is a share of the drawn cell.
 */

/** @typedef {[number, number, number, number]} Segment */
/** @typedef {{threshold: number, paper: number}} ZoneSetting */
/** @typedef {{at: ZoneSetting[], map: Uint8Array}} Zone each pixel's index into the settings */
/** @typedef {{gray: Uint8Array, w: number, h: number, pitch: number, zone: Zone}} Plan */
/** @typedef {{rock: Uint8Array, w: number, h: number, pitch: number}} Rock */
/** @typedef {{at: [number, number], door: number}} DoorPoint */
/** @typedef {{a: number, b: number}} Way how far the first hit lies each way, in pixels */
/** @typedef {{lab: Int32Array, comps: {id: number, minx: number, miny: number, maxx: number, maxy: number}[]}} Pieces a mask's connected pieces and each pixel's */
/** @typedef {{ux: number, uy: number, both: (t?: number) => Way}} Direction */

/**
 * The value at an index the caller has kept in bounds.
 * @param {ArrayLike<number>} list
 * @param {number} i
 * @returns {number}
 */
export const pixel = (list, i) => /** @type {number} */ (list[i]);

/** How far from blank paper ink is still the line round it. */
const PAPER_LINE = 0.12;

/** The longest mark on the floor taken for lettering or a symbol, and the most of its surround that may be no floor. */
const MARK_LONG = 1.3;
const MARK_OFF = 0.3;

/** How far past a mark its surround is read, beyond the pale halo a scaled picture leaves round its lettering, and the fewest pixels. */
const HALO = 0.12;
const HALO_LEAST = 3;

/**
 * The setting a pixel is read with.
 * @param {Zone} zone
 * @param {number} i
 * @returns {ZoneSetting}
 */
const settingAt = (zone, i) => /** @type {ZoneSetting} */ (zone.at[pixel(zone.map, i)]);

/**
 * The plan's gray with what is written on its floor taken off: a separate piece of ink with the tint
 * all round it, a room's letters, a symbol, a stair's steps or a dash, takes the tint. Hatching
 * stands in paper and a wall's line runs on, so both stay.
 * @param {Plan} plan
 * @param {(ink: Uint8Array) => Pieces} piecesOf
 * @returns {Uint8Array}
 */
export function clearMarks({ gray, w, h, pitch, zone }, piecesOf) {
  const ink = Uint8Array.from(gray, (g, i) => (g < settingAt(zone, i).threshold ? 1 : 0));
  const { lab, comps } = piecesOf(ink);
  const round = new Map(comps.filter((c) => Math.max(c.maxx - c.minx, c.maxy - c.miny) < MARK_LONG * pitch).map((c) => [c.id, { n: 0, off: 0, tint: 0 }]));
  const edge = Math.max(HALO_LEAST, Math.round(HALO * pitch));
  /** @type {(i: number, d: number) => number[]} */
  const near = (i, d) => {
    const x = i % w;
    const y = Math.floor(i / w);
    const out = [];
    if (x >= d) out.push(i - d);
    if (x + d < w) out.push(i + d);
    if (y >= d) out.push(i - d * w);
    if (y + d < h) out.push(i + d * w);
    return out;
  };
  for (let i = 0; i < lab.length; i++) {
    const r = round.get(pixel(lab, i));
    if (!r) continue;
    for (const j of near(i, edge).filter((k) => lab[k] !== lab[i])) {
      r.n++;
      if (ink[j] || pixel(gray, j) >= settingAt(zone, j).paper) r.off++;
      else r.tint += pixel(gray, j);
    }
  }
  const out = Uint8Array.from(gray);
  for (let i = 0; i < lab.length; i++) {
    const r = round.get(pixel(lab, i));
    if (!r || r.off > MARK_OFF * r.n || r.off === r.n) continue;
    const tint = Math.round(r.tint / (r.n - r.off));
    out[i] = tint;
    for (let d = 1; d < edge; d++) for (const j of near(i, d)) if (!ink[j]) out[j] = tint;
  }
  return out;
}

/**
 * Set rock where the page is blank and along the line drawn round it, which holds a wall together
 * where it is two lines and little between. A pixel `keep` marks is left as it is.
 * @param {Uint8Array} rock changed in place
 * @param {Plan} plan
 * @param {Uint8Array} keep
 * @param {(mask: Uint8Array, by: number) => Uint8Array} grown the mask widened by that many pixels
 */
export function cutPaper(rock, { gray, pitch, zone }, keep, grown) {
  const paper = Uint8Array.from(gray, (g, i) => (!keep[i] && g >= settingAt(zone, i).paper ? 1 : 0));
  const lined = grown(paper, Math.max(1, Math.round(PAPER_LINE * pitch)));
  for (let i = 0; i < rock.length; i++) if (paper[i] || (lined[i] && !keep[i] && pixel(gray, i) < settingAt(zone, i).threshold)) rock[i] = 1;
}

/** Half the width of a drawn door, the thickest wall one is read through and the widest passage one closes. */
const DOOR_HALF = 0.3;
const DOOR_WALL = 0.8;
const DOOR_PASSAGE = 1.4;

/** How far a floor must run on to be the other side of a wall, and how far along the wall its thickness is averaged. */
const DOOR_HOLD = 0.1;
const DOOR_LEAN = 0.15;

/** The directions tried through a point, and how much over the narrowest a crossing may be and still count towards its angle. */
const DIRECTIONS = 90;
const NEARLY = 1.15;

/** Two pixels in a row are rock, not a speck; and the rock opened behind a door runs two past the wall. */
const PAIR = 2;

/** @type {(way: Way) => number} */
const width = ({ a, b }) => a + b;

/**
 * Along each direction through a point, how far each way lies the first of `hold` pixels in a row that `hit` holds for; `Infinity` past `far`.
 * @param {(x: number, y: number) => boolean} hit
 * @param {[number, number]} at
 * @param {number} far
 * @param {number} hold
 * @returns {Direction[]}
 */
function acrossPoint(hit, [x0, y0], far, hold) {
  /** @type {(x: number, y: number, ux: number, uy: number) => number} */
  const ray = (x, y, ux, uy) => {
    let held = 0;
    for (let d = 0; d < far + hold; d++) {
      held = hit(x + ux * d, y + uy * d) ? held + 1 : 0;
      if (held >= hold) return d - held + 1;
    }
    return Infinity;
  };
  return Array.from({ length: DIRECTIONS }, (_, k) => {
    const ux = Math.cos((k * Math.PI) / DIRECTIONS);
    const uy = Math.sin((k * Math.PI) / DIRECTIONS);
    return { ux, uy, both: (t = 0) => ({ a: ray(x0 - uy * t, y0 + ux * t, ux, uy), b: ray(x0 - uy * t, y0 + ux * t, -ux, -uy) }) };
  });
}

/**
 * The middle of the directions whose crossing is nearly the narrowest; none where nothing crosses.
 * @param {Direction[]} ways
 * @param {(way: Direction) => number} measure
 * @returns {Direction | undefined}
 */
function narrowest(ways, measure) {
  const widths = ways.map(measure);
  const least = Math.min(...widths);
  if (!Number.isFinite(least)) return undefined;
  let [x, y] = [0, 0];
  // Doubled angles, so a direction and its reverse are one.
  widths.forEach((d, k) => {
    if (d > least * NEARLY + 1) return;
    x += Math.cos((2 * k * Math.PI) / widths.length);
    y += Math.sin((2 * k * Math.PI) / widths.length);
  });
  return ways[Math.round(((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * widths.length) % widths.length];
}

/**
 * The door drawn at a point. In an open passage it runs from rock to rock across the narrowest way. In a
 * wall it lies along the wall, across the way the wall is thinnest, as far to each side as floor faces
 * floor through it and at most `DOOR_HALF`. Returned with the wall's depth on each side, 0 in a passage;
 * null where neither is found.
 * @param {Rock} plan
 * @param {[number, number]} at
 * @returns {{c: Segment, depth: number} | null}
 */
function doorAt({ rock, w, h, pitch }, at) {
  const [x0, y0] = at;
  /** @type {(v: number) => (x: number, y: number) => boolean} */
  const is = (v) => (x, y) => (x >= 0 && y >= 0 && x < w && y < h ? rock[Math.floor(y) * w + Math.floor(x)] : 1) === v;
  if (is(0)(x0, y0)) {
    const way = narrowest(acrossPoint(is(1), at, DOOR_PASSAGE * pitch, PAIR), (d) => width(d.both()));
    const { a, b } = way?.both() ?? { a: Infinity, b: Infinity };
    if (way && a + b <= DOOR_PASSAGE * pitch) return { c: [x0 + way.ux * a, y0 + way.uy * a, x0 - way.ux * b, y0 - way.uy * b], depth: 0 };
  }
  const leans = [0, -DOOR_LEAN * pitch, DOOR_LEAN * pitch];
  // The mean over the door's width settles the angle that one ray leaves loose.
  const way = narrowest(acrossPoint(is(0), at, DOOR_WALL * pitch, Math.max(1, Math.round(DOOR_HOLD * pitch))), (d) => leans.reduce((n, t) => n + width(d.both(t)), 0) / leans.length);
  if (!way || !Number.isFinite(width(way.both()))) return null;
  /** @type {(side: number) => number} */
  const reach = (side) => {
    let t = 0;
    while (t < DOOR_HALF * pitch && Number.isFinite(width(way.both(side * (t + 1))))) t++;
    return t * side;
  };
  const { a, b } = way.both();
  const [mx, my] = [x0 + (way.ux * (a - b)) / 2, y0 + (way.uy * (a - b)) / 2];
  const [s, t] = [reach(-1), reach(1)];
  return { c: [mx - way.uy * s, my + way.ux * s, mx - way.uy * t, my + way.ux * t], depth: (a + b) / 2 + PAIR };
}

/**
 * Clear the rock within `depth` pixels of segment `c` on either side, between its two ends.
 * @param {Rock} plan its rock changed in place
 * @param {Segment} c
 * @param {number} depth
 */
function openDoorway({ rock, w, h }, [x0, y0, x1, y1], depth) {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const L = Math.hypot(dx, dy) || 1;
  const pad = Math.ceil(depth) + 1;
  for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - pad)); y <= Math.min(h - 1, Math.ceil(Math.max(y0, y1) + pad)); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - pad)); x <= Math.min(w - 1, Math.ceil(Math.max(x0, x1) + pad)); x++) {
      const u = ((x - x0) * dx + (y - y0) * dy) / L;
      const v = ((x - x0) * dy - (y - y0) * dx) / L;
      if (u >= 0 && u <= L && Math.abs(v) <= depth) rock[y * w + x] = 0;
    }
  }
}

/** The lightest a pixel reads; a zone whose paper is above it keeps its paper. */
const WHITE = 255;

/** How far from an asserted door's line cut paper is floor. */
const DOOR_CLEAR = 0.25;

/** How far from a door the wall behind its box may end. */
const DOOR_BEHIND = 0.65;

/**
 * Open the wall a door's drawn box leaves standing on either side of the door: rock met within
 * `DOOR_BEHIND` of it with floor past the rock. A door out of the map has no floor past it and stays shut in.
 * @param {Rock} plan its rock changed in place
 * @param {Segment} c the door
 */
function openBehind(plan, [x0, y0, x1, y1]) {
  const { rock, w, h, pitch } = plan;
  const long = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [nx, ny] = [(y0 - y1) / long, (x1 - x0) / long];
  const hold = Math.max(1, Math.round(DOOR_HOLD * pitch));
  for (const side of [-1, 1]) {
    let met = false;
    let floor = 0;
    for (let d = 1; d <= DOOR_BEHIND * pitch + hold; d++) {
      const x = Math.floor((x0 + x1) / 2 + nx * d * side);
      const y = Math.floor((y0 + y1) / 2 + ny * d * side);
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      const solid = rock[y * w + x] === 1;
      met ||= solid;
      floor = met && !solid ? floor + 1 : 0;
      if (floor < hold) continue;
      const [mx, my] = [(nx * side * d) / 2, (ny * side * d) / 2];
      openDoorway(plan, [x0 + mx, y0 + my, x1 + mx, y1 + my], d / 2);
      break;
    }
  }
}

/**
 * Open the rooms on both sides of each door, the drawn ones and those a line asserts. Where the
 * paper is cut, the rock within a quarter cell of an asserted door is floor too.
 * @param {Rock} plan its rock changed in place
 * @param {Zone} zone
 * @param {{c: Segment}[]} drawn
 * @param {{c: Segment, door: number}[]} lines
 */
export function openDoors(plan, zone, drawn, lines) {
  const { w, h, pitch } = plan;
  const doors = lines.filter((l) => l.door);
  for (const { c } of doors) {
    const [x0, y0, x1, y1] = c;
    const x = Math.min(w - 1, Math.max(0, Math.round((x0 + x1) / 2)));
    const y = Math.min(h - 1, Math.max(0, Math.round((y0 + y1) / 2)));
    if (settingAt(zone, y * w + x).paper <= WHITE) openDoorway(plan, c, DOOR_CLEAR * pitch);
  }
  for (const { c } of [...drawn, ...doors]) openBehind(plan, c);
}

/**
 * The doors a row's points name, each read off the rock and its doorway opened. A door `drawnAt`
 * already found at a point keeps its place and takes the point's kind.
 * @param {Rock} plan its rock changed in place
 * @param {DoorPoint[]} points
 * @param {(at: [number, number]) => {door: number} | undefined} drawnAt
 * @returns {{lines: {c: Segment, door: number}[], unread: number}} `unread` counts the points where no door could be laid
 */
export function pointDoors(plan, points, drawnAt) {
  const lines = [];
  let unread = 0;
  for (const { at, door } of points) {
    const drawn = drawnAt(at);
    const read = drawn ? null : doorAt(plan, at);
    if (drawn) drawn.door = door;
    else if (read) {
      if (read.depth) openDoorway(plan, read.c, read.depth);
      lines.push({ c: read.c, door });
    } else unread++;
  }
  for (const { c } of lines) openBehind(plan, c);
  return { lines, unread };
}
