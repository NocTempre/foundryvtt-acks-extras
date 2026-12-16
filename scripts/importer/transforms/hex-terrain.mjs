/**
 * Stage 2 transform: the terrain a recipe's points read off a region picture.
 * A recipe point is a place on the picture and the ground, or the encounter
 * terrain on a ground, it stands for; this module is what each kind of point
 * does there, and how the readings of every point settle into one key per cell.
 * It works on typed arrays and plain data, holds no Foundry global, opens no
 * file and reads no source: the picture arrives as the ink mask and the cell
 * raster `hex-decode.mjs` builds.
 *
 * What it guards:
 * - **A flood is refused, never trimmed.** A flood that reaches an `outside`
 *   pixel or passes its own `max` is the refusal `leak` and paints nothing; a
 *   flood with neither an outside pixel nor a `max` to tell it by is
 *   `unbounded`. No share of the frame bounds a flood.
 * - **A mark is learned at its seed.** A glyph point takes the ink component
 *   under its seed as the mark and spreads over the like ones within `reach`;
 *   a seed on nothing, on a component too big or too small for a mark, is
 *   refused by name.
 * - **A mode is a way of reading under the same refusal rules.** `mode: "inward"`
 *   takes the paper a flood from the `outside` points never reached, and
 *   `mode: "mass"` the closed ink component at its seed; each is refused by name
 *   (`seed-outside`, `seed-no-ink`, `leak`) and paints nothing when refused. A
 *   `join` point closes a gap between two ink ends for every read after it and
 *   paints nothing itself, so it is refused `join-no-ends` where no two ends
 *   face each other.
 * - **A cell takes the key that covers half of it or more.** A stated cell
 *   or region wins outright, then the `else` polygon of a point that was
 *   refused, an exclusion is left unread, and a cell nothing paints is reported
 *   as the recipe's default ground, kept out of `cells`.
 * - **A pairing composes only what the page decided.** Where the pieces on each
 *   of a pairing's two grounds cover a cell that the vote read from the page, the
 *   cell takes the pairing's encounter terrain (`by: "pair"`); a stated or
 *   `else` cell, an exclusion and a defaulted cell never compose, and a cell
 *   two pairings claim keeps its coarse key and is reported.
 * - **Only stated cells weigh.** `weighedCells` is what the recipe states by
 *   cell or by region, and every `else` polygon, fired or not, and `cellShare`
 *   its share of a frame; a seed, a join, the default, an exclusion and a keyed
 *   ring weigh nothing. The bands that judge a share are applied by the tools
 *   that import this, never here.
 * - **A keyed ring states an area, and the Judge's copy names its ground.** A
 *   region or cell point with `keyFrom` states its cells like any other, and
 *   the read leaves their key open (`by: "keyed"`, with the point's index);
 *   `applyKeys` puts in the key `terrain-keys.mjs` read, and an area whose hints
 *   read nothing is left out of the answer, never defaulted.
 *
 * Every length is in cells of the picture's own lattice (`raster.cell`
 * pixels), so one recipe serves every picture of the lattice at any size.
 */
import { ENCOUNTER_TERRAINS } from "../../formation/encounter-terrains.mjs";
import { pointInRing } from "../scene-binding.mjs";

/** The coarse grounds: the `ground` of every encounter terrain that has one. A point's `terrain` is one of these or an encounter terrain that stands on one. */
export const GROUNDS = Object.freeze([...new Set(Object.values(ENCOUNTER_TERRAINS).map((t) => t.ground).filter(Boolean))].sort());

/** The refusal codes a flood, a glyph, a mode, a join, a stated cell or an outside point is answered with. */
export const TERRAIN_REFUSALS = Object.freeze([
  "leak", "unbounded", "outside-on-nothing", "no-contrast", "seed-on-nothing", "seed-no-ink", "not-a-mark", "cell-outside-frame", "join-no-ends", "seed-outside",
]);

/** The modes a flood point may read in besides the plain flood: the ink a flood from outside never reached, the closed ink component at the seed. */
export const MODES = Object.freeze(["inward", "mass"]);

/** How far a join looks for ink ends, in cells, where its point states no `reach`. */
export const JOIN_REACH = 2;
/** The cosine two ends' directions from the join's point must lie under to face each other, and the width of a join's stroke in cells. */
const JOIN_OPPOSITE = -0.8;
const JOIN_PEN = 0.05;
/** The gap a mode's piece is closed over before its holes are filled, in cells. */
const MODE_CLOSING = 0.1;
/** How much further than the ordinary closing the ink is closed for the outside flood an inward read takes its complement of, in cells: it stops the flood at an outline's small gaps, and never shrinks what the read takes. */
const INWARD_WIDEN = 0.1;

/** The share of a cell a seed may be moved to reach paper, and the reach of a mark's own pixel lookup, in cells. */
export const SEED_MOVE = 0.15;
const MARK_SEED_REACH = 0.3;
/** The rim a flooded outline takes beyond its paper, in cells. */
export const FLOOD_RIM = 0.17;
/** A mark's largest side in cells, how far its box and ink area may differ from the learned one, and the disc each like mark paints, in cells. */
const MARK_MAX = 1.2;
const MARK_TOLERANCE = 0.45;
const MARK_DISC = 0.55;
/** Share of a cell's pixels a key (or, for a pairing, each of its two grounds) must cover to be that cell's. */
export const MIN_COVER = 0.5;

/**
 * A boolean raster grown by a square of `radius` pixels (the closing a barrier
 * takes over gaps): every pixel within `radius` of a set one is set. Separable,
 * so a large raster costs two passes.
 * @param {Uint8Array} mask `width * height` of 0 and 1
 * @returns {Uint8Array}
 */
export function closeMask(mask, width, height, radius) {
  if (radius <= 0) return mask;
  const a = new Uint8Array(width * height);
  const b = new Uint8Array(width * height);
  const prefix = new Int32Array(Math.max(width, height) + 1);
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) prefix[x + 1] = prefix[x] + mask[row + x];
    for (let x = 0; x < width; x++) a[row + x] = prefix[Math.min(width, x + radius + 1)] - prefix[Math.max(0, x - radius)] > 0 ? 1 : 0;
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) prefix[y + 1] = prefix[y] + a[y * width + x];
    for (let y = 0; y < height; y++) b[y * width + x] = prefix[Math.min(height, y + radius + 1)] - prefix[Math.max(0, y - radius)] > 0 ? 1 : 0;
  }
  return b;
}

