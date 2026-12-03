/**
 * Where a picture file lies on a region map, found from the hex grid drawn in
 * its own pixels. Nothing here recognises a file: a pixel size and a found
 * lattice are evidence for placing a picture, never for naming it, so a
 * lossless re-save, a rescale or a re-encode of the same drawing is placed the
 * same as the original, and a substitute that does not fit is reported as one.
 *
 * Pure: no Foundry globals, no DOM, no imports. Two steps with a stored value
 * between them.
 *
 * `findLattice` reads pixels once, when a file is held: it takes the ink of the
 * drawn grid (mid-tone grey, neither paper nor black), measures the pitch from
 * the autocorrelation of the column and row sums, scans the phase, and refines
 * the six numbers of an affine lattice over the whole picture. The picture is
 * `{width, height, rgba}`, the shape `readTiff` returns and `ImageData` holds:
 * row-major, four bytes a pixel, upright; alpha is composited over white. The
 * result is plain numbers in continuous pixels (pixel `i` spans `[i, i + 1)`),
 * so it can be stored with the file's record.
 *
 * `registration` reads no pixels: from a stored lattice, a raster entry of the
 * register (its `grid.box` and `anchor`) and the two pixel sizes it says where
 * the picture lies, in the shape `inputPlacement` takes, and whether that
 * placement can be trusted (`state`, `why`, `decodes`).
 */

/** Version of the lattice finder; a stored lattice carries it as `v`, so one found by another version is recognisable. */
export const ALIGN_VERSION = 1;

/** How far, in cells, a picture's corners may stand from where its pixel size puts them for it to read as aligned (a tenth of a cell). */
export const ALIGN_SLACK = 0.1;

/** A found lattice's ink score over the picture's mean ink must reach this: noise measures 1.006, the register's two sheets 5.3, a rendered page 3.1 to 3.3, so the bar sits between. */
export const ALIGN_LIFT_MIN = 1.5;

/** A found lattice's score must fall by this share when it is shifted half a cell: noise measures 0.006, the register's two sheets 0.78, a rendered page 0.67. */
export const ALIGN_CONTRAST_MIN = 0.3;

/** The four quadrants' own phase fits may stand this many cells from the whole picture's: the register's two sheets and the rendered pages measure 0.002, a drifting or bent lattice measures more. */
export const ALIGN_SPREAD_MAX = 0.05;

/** The found lattice may differ this many cells at a corner from the straight-column model the placement uses (a hex box per axis): a sheet turned 0.3 degree measures 0.21, an upright one 0.001. */
export const ALIGN_SKEW_MAX = 0.05;

/** Grey levels (distance from white) at which the lattice-grey mask turns on and off; the drawn grid is a light grey, the paper below it and the black ink above it. */
const INK_LOW = 30;
const INK_HIGH = 190;

/** Width in levels of the mask's soft edges. */
const INK_SOFT = 20;

/** Tolerance of the pitch window around the box scaled to the picture: a half to twice. */
const PITCH_WINDOW = [0.5, 2];

/** The smallest local autocorrelation peak within this share of the window's maximum is the pitch, not a longer multiple. */
const PEAK_SHARE = 0.85;

/** Smallest mean ink for a picture to hold a grid at all; a blank sheet or a flat grey is 0. */
const INK_FLOOR = 1e-4;

/** The six neighbours of a cell in lattice coordinates, in order around it: A, B, B - A, -A, -B, A - B. */
const NEIGHBOURS = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1]];

/** Sample points along a cell's six edges, as multiples of the lattice vectors from its centre: five along each edge, off the corners. */
const EDGE = (() => {
  const out = [];
  for (let i = 0; i < 6; i++) {
    const n0 = NEIGHBOURS[i];
    const n1 = NEIGHBOURS[(i + 1) % 6];
    const n2 = NEIGHBOURS[(i + 2) % 6];
    const v0 = [(n0[0] + n1[0]) / 3, (n0[1] + n1[1]) / 3];
    const v1 = [(n1[0] + n2[0]) / 3, (n1[1] + n2[1]) / 3];
    for (const t of [0.1, 0.3, 0.5, 0.7, 0.9]) out.push([v0[0] + (v1[0] - v0[0]) * t, v0[1] + (v1[1] - v0[1]) * t]);
  }
  return out;
})();