/**
 * A boolean raster closed in the morphological sense: grown by a square of
 * `radius` pixels, then shrunk by the same, so a crack or sliver narrower than
 * the square fills and the rest keeps its shape. The raster's edge decides
 * neither pass.
 * @param {Uint8Array} mask `width * height` of 0 and 1
 * @returns {Uint8Array}
 */
export function shutMask(mask, width, height, radius) {
  if (radius <= 0) return mask;
  const grown = closeMask(mask, width, height, radius);
  const unset = new Uint8Array(width * height);
  for (let i = 0; i < unset.length; i++) unset[i] = grown[i] ? 0 : 1;
  const eaten = closeMask(unset, width, height, radius);
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = eaten[i] ? 0 : 1;
  return out;
}

/** A mask with every hole filled: the pixels of the unset ground not connected to the border join it. */
function fillHoles(mask, width, height) {
  const outer = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;
  const push = (i) => {
    if (!mask[i] && !outer[i]) { outer[i] = 1; queue[tail++] = i; }
  };
  for (let x = 0; x < width; x++) { push(x); push((height - 1) * width + x); }
  for (let y = 0; y < height; y++) { push(y * width); push(y * width + width - 1); }
  while (head < tail) {
    const i = queue[head++];
    const x = i % width;
    const y = (i / width) | 0;
    if (x > 0) push(i - 1);
    if (x < width - 1) push(i + 1);
    if (y > 0) push(i - width);
    if (y < height - 1) push(i + width);
  }
  const out = new Uint8Array(width * height);
  for (let i = 0; i < out.length; i++) out[i] = outer[i] ? 0 : 1;
  return out;
}

/**
 * The share of each cell's pixels a crop mask covers.
 * @param {{cellOf: Int32Array, pix: Int32Array, width: number, n: number}} raster
 * @param {{x0: number, y0: number, w: number, h: number, data: Uint8Array}} mask
 * @returns {Float32Array} one share per frame cell
 */
export function maskCover(raster, mask) {
  const counts = new Int32Array(raster.n);
  const { x0, y0, w, h, data } = mask;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!data[y * w + x]) continue;
      const i = raster.cellOf[(y0 + y) * raster.width + x0 + x];
      if (i >= 0) counts[i]++;
    }
  }
  const cover = new Float32Array(raster.n);
  for (let i = 0; i < raster.n; i++) cover[i] = raster.pix[i] ? counts[i] / raster.pix[i] : 0;
  return cover;
}

/**
 * The nearest pixel to `(x, y)` for which `test(index)` holds, searched in
 * growing squares up to `SEED_MOVE` cells, or null.
 */
function nearestWhere(raster, test, x, y) {
  const { width, height } = raster;
  const radius = Math.ceil(SEED_MOVE * raster.cell);
  const sx = Math.round(x);
  const sy = Math.round(y);
  for (let d = 0; d <= radius; d++) {
    for (let dy = -d; dy <= d; dy++) {
      for (let dx = -d; dx <= d; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
        const px = sx + dx;
        const py = sy + dy;
        if (px >= 0 && py >= 0 && px < width && py < height && test(py * width + px)) return [px, py];
      }
    }
  }
  return null;
}

/**
 * The nearest pixel to `(x, y)` that is paper (not ink), searched in growing
 * squares up to `SEED_MOVE` cells, or null.
 */
export function nearestPaper(raster, ink, x, y) {
  return nearestWhere(raster, (i) => !ink[i], x, y);
}

/**
 * Flood the closed outline a seed stands in. The seed moves to the nearest paper
 * within `SEED_MOVE` cells; the flood is 4-connected paper bounded by the closed
 * ink barrier (`ink.bar`, else `ink.ink`), and the piece is the paper plus a
 * `rim` of cells, holes filled. A flood that reaches a pixel of `outside` or
 * passes `max` cells is the refusal `leak` and paints nothing.
 * @param {{width: number, height: number, cell: number, area: number}} raster
 * @param {{ok: boolean, ink: Uint8Array, bar?: Uint8Array}} ink
 * @param {number[]} at the seed, in pixels
 * @param {{max?: number, rim?: number, outside?: Uint8Array|null}} [options] `max` in cells; `outside` a mask of pixels that lie outside every outline
 * @returns {{mask: object, seed: number[], pixels: number}|{refusal: string, detail?: string}}
 */
export function floodPiece(raster, ink, at, { max, rim = FLOOD_RIM, outside = null } = {}) {
  const { width: W, height: H } = raster;
  if (!ink.ok) return { refusal: "no-contrast" };
  if (!(max > 0) && !outside) return { refusal: "unbounded" };
  const found = nearestPaper(raster, ink.bar ?? ink.ink, at[0], at[1]);
  if (!found) return { refusal: "seed-on-nothing" };
  const barrier = ink.bar ?? ink.ink;
  const limit = max > 0 ? max * raster.area : Infinity;
  const seen = new Uint8Array(W * H);
  const queue = new Int32Array(Math.min(W * H, Number.isFinite(limit) ? limit + 8 : W * H));
  let head = 0;
  let tail = 0;
  let count = 0;
  let x0 = W;
  let y0 = H;
  let x1 = 0;
  let y1 = 0;
  queue[tail++] = found[1] * W + found[0];
  seen[queue[0]] = 1;
  while (head < tail) {
    const i = queue[head++];
    const x = i % W;
    const y = (i / W) | 0;
    if (outside?.[i]) return { refusal: "leak", detail: "flood reached an outside point" };
    if (++count > limit) return { refusal: "leak", detail: `flood past ${max} cells` };
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
      if (j < 0 || seen[j] || barrier[j]) continue;
      seen[j] = 1;
      if (tail >= queue.length) return { refusal: "leak", detail: "queue" };
      queue[tail++] = j;
    }
  }
  const r = Math.max(1, Math.round(rim * raster.cell));
  const cx0 = Math.max(0, x0 - r - 1);
  const cy0 = Math.max(0, y0 - r - 1);
  const cx1 = Math.min(W - 1, x1 + r + 1);
  const cy1 = Math.min(H - 1, y1 + r + 1);
  const w = cx1 - cx0 + 1;
  const h = cy1 - cy0 + 1;
  let data = new Uint8Array(w * h);
  for (let k = 0; k < tail; k++) {
    const i = queue[k];
    data[((i / W | 0) - cy0) * w + (i % W - cx0)] = 1;
  }
  data = fillHoles(closeMask(data, w, h, r), w, h);
  return { mask: { x0: cx0, y0: cy0, w, h, data }, seed: found, pixels: count };
}

/** The 8-connected ink components inside a pixel window: their labels and, per component, size, box and pixel sums. */
function inkComponents(ink, W, wx0, wy0, wx1, wy1) {
  const w = wx1 - wx0 + 1;
  const h = wy1 - wy0 + 1;
  const lab = new Int32Array(w * h);
  const comps = [];
  const stack = new Int32Array(w * h);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      if (lab[j * w + i] || !ink[(wy0 + j) * W + wx0 + i]) continue;
      const c = { n: 0, x0: i, y0: j, x1: i, y1: j, sx: 0, sy: 0 };
      comps.push(c);
      const id = comps.length;
      let top = 0;
      stack[top++] = j * w + i;
      lab[j * w + i] = id;
      while (top) {
        const k = stack[--top];
        const x = k % w;
        const y = (k / w) | 0;
        c.n++;
        c.sx += x;
        c.sy += y;
        if (x < c.x0) c.x0 = x;
        if (x > c.x1) c.x1 = x;
        if (y < c.y0) c.y0 = y;
        if (y > c.y1) c.y1 = y;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const X = x + dx;
            const Y = y + dy;
            if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
            const kk = Y * w + X;
            if (!lab[kk] && ink[(wy0 + Y) * W + wx0 + X]) { lab[kk] = id; stack[top++] = kk; }
          }
        }
      }
    }
  }
  return { lab, comps, w, h };
}

/**
 * Learn the mark at a seed and spread it over the marks like it within `reach`
 * cells. The mark is the ink component nearest the seed within 0.3 cell; it must
 * be at least three pixels and at most 1.2 cells on a side (`not-a-mark`
 * otherwise), and a like mark has its box within 45% on each side and 0.4 to 2.5
 * times its ink. Each like mark paints a disc of 0.55 cell.
 * @param {{width: number, height: number, cell: number}} raster
 * @param {{ok: boolean, ink: Uint8Array}} ink
 * @param {number[]} at the seed, in pixels
 * @param {number} reach in cells
 * @returns {{mask: object, instances: number, centres: number[][], glyph: number[]}|{refusal: string, detail?: string}}
 */
export function glyphPiece(raster, ink, at, reach) {
  if (!ink.ok) return { refusal: "no-contrast" };
  const { width: W, height: H, cell } = raster;
  const [sx, sy] = at;
  const R = Math.round(reach * cell);
  const wx0 = Math.max(0, Math.round(sx) - R);
  const wy0 = Math.max(0, Math.round(sy) - R);
  const wx1 = Math.min(W - 1, Math.round(sx) + R);
  const wy1 = Math.min(H - 1, Math.round(sy) + R);
  if (wx1 < wx0 || wy1 < wy0) return { refusal: "seed-no-ink" };
  const { comps, lab, w: lw } = inkComponents(ink.ink, W, wx0, wy0, wx1, wy1);
  if (!comps.length) return { refusal: "seed-no-ink" };
  const centres = comps.map((c) => [wx0 + c.sx / c.n, wy0 + c.sy / c.n]);
  let best = -1;
  let bestD = Infinity;
  const rs = Math.ceil(MARK_SEED_REACH * cell);
  for (let dy = -rs; dy <= rs; dy++) {
    for (let dx = -rs; dx <= rs; dx++) {
      const x = Math.round(sx) + dx - wx0;
      const y = Math.round(sy) + dy - wy0;
      if (x < 0 || y < 0 || x >= lw || y >= wy1 - wy0 + 1) continue;
      const l = lab[y * lw + x];
      if (l && dx * dx + dy * dy < bestD) { bestD = dx * dx + dy * dy; best = l - 1; }
    }
  }
  if (best < 0) return { refusal: "seed-no-ink", detail: "no ink within 0.3 cell of the seed" };
  const g = comps[best];
  const gw = g.x1 - g.x0 + 1;
  const gh = g.y1 - g.y0 + 1;
  if (Math.max(gw, gh) > MARK_MAX * cell || g.n < 3) return { refusal: "not-a-mark", detail: `component ${gw}x${gh} px, ${(Math.max(gw, gh) / cell).toFixed(2)} cells` };
  const like = [];
  comps.forEach((c, k) => {
    const w = c.x1 - c.x0 + 1;
    const h = c.y1 - c.y0 + 1;
    const ratio = c.n / g.n;
    if (Math.abs(w / gw - 1) <= MARK_TOLERANCE && Math.abs(h / gh - 1) <= MARK_TOLERANCE && ratio >= 0.4 && ratio <= 2.5 && Math.hypot(centres[k][0] - sx, centres[k][1] - sy) <= R) like.push(k);
  });
  const rp = Math.round(MARK_DISC * cell);
  const w = wx1 - wx0 + 1;
  const h = wy1 - wy0 + 1;
  const data = new Uint8Array(w * h);
  for (const k of like) {
    const cx = Math.round(centres[k][0]) - wx0;
    const cy = Math.round(centres[k][1]) - wy0;
    for (let dy = -rp; dy <= rp; dy++) {
      for (let dx = -rp; dx <= rp; dx++) {
        if (dx * dx + dy * dy > rp * rp) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x >= 0 && y >= 0 && x < w && y < h) data[y * w + x] = 1;
      }
    }
  }
  return { mask: { x0: wx0, y0: wy0, w, h, data }, instances: like.length, centres: like.map((k) => centres[k]), glyph: [gw, gh, g.n] };
}

/**
 * The two ink ends a join point closes: the ink pixel nearest the point within
 * `reach` cells, and the nearest ink pixel on the far side of the point from it
 * (the direction from the point to the two lies under `JOIN_OPPOSITE`, the
 * wall program's rule for an opening between two open ends). A point on ink, with
 * no ink in reach or with no end facing the first, is refused `join-no-ends`.
 * @param {{width: number, height: number, cell: number}} raster
 * @param {{ok: boolean, ink: Uint8Array}} ink
 * @param {number[]} at the point, in pixels
 * @param {number} [reach] in cells
 * @returns {{from: number[], to: number[], length: number}|{refusal: string, detail?: string}} `length` is in cells
 */