/** The picture's lattice-grey mask, one float a pixel, blurred by a three-tap kernel along each axis. */
function inkMap({ width: W, height: H, rgba }) {
  const m = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const a = rgba[i * 4 + 3] / 255;
    const L = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
    const d = 255 - Math.round(255 - a * (255 - L));
    const on = Math.min(1, Math.max(0, (d - INK_LOW) / INK_SOFT));
    const off = Math.min(1, Math.max(0, (INK_HIGH + INK_SOFT - d) / INK_SOFT));
    m[i] = on * off;
  }
  const t = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const o = y * W;
    t[o] = m[o];
    t[o + W - 1] = m[o + W - 1];
    for (let x = 1; x < W - 1; x++) t[o + x] = 0.25 * m[o + x - 1] + 0.5 * m[o + x] + 0.25 * m[o + x + 1];
  }
  for (let x = 0; x < W; x++) {
    m[x] = t[x];
    m[(H - 1) * W + x] = t[(H - 1) * W + x];
  }
  for (let y = 1; y < H - 1; y++) {
    const o = y * W;
    for (let x = 0; x < W; x++) m[o + x] = 0.25 * t[o - W + x] + 0.5 * t[o + x] + 0.25 * t[o + W + x];
  }
  return m;
}

/** The mask at a fractional point, clamped inside the picture. */
function bilinear(m, W, H, x, y) {
  if (x < 0) x = 0;
  if (y < 0) y = 0;
  if (x > W - 1.001) x = W - 1.001;
  if (y > H - 1.001) y = H - 1.001;
  const x0 = x | 0;
  const y0 = y | 0;
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * W + x0;
  return m[i] * (1 - fx) * (1 - fy) + m[i + 1] * fx * (1 - fy) + m[i + W] * (1 - fx) * fy + m[i + W + 1] * fx * fy;
}

/**
 * The lattice cells whose centres lie inside a box, as `[q, r]` pairs, keeping
 * those at least `margin` from its edges and one in every `every`.
 */
function cellsIn(C, A, B, roi, margin, every = 1) {
  const [x0, y0, x1, y1] = roi;
  const det = A[0] * B[1] - B[0] * A[1];
  const inverse = (px, py) => [((px - C[0]) * B[1] - (py - C[1]) * B[0]) / det, (A[0] * (py - C[1]) - A[1] * (px - C[0])) / det];
  const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([a, b]) => inverse(a, b));
  const qs = corners.map((c) => c[0]);
  const rs = corners.map((c) => c[1]);
  const out = [];
  let k = 0;
  for (let q = Math.floor(Math.min(...qs)) - 1; q <= Math.ceil(Math.max(...qs)) + 1; q++) {
    for (let r = Math.floor(Math.min(...rs)) - 1; r <= Math.ceil(Math.max(...rs)) + 1; r++) {
      const cx = C[0] + q * A[0] + r * B[0];
      const cy = C[1] + q * A[1] + r * B[1];
      if (cx > x0 + margin && cx < x1 - margin && cy > y0 + margin && cy < y1 - margin) {
        if (k++ % every === 0) out.push([q, r]);
      }
    }
  }
  return out;
}

/** Mean mask value along the edges of the given cells of a lattice. */
function score(m, W, H, C, A, B, cells) {
  let s = 0;
  let n = 0;
  for (const [q, r] of cells) {
    const cx = C[0] + q * A[0] + r * B[0];
    const cy = C[1] + q * A[1] + r * B[1];
    for (const [a, b] of EDGE) {
      s += bilinear(m, W, H, cx + a * A[0] + b * B[0], cy + a * A[1] + b * B[1]);
      n++;
    }
  }
  return n ? s / n : 0;
}

/**
 * The period of a profile within `[lo, hi]` samples: the smallest local peak of
 * its autocorrelation reaching `PEAK_SHARE` of the window's maximum, refined by
 * a parabola; null when the window holds no positive peak.
 */