export function joinEnds(raster, ink, at, reach = JOIN_REACH) {
  if (!ink.ok) return { refusal: "no-contrast" };
  const { width: W, height: H, cell } = raster;
  const R = reach * cell;
  const ends = [];
  const x0 = Math.max(0, Math.floor(at[0] - R));
  const y0 = Math.max(0, Math.floor(at[1] - R));
  const x1 = Math.min(W - 1, Math.ceil(at[0] + R));
  const y1 = Math.min(H - 1, Math.ceil(at[1] + R));
  let first = null;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!ink.ink[y * W + x]) continue;
      const d = Math.hypot(x - at[0], y - at[1]);
      if (d > R) continue;
      ends.push([x, y, d]);
      if (!first || d < first[2]) first = [x, y, d];
    }
  }
  if (!first) return { refusal: "join-no-ends", detail: "no ink within reach" };
  if (first[2] < 1) return { refusal: "join-no-ends", detail: "the point stands on ink" };
  const ux = (first[0] - at[0]) / first[2];
  const uy = (first[1] - at[1]) / first[2];
  let far = null;
  for (const [x, y, d] of ends) {
    if (((x - at[0]) * ux + (y - at[1]) * uy) / d < JOIN_OPPOSITE && (!far || d < far[2])) far = [x, y, d];
  }
  if (!far) return { refusal: "join-no-ends", detail: "no end faces the nearest" };
  return { from: [first[0], first[1]], to: [far[0], far[1]], length: Math.hypot(far[0] - first[0], far[1] - first[1]) / cell };
}

/**
 * Draw a straight stroke between two pixels into a mask, `JOIN_PEN` cells wide
 * (never under three pixels), so a flood cannot pass between its pixels.
 * @param {Uint8Array} mask `width * height`, set in place
 * @param {{width: number, height: number, cell: number}} raster
 * @param {number[]} from
 * @param {number[]} to
 */
export function drawStroke(mask, raster, from, to) {
  const { width: W, height: H, cell } = raster;
  const r = Math.max(1, Math.round((JOIN_PEN * cell) / 2));
  const steps = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) * 2) + 1;
  for (let t = 0; t <= steps; t++) {
    const x = Math.round(from[0] + ((to[0] - from[0]) * t) / steps);
    const y = Math.round(from[1] + ((to[1] - from[1]) * t) / steps);
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const X = x + dx;
        const Y = y + dy;
        if (X >= 0 && Y >= 0 && X < W && Y < H) mask[Y * W + X] = 1;
      }
    }
  }
}

/**
 * What an inward read takes from: the paper pixels a flood from the `outside`
 * pixels never reaches (4-connected, stopped by the barrier `ink.bar` closed a
 * further `INWARD_WIDEN` cells), closed over `MODE_CLOSING` cells so the pockets
 * a drawing's strokes split an outline's inside into join up.
 * @param {{width: number, height: number, cell: number}} raster
 * @param {{bar: Uint8Array}} ink
 * @param {Uint8Array} outside the outside pixels
 * @returns {Uint8Array} 1 where the closed, unreached paper lies
 */
export function inwardField(raster, ink, outside) {
  const { width: W, height: H } = raster;
  const barrier = INWARD_WIDEN > 0 ? closeMask(ink.bar, W, H, Math.round(INWARD_WIDEN * raster.cell)) : ink.bar;
  const reached = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < outside.length; i++) if (outside[i] && !barrier[i]) { reached[i] = 1; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++];
    const x = i % W;
    const y = (i / W) | 0;
    for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
      if (j < 0 || reached[j] || barrier[j]) continue;
      reached[j] = 1;
      queue[tail++] = j;
    }
  }
  const unreached = new Uint8Array(W * H);
  for (let i = 0; i < unreached.length; i++) unreached[i] = reached[i] || barrier[i] ? 0 : 1;
  return shutMask(unreached, W, H, Math.round(MODE_CLOSING * raster.cell));
}

/**
 * The 8-connected component of the pixels `test` holds that contains `start`,
 * as its pixel indices, or null where it passes `limit` pixels.
 */
function componentFrom(W, H, test, start, limit) {
  const seen = new Uint8Array(W * H);
  const queue = new Int32Array(Number.isFinite(limit) ? Math.min(W * H, limit + 8) : W * H);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  seen[start] = 1;
  while (head < tail) {
    const i = queue[head++];
    const x = i % W;
    const y = (i / W) | 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx;
        const Y = y + dy;
        if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
        const j = Y * W + X;
        if (seen[j] || !test(j)) continue;
        if (tail >= queue.length) return null;
        seen[j] = 1;
        queue[tail++] = j;
      }
    }
  }
  return queue.subarray(0, tail);
}

/**
 * A mode's piece from the pixels of its component: the pixels set in a mask
 * with a margin, closed over `MODE_CLOSING` cells, every hole filled. A piece
 * whose area passes `limit` pixels, or that holds an `outside` pixel, is the
 * refusal `leak`.
 */
function modePiece(raster, list, limit, outside, max, rim = 0) {
  const { width: W, height: H, cell } = raster;
  const r = Math.max(1, Math.round(MODE_CLOSING * cell), Math.round(rim * cell));
  let x0 = W;
  let y0 = H;
  let x1 = 0;
  let y1 = 0;
  for (const i of list) {
    const x = i % W;
    const y = (i / W) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const cx0 = Math.max(0, x0 - r - 1);
  const cy0 = Math.max(0, y0 - r - 1);
  const w = Math.min(W - 1, x1 + r + 1) - cx0 + 1;
  const h = Math.min(H - 1, y1 + r + 1) - cy0 + 1;
  let data = new Uint8Array(w * h);
  for (const i of list) data[((i / W | 0) - cy0) * w + (i % W - cx0)] = 1;
  if (rim > 0) data = closeMask(data, w, h, Math.round(rim * cell));
  data = fillHoles(shutMask(data, w, h, Math.max(1, Math.round(MODE_CLOSING * cell))), w, h);
  let area = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!data[y * w + x]) continue;
      area++;
      if (outside?.[(cy0 + y) * W + cx0 + x]) return { refusal: "leak", detail: "piece holds an outside point" };
    }
  }
  if (area > limit) return { refusal: "leak", detail: `piece past ${max} cells` };
  return { mask: { x0: cx0, y0: cy0, w, h, data }, pixels: area };
}

/**
 * Read inward: the closed paper a flood from the `outside` pixels never reached
 * (`inwardField`). The seed moves to the nearest such pixel within `SEED_MOVE`
 * cells (`seed-outside` where there is none: the seed stands in what outside
 * reaches); the piece is that pixel's 8-connected component, a `FLOOD_RIM` of
 * cells beyond it, holes filled. It is refused `leak` past `max` cells or where
 * it holds an outside pixel, and `unbounded` where the recipe states no outside
 * point.
 * @param {{width: number, height: number, cell: number, area: number}} raster
 * @param {{ok: boolean}} ink
 * @param {number[]} at the seed, in pixels
 * @param {{max?: number, outside?: Uint8Array|null, field?: Uint8Array|null}} [options] `field` is `inwardField`'s answer for the same ink
 * @returns {{mask: object, seed: number[], pixels: number}|{refusal: string, detail?: string}}
 */
export function inwardPiece(raster, ink, at, { max, outside = null, field = null } = {}) {
  if (!ink.ok) return { refusal: "no-contrast" };
  if (!outside || !field) return { refusal: "unbounded" };
  const { width: W, height: H } = raster;
  const seed = nearestWhere(raster, (i) => field[i], at[0], at[1]);
  if (!seed) return { refusal: "seed-outside" };
  const limit = max > 0 ? max * raster.area : Infinity;
  const list = componentFrom(W, H, (i) => field[i], seed[1] * W + seed[0], limit);
  if (!list) return { refusal: "leak", detail: `component past ${max} cells` };
  const piece = modePiece(raster, list, limit, outside, max, FLOOD_RIM);
  return piece.refusal ? piece : { ...piece, seed };
}

/**
 * Read as a mass: the 8-connected component of the closed ink barrier (`ink.bar`)
 * at the seed, closed over `MODE_CLOSING` cells and filled. The seed moves to
 * the nearest barrier pixel within `SEED_MOVE` cells (`seed-no-ink` where there
 * is none); a component or piece past `max` cells, or one holding an outside
 * pixel, is `leak`; with neither `max` nor an outside pixel it is `unbounded`.
 * @param {{width: number, height: number, cell: number, area: number}} raster
 * @param {{ok: boolean, bar?: Uint8Array}} ink
 * @param {number[]} at the seed, in pixels
 * @param {{max?: number, outside?: Uint8Array|null}} [options]
 * @returns {{mask: object, seed: number[], pixels: number}|{refusal: string, detail?: string}}
 */
export function massPiece(raster, ink, at, { max, outside = null } = {}) {
  if (!ink.ok) return { refusal: "no-contrast" };
  if (!(max > 0) && !outside) return { refusal: "unbounded" };
  const { width: W, height: H } = raster;
  const seed = nearestWhere(raster, (i) => ink.bar[i], at[0], at[1]);
  if (!seed) return { refusal: "seed-no-ink" };
  const limit = max > 0 ? max * raster.area : Infinity;
  const list = componentFrom(W, H, (i) => ink.bar[i], seed[1] * W + seed[0], limit);
  if (!list) return { refusal: "leak", detail: `component past ${max} cells` };
  const piece = modePiece(raster, list, limit, outside, max);
  return piece.refusal ? piece : { ...piece, seed };
}

/**
 * The frame cells whose centre a ring holds, in frame order.
 * @param {{cells: {x: number, y: number}[]}} frame
 * @param {number[]} ring flat `[x, y, x, y, ...]` in output page points
 * @returns {number[]} frame cell indices
 */
export function regionCells(frame, ring) {
  const out = [];
  frame.cells.forEach((c, i) => { if (pointInRing(c.x, c.y, ring)) out.push(i); });
  return out;
}

/**
 * The frame cells a recipe's points state: every `cell` point's cell and every
 * stated `region`'s cells (an exclusion is no statement), later points over
 * earlier ones. With the `else` polygons (`elseCells`), the only things that weigh.
 * @param {{cells: object[], indexOf: (q: number, r: number) => number}} frame
 * @param {{points?: object[]}} recipe a `scene.country` item
 * @returns {Map<number, string|{point: number}>} frame cell index to the terrain it is stated as, or `{point}` (the point's index in the recipe) where a keyed point states it
 */
export function statedCells(frame, recipe) {
  const out = new Map();
  (recipe?.points ?? []).forEach((p, k) => {
    const value = Array.isArray(p?.keyFrom) ? { point: k } : p?.terrain;
    if (Array.isArray(p?.cell)) {
      const i = frame.indexOf(p.cell[0], p.cell[1]);
      if (i >= 0) out.set(i, value);
    } else if (Array.isArray(p?.region) && !p.exclude) {
      for (const i of regionCells(frame, p.region)) out.set(i, value);
    }
  });
  return out;
}

/** Whether a stated cell's value is a keyed point's placeholder, `{point}` (the recipe's own index of the point), and not a terrain. */
export const isKeyedValue = (value) => Boolean(value) && typeof value === "object";

/**
 * The count of frame cells that two keyed points of a recipe both claim: the
 * later point's key wins them (`statedCells`), and the register lint reports
 * the count so a ring that overlaps another is seen.
 * @param {{cells: object[], indexOf: (q: number, r: number) => number}} frame
 * @param {{points?: object[]}} recipe a `scene.country` item
 * @returns {number}
 */
export function keyedOverlaps(frame, recipe) {
  const seen = new Set();
  let twice = 0;
  for (const p of recipe?.points ?? []) {
    if (!Array.isArray(p?.keyFrom) || p.exclude) continue;
    const own = Array.isArray(p.cell) ? [frame.indexOf(p.cell[0], p.cell[1])].filter((i) => i >= 0) : Array.isArray(p.region) ? regionCells(frame, p.region) : [];
    for (const i of own) {
      if (seen.has(i)) twice++;
      else seen.add(i);
    }
  }
  return twice;
}

/**
 * The frame cells the `else` polygons of a recipe's points hold, each with the
 * terrain of the point that carries it (later points over earlier ones).
 * @param {{cells: object[]}} frame
 * @param {{points?: object[]}} recipe a `scene.country` item
 * @returns {Map<number, string>} frame cell index to the terrain
 */