function period(profile, lo, hi) {
  const n = profile.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += profile[i];
  mean /= n;
  const ac = [];
  for (let lag = Math.max(2, Math.floor(lo)); lag <= Math.min(n - 2, Math.ceil(hi)); lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += (profile[i] - mean) * (profile[i + lag] - mean);
    ac.push([lag, s / (n - lag)]);
  }
  if (!ac.length) return null;
  let max = -Infinity;
  for (const [, v] of ac) if (v > max) max = v;
  if (!(max > 0)) return null;
  for (let k = 1; k < ac.length - 1; k++) {
    const [a, b, c] = [ac[k - 1][1], ac[k][1], ac[k + 1][1]];
    if (b >= a && b >= c && b >= PEAK_SHARE * max) {
      const d = a - 2 * b + c;
      return ac[k][0] + (d ? (0.5 * (a - c)) / d : 0);
    }
  }
  return null;
}

/**
 * Pattern search over the six affine numbers (centre `C`, column step `A`, row
 * step `B`): each group in `free` is moved up and down by each step in turn and
 * a move that raises the score is kept, until none does. A vector entry moves a
 * tenth of the centre's step.
 */
function refine(m, W, H, C, A, B, cells, free, steps = [1, 0.25, 0.06, 0.015]) {
  let p = [C[0], C[1], A[0], A[1], B[0], B[1]];
  const at = (v) => score(m, W, H, [v[0], v[1]], [v[2], v[3]], [v[4], v[5]], cells);
  let cur = at(p);
  for (const st of steps) {
    for (let it = 0; it < 60; it++) {
      let improved = false;
      for (let i = 0; i < 6; i++) {
        const group = i < 2 ? "C" : i < 4 ? "A" : "B";
        if (!free.includes(group)) continue;
        const d = group === "C" ? st : st * 0.1;
        for (const sign of [1, -1]) {
          const q = p.slice();
          q[i] += sign * d;
          const v = at(q);
          if (v > cur + 1e-9) {
            cur = v;
            p = q;
            improved = true;
          }
        }
      }
      if (!improved) break;
    }
  }
  return { C: [p[0], p[1]], A: [p[2], p[3]], B: [p[4], p[5]], score: cur };
}

/**
 * The hex lattice drawn in a picture, or null when the picture holds none a
 * placement can rest on (no period in the ink, or a gate fails). The lattice is
 * flat-topped: the centre of the cell in column `q`, row `r` is
 * `C + q * A + r * B`, so `A` steps to the next column and `B` down the column.
 *
 * `expect` bounds the search only: `box` is the hex box (`{w, h}`) of the
 * register's raster entry and `ref` the pixel size (`{width, height}`) it is
 * measured on, so the pitch is looked for between half and twice the box
 * scaled to this picture. Neither is compared with the picture afterwards.
 *
 * @param {{width: number, height: number, rgba: Uint8Array|Uint8ClampedArray}} image row-major RGBA, as `readTiff` returns
 * @param {{box: {w: number, h: number}, ref: {width: number, height: number}}} expect
 * @returns {{v: number, C: number[], A: number[], B: number[], lift: number, contrast: number, spread: number}|null}
 *   in continuous pixels; `lift` is the lattice's score over the picture's mean ink, `contrast` how much of it a
 *   half-cell shift loses, `spread` the largest quadrant disagreement in cells
 */
export function findLattice(image, expect) {
  const { width: W, height: H } = image;
  const m = inkMap(image);
  const rx = W / expect.ref.width;
  const ry = H / expect.ref.height;
  const colSum = new Float64Array(W);
  const rowSum = new Float64Array(H);
  for (let y = 0; y < H; y++) {
    const o = y * W;
    let s = 0;
    for (let x = 0; x < W; x++) {
      s += m[o + x];
      colSum[x] += m[o + x];
    }
    rowSum[y] = s;
  }
  let meanInk = 0;
  for (let i = 0; i < W * H; i++) meanInk += m[i];
  meanInk /= W * H;
  const colWide = 0.75 * expect.box.w * rx;
  const rowHigh = 0.5 * expect.box.h * ry;
  const colPitch = period(colSum, colWide * PITCH_WINDOW[0], colWide * PITCH_WINDOW[1]);
  const halfRow = period(rowSum, rowHigh * PITCH_WINDOW[0], rowHigh * PITCH_WINDOW[1]);
  if (!colPitch || !halfRow || !(meanInk > INK_FLOOR)) return null;

  const A0 = [colPitch, halfRow];
  const B0 = [0, 2 * halfRow];
  const cx = W / 2;
  const cy = H / 2;
  const reach = 0.5 * Math.hypot(...B0);
  const hw = 4 * Math.hypot(...B0);
  const win = [cx - hw, cy - hw, cx + hw, cy + hw];
  // the phase scan walks one fundamental cell in pixel steps
  const n = Math.max(8, Math.round(Math.hypot(...B0)));
  const C0 = [cx, cy];
  const wcells = cellsIn(C0, A0, B0, win, reach);
  let best = [-1, null];
  for (let iu = 0; iu < n; iu++) {
    for (let iv = 0; iv < n; iv++) {
      const C = [C0[0] + (iu / n) * A0[0] + (iv / n) * B0[0], C0[1] + (iu / n) * A0[1] + (iv / n) * B0[1]];
      const s = score(m, W, H, C, A0, B0, wcells);
      if (s > best[0]) best = [s, C];
    }
  }
  let f = refine(m, W, H, best[1], A0, B0, cellsIn(best[1], A0, B0, win, reach), "C", [1, 0.25, 0.06]);
  for (const frac of [0.5, 1.0]) {
    const sub = [cx - frac * cx, cy - frac * cy, cx + frac * (W - cx), cy + frac * (H - cy)];
    const cells = cellsIn(f.C, f.A, f.B, sub, 0.5 * Math.hypot(...f.B), frac === 1 ? 2 : 1);
    f = refine(m, W, H, f.C, f.A, f.B, cells, "CAB");
  }

  const all = cellsIn(f.C, f.A, f.B, [0, 0, W, H], 0.5 * Math.hypot(...f.B));
  const sAll = score(m, W, H, f.C, f.A, f.B, all);
  if (!(sAll > 0)) return null;
  const shifted = [[0.5, 0], [0, 0.5], [1 / 3, 1 / 3]].map(([a, b]) => score(m, W, H, [f.C[0] + a * f.A[0] + b * f.B[0], f.C[1] + a * f.A[1] + b * f.B[1]], f.A, f.B, all));
  const contrast = 1 - shifted.reduce((x, y) => x + y, 0) / 3 / sAll;
  const lift = sAll / meanInk;
  const cell = (Math.hypot(...f.A) + Math.hypot(...f.B)) / 2;
  let spread = 0;
  for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const sub = [(fx * W) / 2, (fy * H) / 2, ((fx + 1) * W) / 2, ((fy + 1) * H) / 2];
    const quad = refine(m, W, H, f.C, f.A, f.B, cellsIn(f.C, f.A, f.B, sub, 0.5 * Math.hypot(...f.B), 2), "C", [0.25, 0.06]);
    spread = Math.max(spread, Math.hypot(quad.C[0] - f.C[0], quad.C[1] - f.C[1]) / cell);
  }
  if (!(lift >= ALIGN_LIFT_MIN) || !(contrast >= ALIGN_CONTRAST_MIN) || !(spread <= ALIGN_SPREAD_MAX)) return null;
  // the mask is sampled with pixel i at i; a pixel spans [i, i + 1), so the centre moves half a pixel
  return { v: ALIGN_VERSION, C: [f.C[0] + 0.5, f.C[1] + 0.5], A: f.A, B: f.B, lift, contrast, spread };
}

/**
 * Where a picture lies on the region map, from its stored lattice and the
 * register's raster entry; reads no pixels.
 *
 * The placement is `{grid: {box}, anchor: {at, on}, crop}` in the picture's own
 * pixels, what `inputPlacement` takes: the box is the found lattice's hex box
 * (`4/3` of the column pitch by the row pitch), `at` the lattice centre nearest
 * where the entry's `anchor.at` falls at this picture's size, `on` the entry's,
 * and `crop` the whole picture.
 *
 * `state` is `found` when the lattice puts the picture's four corners within
 * `ALIGN_SLACK` cells of where its pixel size puts them and differs from the
 * straight-column model by at most `ALIGN_SKEW_MAX` cells at them; the picture
 * then `decodes`. Otherwise `state` is `unaligned`, it does not decode, and
 * `why` is `nogrid` (no lattice or no entry to place by: the entry's box and
 * anchor scaled by the size ratio, or a null placement without an entry),
 * `skewed` (the lattice is turned or sheared) or `disagrees` (a lattice is
 * found but not where this picture's size would put it: cropped, padded or
 * another map; placed by the found lattice at the nearest-centre guess). Both
 * checks are also returned, in cells, as `corner` and `skew`.
 *
 * @param {{C: number[], A: number[], B: number[]}|null} lattice as `findLattice` returns it, or null
 * @param {{grid: {box: {w: number, h: number}}, anchor: {at: number[], on: number[]}}|null} entry the register's raster entry
 * @param {{width: number, height: number}} ref the pixel size the entry is measured on
 * @param {{width: number, height: number}} held the picture's pixel size
 * @returns {{grid: ?{box: {w: number, h: number}}, anchor: ?{at: number[], on: number[]}, crop: {x: number, y: number, w: number, h: number},
 *   state: "found"|"unaligned", why: ?("nogrid"|"disagrees"|"skewed"), decodes: boolean, corner: ?number, skew: ?number}}
 */