export function elseCells(frame, recipe) {
  const out = new Map();
  for (const p of recipe?.points ?? []) {
    if (Array.isArray(p?.else)) for (const i of regionCells(frame, p.else)) out.set(i, p.terrain);
  }
  return out;
}

/**
 * Whether a keyed ring (a region or cell point that takes its terrain from the
 * Judge's copy, `keyFrom`) weighs in a recipe's share. It does not: the ring
 * applies an imported terrain to an area, which counts for nothing (docs/importer/DECISIONS.md,
 * "A region recipe's area may take its terrain from a word the Judge's copy prints
 * about it"). This is the one line that makes it weigh like a stated area again.
 */
export const KEYED_RING_WEIGHS = false;

/**
 * The cells of a frame a recipe weighs, as a set of frame indices: its stated
 * cells and stated regions, and every `else` polygon whether or not its point
 * is ever refused. A seed, a join, the default ground, an exclusion and a keyed
 * ring (unless `KEYED_RING_WEIGHS`) weigh nothing.
 * @param {object} frame
 * @param {object} recipe
 * @param {{keyed?: boolean}} [options] `keyed` overrides `KEYED_RING_WEIGHS`
 * @returns {Set<number>}
 */
export function weighedCells(frame, recipe, { keyed = KEYED_RING_WEIGHS } = {}) {
  const stated = [...statedCells(frame, recipe)].filter(([, value]) => keyed || !isKeyedValue(value)).map(([i]) => i);
  return new Set([...stated, ...elseCells(frame, recipe).keys()]);
}

/**
 * What share of a frame's cells a recipe weighs.
 * @param {{cells: object[], n: number}} frame
 * @returns {{weighed: number, cells: number, share: number}} `share` is a fraction of `cells`
 */
export function cellShare(frame, recipe) {
  const weighed = weighedCells(frame, recipe).size;
  return { weighed, cells: frame.n, share: frame.n ? weighed / frame.n : 0 };
}

/**
 * The ground a point's `terrain` stands for: the terrain itself where it is a
 * ground, else the `ground` of the encounter terrain it names; null for a name
 * the register lacks and for a route, which stands on no ground.
 * @param {*} terrain
 * @returns {string|null}
 */
export function terrainGround(terrain) {
  if (GROUNDS.includes(terrain)) return terrain;
  return typeof terrain === "string" && Object.hasOwn(ENCOUNTER_TERRAINS, terrain) ? ENCOUNTER_TERRAINS[terrain].ground ?? null : null;
}

/**
 * Settle the pieces into one key per frame cell. A stated cell wins (a cell a keyed point states is `{q, r, key: null, by: "keyed", point}`, its key resolved later by `applyKeys`), then a
 * `fallback` cell (the polygon of a point that was refused, `by: "else"`); else an
 * exclusion leaves the cell unread; else the key whose pieces cover at least
 * `minCover` of the cell (the largest cover, the earliest piece on a tie); a cell
 * nothing paints is `defaulted`, never put in `cells`. A key is the point's
 * `terrain`: a ground or an encounter terrain that stands on one.
 *
 * Then each `fine` pairing `{of: [groundA, groundB], key}` composes the cells the
 * vote decided from the page (never a stated, `else`, excluded or defaulted cell)
 * where the pieces standing on each ground (`terrainGround`) cover at least
 * `minCover` of it: the cell takes the pairing's `key`, `by: "pair"`. A cell two
 * pairings claim keeps the key the vote gave it and is listed in `conflicts`.
 * @param {{cells: {q: number, r: number}[], n: number}} frame
 * @param {{pieces: {terrain: string, kind: string, cover: Float32Array, mask?: object}[], stated: Map<number, string|{point: number}>, fallback?: Map<number, string>, excluded: Set<number>, minCover?: number, fine?: {of: string[], key: string}[]}} read
 * @returns {{cells: {q: number, r: number, key: string|null, by: string, point?: number}[], defaulted: {q: number, r: number}[], excluded: {q: number, r: number}[], conflicts: {q: number, r: number, keys: string[]}[]}}
 */
export function voteCells(frame, { pieces, stated, fallback = new Map(), excluded, minCover = MIN_COVER, fine = [] }) {
  const raster = frame.raster;
  const coverOf = (test) => {
    const sum = new Float32Array(frame.n);
    const paint = new Uint8Array(raster.width * raster.height);
    for (const p of pieces) {
      if (!test(p)) continue;
      const { x0, y0, w, h, data } = p.mask;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[y * w + x]) paint[(y0 + y) * raster.width + x0 + x] = 1;
    }
    const counts = new Int32Array(frame.n);
    for (let i = 0; i < paint.length; i++) if (paint[i] && raster.cellOf[i] >= 0) counts[raster.cellOf[i]]++;
    for (let i = 0; i < frame.n; i++) sum[i] = raster.pix[i] ? counts[i] / raster.pix[i] : 0;
    return sum;
  };
  const keys = [...new Set(pieces.map((p) => p.terrain))];
  const cover = new Map(keys.map((key) => [key, coverOf((p) => p.terrain === key)]));
  const cells = [];
  const defaulted = [];
  const left = [];
  const voted = new Map();
  for (let i = 0; i < frame.n; i++) {
    const { q, r } = frame.cells[i];
    if (stated.has(i)) {
      const value = stated.get(i);
      cells.push(isKeyedValue(value) ? { q, r, key: null, by: "keyed", point: value.point } : { q, r, key: value, by: "stated" });
      continue;
    }
    if (fallback.has(i)) { cells.push({ q, r, key: fallback.get(i), by: "else" }); continue; }
    if (excluded.has(i)) { left.push({ q, r }); continue; }
    let top = null;
    let best = 0;
    for (const key of keys) {
      const c = cover.get(key)[i];
      if (c > best) { best = c; top = key; }
    }
    if (top === null || best < minCover) { defaulted.push({ q, r }); continue; }
    let by = "flood";
    let most = 0;
    for (const p of pieces) if (p.terrain === top && p.cover[i] > most) { most = p.cover[i]; by = p.kind; }
    voted.set(i, cells.length);
    cells.push({ q, r, key: top, by });
  }
  const onGround = new Map();
  const claims = new Map();
  for (const { of, key } of fine) {
    const [a, b] = of;
    for (const g of [a, b]) if (!onGround.has(g)) onGround.set(g, coverOf((p) => terrainGround(p.terrain) === g));
    for (const i of voted.keys()) {
      if (onGround.get(a)[i] < minCover || onGround.get(b)[i] < minCover) continue;
      if (!claims.has(i)) claims.set(i, []);
      claims.get(i).push(key);
    }
  }
  const conflicts = [];
  for (const [i, claimed] of [...claims].sort((x, y) => x[0] - y[0])) {
    const { q, r } = frame.cells[i];
    if (claimed.length === 1) cells[voted.get(i)] = { q, r, key: claimed[0], by: "pair" };
    else conflicts.push({ q, r, keys: claimed });
  }
  return { cells, defaulted, excluded: left, conflicts };
}