export function registration(lattice, entry, ref, held) {
  const W = held.width;
  const H = held.height;
  const crop = { x: 0, y: 0, w: W, h: H };
  const rx = W / ref.width;
  const ry = H / ref.height;
  const unplaced = { grid: null, anchor: null, crop, state: "unaligned", why: "nogrid", decodes: false, corner: null, skew: null };
  if (!entry?.grid?.box || !entry.anchor) return unplaced;
  const { box: ebox } = entry.grid;
  const { at: eat, on } = entry.anchor;
  const byScale = { grid: { box: { w: ebox.w * rx, h: ebox.h * ry } }, anchor: { at: [eat[0] * rx, eat[1] * ry], on }, crop, state: "unaligned", why: "nogrid", decodes: false, corner: null, skew: null };
  const A = lattice?.A;
  const B = lattice?.B;
  const C = lattice?.C;
  const det = A && B ? A[0] * B[1] - B[0] * A[1] : 0;
  if (!C || !(Math.abs(det) > 0) || ![...C, ...A, ...B].every(Number.isFinite)) return byScale;

  const toQR = (u) => [((u[0] - C[0]) * B[1] - (u[1] - C[1]) * B[0]) / det, (A[0] * (u[1] - C[1]) - A[1] * (u[0] - C[0])) / det];
  const prior = [eat[0] * rx, eat[1] * ry];
  const [qf, rf] = toQR(prior);
  let nearest = null;
  for (let dq = -1; dq <= 1; dq++) {
    for (let dr = -1; dr <= 1; dr++) {
      const q = Math.round(qf) + dq;
      const r = Math.round(rf) + dr;
      const c = [C[0] + q * A[0] + r * B[0], C[1] + q * A[1] + r * B[1]];
      const d = Math.hypot(c[0] - prior[0], c[1] - prior[1]);
      if (!nearest || d < nearest.d) nearest = { c, d };
    }
  }
  const cellPic = (Math.hypot(...A) + Math.hypot(...B)) / 2;
  const cellRef = (Math.hypot(0.75 * ebox.w, ebox.h / 2) + ebox.h) / 2;
  const box = { w: (4 / 3) * A[0], h: B[1] };
  const at = nearest.c;
  let corner = 0;
  let skew = 0;
  for (const u of [[0, 0], [W, 0], [0, H], [W, H]]) {
    // the corner as the found lattice places it on the entry's picture, against where the pixel size puts it
    const placed = [eat[0] + ((u[0] - at[0]) * ebox.w) / box.w, eat[1] + ((u[1] - at[1]) * ebox.h) / box.h];
    corner = Math.max(corner, Math.hypot(placed[0] - u[0] / rx, placed[1] - u[1] / ry) / cellRef);
    // the lattice against the straight-column model the placement assumes: A = (pitch, B.y / 2), B = (0, B.y)
    const [q, r] = toQR(u);
    skew = Math.max(skew, Math.hypot(r * B[0], q * (A[1] - B[1] / 2)) / cellPic);
  }
  const why = skew > ALIGN_SKEW_MAX ? "skewed" : corner > ALIGN_SLACK ? "disagrees" : null;
  const found = why === null;
  return { grid: { box }, anchor: { at, on }, crop, state: found ? "found" : "unaligned", why, decodes: found, corner, skew };
}