/**
 * Put the keys the Judge's copy gave a read's keyed points into its cells. A cell
 * of a keyed point (`by: "keyed"`) takes its point's key; a point with no key
 * (`keys[point]` null or absent: the area's hints did not read) leaves its cells
 * out of the answer, listed in `report.keyed.blank`, for the brush: they are
 * never defaulted and never guessed. Every other cell, and a read with no keyed
 * point, comes back as it was.
 * @param {{cells: object[], report: object}} read a decode (`decodeHexMap`)
 * @param {Record<number, string|null>} keys the key of each keyed point, by its index in the recipe
 * @returns {{cells: object[], report: object}} the read with its keyed cells resolved
 */
export function applyKeys(read, keys) {
  if (read.cells.every((c) => !(c.by === "keyed"))) return read;
  const cells = [];
  const blank = [];
  for (const c of read.cells) {
    const key = c.by === "keyed" ? keys?.[c.point] : null;
    if (c.by !== "keyed") cells.push(c);
    else if (typeof key === "string" && key) cells.push({ ...c, key });
    else blank.push({ q: c.q, r: c.r, point: c.point });
  }
  return { ...read, cells, report: { ...read.report, keyed: { cells: cells.filter((c) => c.by === "keyed").length, blank } } };
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isPoint = (v) => Array.isArray(v) && v.length === 2 && v.every(isNum);
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isRing = (v) => Array.isArray(v) && v.length >= 6 && v.length % 2 === 0 && v.every(isNum);

/** The keys a `country` item, each of its `fine` pairings and each of its points may carry. */
const ITEM_KEYS = Object.freeze(["serves", "ground", "outside", "points", "fine", "note"]);
const FINE_KEYS = Object.freeze(["of", "key", "ref"]);
const POINT_KEYS = Object.freeze(["at", "cell", "region", "join", "terrain", "keyFrom", "reach", "max", "mode", "else", "exclude", "ref", "note"]);

/** What is wrong with a name used as a point's terrain or a pairing's key, as the rest of a sentence; null when it stands on a ground. */
function terrainProblem(name) {
  if (terrainGround(name)) return null;
  const shown = JSON.stringify(name);
  if (typeof name === "string" && Object.hasOwn(ENCOUNTER_TERRAINS, name)) return `${shown} is a route, which stands on no ground`;
  return `${shown} is neither a ground nor a key of the encounter terrain register`;
}

/** Everything wrong with an item's `fine` pairings, as sentences: see `countryProblems`. */
function fineProblems(fine, at) {
  if (!Array.isArray(fine)) return [`${at} must list pairings`];
  const out = [];
  const stated = new Map();
  fine.forEach((f, k) => {
    const where = `${at}[${k}]`;
    if (!isObject(f)) return void out.push(`${where} must be an object`);
    for (const key of Object.keys(f)) if (!FINE_KEYS.includes(key)) out.push(`${where} has an unknown key "${key}"`);
    const members = Array.isArray(f.of) && f.of.length === 2 ? f.of : null;
    if (!members) out.push(`${where}.of must name two grounds`);
    else {
      for (const m of members) if (!GROUNDS.includes(m)) out.push(`${where}.of names ${JSON.stringify(m)}, which is not a ground`);
      if (members[0] === members[1]) out.push(`${where}.of must name two different grounds`);
      else if (members.every((m) => GROUNDS.includes(m))) {
        const pair = [...members].sort().join("|");
        if (stated.has(pair)) out.push(`${where} pairs ${members.join(" and ")} again, as ${at}[${stated.get(pair)}] does`);
        else stated.set(pair, k);
      }
    }
    const named = typeof f.key === "string" && Object.hasOwn(ENCOUNTER_TERRAINS, f.key);
    if (!named) out.push(`${where}.key ${JSON.stringify(f.key)} is not a key of the encounter terrain register`);
    else if (!terrainGround(f.key)) out.push(`${where}.key ${JSON.stringify(f.key)} is a route, which stands on no ground`);
    else if (members && !members.includes(terrainGround(f.key))) out.push(`${where}.key ${JSON.stringify(f.key)} stands on ${terrainGround(f.key)}, which is neither of ${members.join(" and ")}`);
    if (typeof f.ref !== "string" || !f.ref) out.push(`${where} needs the page ref of the legend that draws the two symbols`);
  });
  return out;
}

/**
 * Everything wrong with a region output's `country`, as sentences; empty when it
 * holds together. `country` lists items `{serves, ground?, outside, points, fine?}`:
 * `serves` names pictures of the output's `decode` (`decode`, when given), each
 * picture served by one item at most and every `decode` picture served by one;
 * `ground` is a ground of `GROUNDS` and every point's `terrain` a ground or a key of
 * `ENCOUNTER_TERRAINS` that has one (`terrainGround`; a route and a name the
 * register lacks are refused); `outside` lists `[x, y]` page points. `fine` lists
 * pairings `{of, key, ref}`: `of` two different grounds, `key` an encounter terrain
 * standing on one of them, `ref` the legend page that draws the two symbols
 * together, each pair of grounds stated once. A point is a flood (`at`, optional `max` in cells; with
 * a `mode` of `MODES` it reads inward, which needs the item's `outside`, or as a
 * mass, which needs a `max` or an `outside`), a glyph (`at` and a `reach`), a join
 * (`join` `[x, y]` and an optional `reach` in cells; no terrain, it paints
 * nothing), a stated cell (`cell` `[q, r]`, whole numbers), a stated region
 * (`region`, a flat ring of at least three points) or an exclusion (`region` and
 * `exclude: true`, no terrain). A flood, mode or glyph point may carry an `else`
 * polygon (a flat ring), the region it states if the point is refused. A stated
 * cell, region or `else` takes its ground from the book's text and the point
 * carries the page `ref` it is read from; a region or cell may instead take it
 * from the Judge's copy, `keyFrom` listing the hint rows (`kind.terrainKey`, one per
 * book at most, which the register lint checks) its ground is read from, with no
 * `terrain` and no `ref` of its own.
 * @param {*} country the output's `scene.country`
 * @param {string[]} [decode] the output's `scene.decode`
 */
export function countryProblems(country, decode = null) {
  if (country === undefined) return [];
  if (!Array.isArray(country) || !country.length) return ["country must list at least one recipe"];
  const out = [];
  const served = new Map();
  country.forEach((item, i) => {
    const at = `country[${i}]`;
    if (!isObject(item)) return void out.push(`${at} must be an object`);
    for (const k of Object.keys(item)) if (!ITEM_KEYS.includes(k)) out.push(`${at} has an unknown key "${k}"`);
    if (!Array.isArray(item.serves) || !item.serves.length || item.serves.some((id) => typeof id !== "string" || !id)) out.push(`${at}.serves must list picture ids`);
    else {
      for (const id of item.serves) {
        if (decode && !decode.includes(id)) out.push(`${at}.serves names ${id}, which decode does not list`);
        if (served.has(id)) out.push(`${at}.serves names ${id}, which country[${served.get(id)}] already serves`);
        else served.set(id, i);
      }
    }
    if (item.ground !== undefined && !GROUNDS.includes(item.ground)) out.push(`${at}.ground must be one of ${GROUNDS.join(", ")}`);
    if (!Array.isArray(item.outside) || !item.outside.every(isPoint)) out.push(`${at}.outside must list [x, y] points`);
    if (item.fine !== undefined) out.push(...fineProblems(item.fine, `${at}.fine`));
    if (!Array.isArray(item.points) || !item.points.length) return void out.push(`${at}.points must list at least one point`);
    item.points.forEach((p, k) => {
      const where = `${at}.points[${k}]`;
      if (!isObject(p)) return void out.push(`${where} must be an object`);
      for (const key of Object.keys(p)) if (!POINT_KEYS.includes(key)) out.push(`${where} has an unknown key "${key}"`);
      const forms = ["at", "cell", "region", "join"].filter((f) => p[f] !== undefined);
      if (forms.length !== 1) return void out.push(`${where} must state exactly one of at, cell, region, join`);
      if (p.ref !== undefined && (typeof p.ref !== "string" || !p.ref)) out.push(`${where}.ref must be a page reference`);
      if (p.exclude !== undefined && (p.exclude !== true || forms[0] !== "region")) out.push(`${where}.exclude is true on a region only`);
      if (forms[0] === "join") {
        if (!isPoint(p.join)) out.push(`${where}.join must be [x, y]`);
        if (p.reach !== undefined && !(isNum(p.reach) && p.reach > 0)) out.push(`${where}.reach must be a positive number of cells`);
        for (const key of ["terrain", "max", "mode", "else", "ref"]) if (p[key] !== undefined) out.push(`${where} is a join and states no ${key}`);
        return;
      }
      const keyed = p.keyFrom !== undefined;
      if (keyed) {
        if (forms[0] !== "region" && forms[0] !== "cell") out.push(`${where}.keyFrom belongs to a region or a cell`);
        if (p.exclude) out.push(`${where} is an exclusion and takes no keyFrom`);
        if (p.terrain !== undefined) out.push(`${where} takes its terrain from keyFrom or states it, not both`);
        if (!Array.isArray(p.keyFrom) || !p.keyFrom.length || p.keyFrom.some((id) => typeof id !== "string" || !id.includes("."))) out.push(`${where}.keyFrom must list hint row ids`);
        else if (new Set(p.keyFrom).size !== p.keyFrom.length) out.push(`${where}.keyFrom lists a hint row twice`);
      }
      if (p.exclude) {
        if (p.terrain !== undefined) out.push(`${where} is an exclusion and states no terrain`);
      } else if (!keyed) {
        const why = terrainProblem(p.terrain);
        if (why) out.push(`${where}.terrain ${why}`);
      }
      if (forms[0] === "at") {
        if (!isPoint(p.at)) out.push(`${where}.at must be [x, y]`);
        if (p.reach !== undefined && !(isNum(p.reach) && p.reach > 0)) out.push(`${where}.reach must be a positive number of cells`);
        if (p.max !== undefined && !(isNum(p.max) && p.max > 0)) out.push(`${where}.max must be a positive number of cells`);
        if (p.mode !== undefined) {
          if (!MODES.includes(p.mode)) out.push(`${where}.mode must be one of ${MODES.join(", ")}`);
          else if (p.reach !== undefined) out.push(`${where}.mode belongs to a flood, which has no reach`);
          else if (p.mode === "inward" && !(Array.isArray(item.outside) && item.outside.length)) out.push(`${where} reads inward and needs outside points`);
          else if (p.mode === "mass" && !(p.max > 0) && !(Array.isArray(item.outside) && item.outside.length)) out.push(`${where} reads a mass and needs a max or outside points`);
        }
        if (p.else !== undefined) {
          if (!isRing(p.else)) out.push(`${where}.else needs at least three numeric points`);
          if (!(typeof p.ref === "string" && p.ref)) out.push(`${where} states an else region from the text and needs a ref`);
        }
      } else {
        if (p.reach !== undefined || p.max !== undefined || p.mode !== undefined || p.else !== undefined) out.push(`${where}.reach, max, mode and else belong to a point on the picture`);
        if (!p.exclude && !keyed && !(typeof p.ref === "string" && p.ref)) out.push(`${where} states terrain from the text and needs a ref`);
      }
      if (forms[0] === "cell" && !(Array.isArray(p.cell) && p.cell.length === 2 && p.cell.every(Number.isInteger))) out.push(`${where}.cell must be [q, r], whole numbers`);
      if (forms[0] === "region" && !isRing(p.region)) out.push(`${where}.region needs at least three numeric points`);
    });
  });
  if (decode) for (const id of decode) if (!served.has(id)) out.push(`decode names ${id}, which no country item serves`);
  return out;
}
