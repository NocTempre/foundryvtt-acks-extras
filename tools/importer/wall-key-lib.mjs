/**
 * DEV-ONLY: the row, key, render and reach code the wall dev tools share
 * (`wall-compare.mjs`, `wall-seeds.mjs`), so one file owns how a scene row is
 * rendered through the importer's own path and how a trace is judged against
 * a local answer key.
 *
 * `openRow` loads a scene row (a register row by id, or a file), refuses an
 * `--out` inside the repo, renders the crop of the row and of each storey to
 * gray at `TRACE_PITCH` by `extractPageGray` under a `@napi-rs/canvas` shim, and
 * reads the key: a file of wall segments in another frame, mapped back into the
 * row's page points by an affine and selected by POSITION, a segment being the
 * row's when both ends lie inside the crop padded by `--key-pad` and inside the
 * `--key-poly` polygon. Its `traceAt` runs the shipped `traceWalls` or
 * `traceStoreys` on the kept render with a chosen mode, threshold and list of
 * corrections, so a trace is repeated without a render.
 *
 * `compare` samples both wall sets every tenth of a cell and judges each sample
 * against the other set within a tolerance, kind-blind, with a one-to-one door
 * match; `reachOf` floods the free space of a wall set from the row's places on
 * a `REACH_STEP` lattice; `perimeter` is the share of the walls the owner's soft
 * limit counts. All geometry is in page points.
 *
 * IP posture, as `wall-compare.mjs`: a diagnostic for the authoring agent,
 * never shipped; the key is the owner's local reference and enters no repo.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { extractPageGray, openBook, wirePdfjs } from "../../scripts/importer/extract.mjs";
import {
  TRACE_PITCH, correctionBudget, correctionCap, storeyCrops, traceStoreys, traceWalls, wallLattice,
} from "../../scripts/importer/wall-trace.mjs";
import { FILES } from "./reference-lib.mjs";

/** The repository's root, which an `--out` must lie outside. */
export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SAMPLE = 0.1;
const LINK = 0.2;
/** The reach check's flood step, as a share of the drawn cell. */
export const REACH_STEP = 0.1;
/** A flood node nearer a wall than this share of a cell is solid: a gap that narrow is no way through. */
const SOLID = 0.04;

/* ---------------------------------------------------------------- arguments */

/** The command line as `{_: [positionals], sweep, name: value}`; `--sweep` takes every word up to the next flag. */
export function parseArgs(argv) {
  const o = { _: [], sweep: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--sweep") {
      o.sweep = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) o.sweep.push(argv[++i]);
    } else if (a === "--doors-crop-relative") o.doorsCropRelative = true;
    else if (a.startsWith("--")) o[a.slice(2)] = argv[++i];
    else o._.push(a);
  }
  return o;
}

/** `100..150:5` or `100,120` as a list of numbers; a word list stays words. */
export function expand(spec, numeric) {
  const range = /^(-?\d+(?:\.\d+)?)\.\.(-?\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/.exec(spec);
  if (range) {
    const [lo, hi, step] = [Number(range[1]), Number(range[2]), Number(range[3] ?? 1)];
    const out = [];
    for (let v = lo; v <= hi + 1e-9; v += step) out.push(v);
    return out;
  }
  return spec.split(",").map((v) => (numeric ? Number(v) : v));
}

/** The scene row a command line names: `--row` a file (its first row when a list), else `<rowId>` searched in `register/<book>/*.json`. */
export function loadRow(o) {
  if (o.row) {
    const j = JSON.parse(fs.readFileSync(o.row, "utf8"));
    return Array.isArray(j) ? j[0] : j;
  }
  const id = o._[0];
  if (!id) throw new Error("name a row id, or --row <file>");
  const book = o.book ?? id.split(".")[0];
  const dir = path.join(REPO, "register", book);
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n.endsWith(".json")) : []) {
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
    const row = (Array.isArray(j) ? j : []).find((r) => r?.id === id);
    if (row) return row;
  }
  throw new Error(`no row "${id}" in register/${book}/*.json`);
}

/** `@napi-rs/canvas` as the `document` `extractPageGray` asks of a browser. */
export async function withCanvas(run) {
  const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas");
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  try {
    return await run();
  } finally {
    delete globalThis.document;
  }
}

/* ----------------------------------------------------------------- geometry */

/** The kind of a wall segment by its door type: wall, door or secret. */
export const kindOf = (s) => (s.door === 1 ? "door" : s.door === 2 ? "secret" : "wall");
/** The kinds a segment is judged in. */
export const KINDS = ["wall", "door", "secret"];

/** Distance from a point to a segment, and the nearest point on it. */
export function nearOnSeg(x, y, [x0, y0, x1, y1]) {
  const dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l)) : 0;
  const px = x0 + t * dx, py = y0 + t * dy;
  return { d: Math.hypot(x - px, y - py), px, py };
}

/** A bucket index of segments, so a nearest-wall query reads a few of them. */
export function indexSegs(segs, size) {
  const map = new Map();
  segs.forEach((s, i) => {
    const [a, b, c, d] = s.c;
    for (let gx = Math.floor((Math.min(a, c) - size) / size); gx <= Math.floor((Math.max(a, c) + size) / size); gx++) {
      for (let gy = Math.floor((Math.min(b, d) - size) / size); gy <= Math.floor((Math.max(b, d) + size) / size); gy++) {
        const k = `${gx},${gy}`;
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(i);
      }
    }
  });
  return { map, size, segs };
}

/** The nearest segment within the index's reach of a point: `{d, px, py, i}` or null. */
export function nearest(index, x, y) {
  const list = index.map.get(`${Math.floor(x / index.size)},${Math.floor(y / index.size)}`);
  let best = null;
  for (const i of list ?? []) {
    const r = nearOnSeg(x, y, index.segs[i].c);
    if (!best || r.d < best.d) best = { ...r, i };
  }
  return best;
}

/** Samples along segments every `step`: `{x, y, w, kind, c}` with `w` the length a sample stands for and `c` its piece. */
export function sample(segs, step) {
  const out = [];
  for (const s of segs) {
    const [x0, y0, x1, y1] = s.c;
    const l = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.ceil(l / step));
    for (let q = 0; q < n; q++) {
      const a = q / n, b = (q + 1) / n, t = (q + 0.5) / n;
      out.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, w: l / n, kind: kindOf(s), c: [x0 + (x1 - x0) * a, y0 + (y1 - y0) * a, x0 + (x1 - x0) * b, y0 + (y1 - y0) * b] });
    }
  }
  return out;
}

/** Join samples within `radius` of each other into clusters, by union-find over a bucket grid. */
export function cluster(samples, radius) {
  const parent = samples.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const grid = new Map();
  samples.forEach((s, i) => {
    const gx = Math.floor(s.x / radius), gy = Math.floor(s.y / radius);
    for (let ax = gx - 1; ax <= gx + 1; ax++) {
      for (let ay = gy - 1; ay <= gy + 1; ay++) {
        for (const j of grid.get(`${ax},${ay}`) ?? []) if (Math.hypot(samples[j].x - s.x, samples[j].y - s.y) <= radius) parent[find(i)] = find(j);
      }
    }
    const k = `${gx},${gy}`;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(i);
  });
  const groups = new Map();
  samples.forEach((s, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(s);
  });
  return [...groups.values()];
}

/* ------------------------------------------------------------------ the key */

/** Whether a point lies inside a polygon of page points (even-odd). */
export function inPoly(x, y, poly) {
  let in_ = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) in_ = !in_;
  }
  return in_;
}

/** The key's walls in the row's page points: both ends inside the crop padded by `pad`, mapped by the inverse of the affine. */
export function selectKey(key, [sx, sy, tx, ty], crop, pad, poly = null) {
  const to = (x, y) => [(x - tx) / sx, (y - ty) / sy];
  const inside = ([x, y]) => x >= crop.x - pad && y >= crop.y - pad && x <= crop.x + crop.w + pad && y <= crop.y + crop.h + pad && (!poly || inPoly(x, y, poly));
  const out = [];
  for (const w of key.walls ?? []) {
    const a = to(w.c[0], w.c[1]), b = to(w.c[2], w.c[3]);
    if (inside(a) && inside(b)) out.push({ c: [...a, ...b], door: w.door ?? 0 });
  }
  return out;
}

/* --------------------------------------------------------------- comparison */

const emptyKinds = () => Object.fromEntries(KINDS.map((k) => [k, 0]));

/** Which of `samples` the walls of `other` lack: marks `s.ok` and sums length by kind. */
export function judge(samples, otherIndex, tol) {
  const total = emptyKinds(), covered = emptyKinds();
  const near = [];
  for (const s of samples) {
    const r = nearest(otherIndex, s.x, s.y);
    s.ok = !!r && r.d <= tol;
    total[s.kind] += s.w;
    if (s.ok) covered[s.kind] += s.w;
    if (r && r.d <= tol * 4) near.push({ d: r.d, dx: r.px - s.x, dy: r.py - s.y });
  }
  return { total, covered, near };
}

/** Pair key doors with trace doors one to one, nearest first, within `tol`. */
export function matchDoors(keyDoors, traceDoors, tol) {
  const pairs = [];
  keyDoors.forEach((k, i) => traceDoors.forEach((t, j) => {
    const d = k.c ? Math.min(nearOnSeg(k.mid[0], k.mid[1], t.c).d, nearOnSeg(t.mid[0], t.mid[1], k.c).d) : nearOnSeg(k.mid[0], k.mid[1], t.c).d;
    if (d <= tol) pairs.push({ d, i, j });
  }));
  pairs.sort((a, b) => a.d - b.d);
  const usedK = new Set(), usedT = new Set(), matched = [];
  for (const p of pairs) {
    if (usedK.has(p.i) || usedT.has(p.j)) continue;
    usedK.add(p.i);
    usedT.add(p.j);
    matched.push(p);
  }
  return { matched, unmatchedKey: keyDoors.filter((_, i) => !usedK.has(i)), unmatchedTrace: traceDoors.filter((_, j) => !usedT.has(j)) };
}

/** The length of the trace samples inside the polygon, and how much of it the key backs: `{total, covered}` in page points. */
export function tallyIn(samples, poly) {
  const t = { total: 0, covered: 0 };
  for (const s of samples) if (inPoly(s.x, s.y, poly)) { t.total += s.w; if (s.ok) t.covered += s.w; }
  return t;
}

/** The middle value of a list of numbers, or null for none. */
export const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);

/**
 * Compare a trace with the key. `keyDoorPoints` are extra key doors as page points; a point
 * within `tol` of a door segment of the key is that door, not a second one.
 */
export function compare({ trace, key, keyDoorPoints, px, tol, minLen, poly }) {
  const step = SAMPLE * px;
  const kSamples = sample(key, step), tSamples = sample(trace, step);
  const kIndex = indexSegs(key, px), tIndex = indexSegs(trace, px);
  const k = judge(kSamples, tIndex, tol * px);
  const t = judge(tSamples, kIndex, tol * px);
  const stretches = [];
  for (const [side, samples] of [["key-only", kSamples], ["trace-only", tSamples]]) {
    for (const kind of KINDS) {
      for (const group of cluster(samples.filter((s) => !s.ok && s.kind === kind), LINK * px)) {
        const len = group.reduce((n, s) => n + s.w, 0) / px;
        const xs = group.map((s) => s.x), ys = group.map((s) => s.y);
        stretches.push({ side, kind, len, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], samples: group });
      }
    }
  }
  if (poly) for (const st of stretches) st.inside = inPoly((st.box[0] + st.box[2]) / 2, (st.box[1] + st.box[3]) / 2, poly);
  const listed = stretches.filter((s) => s.len >= minLen).sort((a, b) => b.len - a.len);
  listed.forEach((s, i) => { s.n = i + 1; });
  const mid = (s) => ({ c: s.c, mid: [(s.c[0] + s.c[2]) / 2, (s.c[1] + s.c[3]) / 2], door: s.door });
  const keyDoors = key.filter((s) => s.door).map(mid);
  for (const p of keyDoorPoints) {
    const r = nearest(indexSegs(key.filter((s) => s.door), px), p.at[0], p.at[1]);
    if (!r || r.d > tol * px) keyDoors.push({ c: null, mid: p.at, door: 1 });
  }
  const traceDoors = trace.filter((s) => s.door).map(mid);
  const doors = matchDoors(keyDoors, traceDoors, tol * px);
  const offs = k.near.filter((n) => n.d <= tol * px * 4);
  return {
    kCells: Object.fromEntries(KINDS.map((x) => [x, { total: k.total[x] / px, covered: k.covered[x] / px }])),
    tCells: Object.fromEntries(KINDS.map((x) => [x, { total: t.total[x] / px, covered: t.covered[x] / px }])),
    tIn: poly ? tallyIn(tSamples, poly) : null,
    kSamples, tSamples, stretches: listed,
    small: stretches.length - listed.length,
    doors: { key: keyDoors.length, trace: traceDoors.length, ...doors, kindAgree: doors.matched.filter((m) => keyDoors[m.i].door === traceDoors[m.j].door).length },
    offset: { n: offs.length, dx: offs.length ? offs.reduce((n, o) => n + o.dx, 0) / offs.length / px : null, dy: offs.length ? offs.reduce((n, o) => n + o.dy, 0) / offs.length / px : null, medianD: median(offs.map((o) => o.d / px)) },
    walls: trace.filter((s) => !s.door).length,
  };
}

/** The sum over the kinds of one field of a per-kind tally. */
export const sum = (o, f) => KINDS.reduce((n, kd) => n + o[kd][f], 0);
/** A share of two lengths as per cent text, or a dash when the whole is nothing. */
export const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");

/* -------------------------------------------------------------------- reach */

/** Total length of walls, in page points. */
export const lengthOf = (segs) => segs.reduce((n, s) => n + Math.hypot(s.c[2] - s.c[0], s.c[3] - s.c[1]), 0);

/**
 * Flood the free space of `walls` over the crop on a lattice of `step`-point nodes, four ways. A step
 * between two nodes is blocked by a wall (a door passes it, a secret door does not): a wall blocks the
 * lattice edges it crosses, found per node row and column with the half-open rule, so a wall through
 * a shared vertex blocks once. Every node is labelled with its component. With a `fence` (a polygon of
 * page points) a node outside it is solid and flagged in `out`.
 * @returns {{label: Int32Array, cols: number, rows: number, x0: number, y0: number, step: number, count: number, out: Uint8Array|null}}
 */
export function floodFree(walls, crop, step, cell, fence = null) {
  const cols = Math.ceil(crop.w / step), rows = Math.ceil(crop.h / step);
  const nx = (i) => crop.x + (i + 0.5) * step, ny = (j) => crop.y + (j + 0.5) * step;
  const blockR = new Uint8Array(cols * rows); // edge from (i, j) to (i + 1, j)
  const blockD = new Uint8Array(cols * rows); // edge from (i, j) to (i, j + 1)
  for (const s of walls) {
    if (s.door === 1) continue;
    const [ax, ay, bx, by] = s.c;
    for (let j = Math.max(0, Math.ceil((Math.min(ay, by) - crop.y) / step - 0.5) - 1); j <= Math.min(rows - 1, Math.floor((Math.max(ay, by) - crop.y) / step + 0.5) + 1); j++) {
      const y = ny(j);
      if ((ay <= y) === (by <= y)) continue;
      const x = ax + ((bx - ax) * (y - ay)) / (by - ay);
      const i = Math.floor((x - crop.x) / step - 0.5);
      if (i >= 0 && i < cols - 1) blockR[j * cols + i] = 1;
    }
    for (let i = Math.max(0, Math.ceil((Math.min(ax, bx) - crop.x) / step - 0.5) - 1); i <= Math.min(cols - 1, Math.floor((Math.max(ax, bx) - crop.x) / step + 0.5) + 1); i++) {
      const x = nx(i);
      if ((ax <= x) === (bx <= x)) continue;
      const y = ay + ((by - ay) * (x - ax)) / (bx - ax);
      const j = Math.floor((y - crop.y) / step - 0.5);
      if (j >= 0 && j < rows - 1) blockD[j * cols + i] = 1;
    }
  }
  const f = { cols, rows, x0: crop.x, y0: crop.y, step, blockR, blockD };
  const clear = clearanceOf(walls, f, cell);
  const out = fence ? new Uint8Array(cols * rows) : null;
  if (fence) {
    for (let n = 0; n < out.length; n++) if (!inPoly(nx(n % cols), ny((n / cols) | 0), fence)) { out[n] = 1; clear[n] = 0; }
  }
  // A node on a wall, or hairs from one, is no place to stand: a sliver between two near-parallel walls is no way through.
  const solid = clear.map((d) => (d < SOLID * cell ? 1 : 0));
  const label = new Int32Array(cols * rows).fill(-1);
  let count = 0;
  const stack = [];
  for (let n0 = 0; n0 < label.length; n0++) {
    if (label[n0] >= 0 || solid[n0]) continue;
    label[n0] = count;
    stack.push(n0);
    while (stack.length) {
      const n = stack.pop(), i = n % cols, j = (n / cols) | 0;
      if (i + 1 < cols && !blockR[n] && label[n + 1] < 0 && !solid[n + 1]) { label[n + 1] = count; stack.push(n + 1); }
      if (i > 0 && !blockR[n - 1] && label[n - 1] < 0 && !solid[n - 1]) { label[n - 1] = count; stack.push(n - 1); }
      if (j + 1 < rows && !blockD[n] && label[n + cols] < 0 && !solid[n + cols]) { label[n + cols] = count; stack.push(n + cols); }
      if (j > 0 && !blockD[n - cols] && label[n - cols] < 0 && !solid[n - cols]) { label[n - cols] = count; stack.push(n - cols); }
    }
    count++;
  }
  return { label, cols, rows, x0: crop.x, y0: crop.y, step, count, blockR, blockD, clear, out };
}


/** Distance from each flood node to the nearest blocking wall, in page points. */
export function clearanceOf(walls, f, cell) {
  const index = indexSegs(walls.filter((w) => w.door !== 1), cell);
  const out = new Float32Array(f.cols * f.rows);
  for (let n = 0; n < out.length; n++) {
    const x = f.x0 + ((n % f.cols) + 0.5) * f.step, y = f.y0 + (((n / f.cols) | 0) + 0.5) * f.step;
    let best = cell;
    for (let gx = -1; gx <= 1; gx++) {
      for (let gy = -1; gy <= 1; gy++) {
        for (const i of index.map.get(`${Math.floor(x / cell) + gx},${Math.floor(y / cell) + gy}`) ?? []) best = Math.min(best, nearOnSeg(x, y, index.segs[i].c).d);
      }
    }
    out[n] = best;
  }
  return out;
}

/**
 * The weakest links of a place's escape: the widest path (the one whose narrowest clearance is the
 * greatest) from `start` to each border node or probe in its space, and where each such path squeezes
 * through. Closing the narrowest point of a path shuts that way out; the next run shows the next. A leak
 * is `{at, gap, to}`: the node, the width of the gap in page points and what it leads to.
 */
export function leaksFrom(f, clear, start, targets, cell) {
  const best = new Float32Array(f.label.length).fill(-1), from = new Int32Array(f.label.length).fill(-1);
  const heap = [[clear[start], start]];
  best[start] = clear[start];
  const push = (v) => { heap.push(v); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] >= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let m = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < heap.length && heap[c][0] > heap[m][0]) m = c; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const cols = f.cols;
  while (heap.length) {
    const [b, n] = pop();
    if (b < best[n]) continue;
    const i = n % cols, j = (n / cols) | 0;
    const nb = [];
    if (i + 1 < cols && !f.blockR[n]) nb.push(n + 1);
    if (i > 0 && !f.blockR[n - 1]) nb.push(n - 1);
    if (j + 1 < f.rows && !f.blockD[n]) nb.push(n + cols);
    if (j > 0 && !f.blockD[n - cols]) nb.push(n - cols);
    for (const m of nb) {
      const v = Math.min(b, clear[m]);
      if (v > best[m]) { best[m] = v; from[m] = n; push([v, m]); }
    }
  }
  const leaks = [];
  for (const t of targets) {
    if (best[t.node] < 0) continue;
    let n = t.node;
    const path = [], marks = [];
    for (;;) {
      const at = [f.x0 + ((n % cols) + 0.5) * f.step, f.y0 + (((n / cols) | 0) + 0.5) * f.step];
      path.push(at);
      marks.push({ at, d: clear[n] });
      if (n === start || n < 0) break;
      n = from[n];
    }
    // The narrowest points along the way, each a cell or more from the last: the gaps a path squeezes through.
    const narrows = [];
    for (const m of [...marks].sort((a, b) => a.d - b.d)) {
      if (narrows.length >= 3 || m.d > 0.45 * cell) break;
      if (narrows.every((q) => Math.hypot(q.at[0] - m.at[0], q.at[1] - m.at[1]) >= cell)) narrows.push({ at: m.at, gap: 2 * m.d });
    }
    leaks.push({ at: narrows[0]?.at ?? path[0], gap: narrows[0]?.gap ?? 2 * clear[start], narrows, to: t.to, path });
  }
  return leaks;
}

/**
 * The reach of each place: which places share its free space, whether that space touches the crop's
 * border (and where, as contacts grouped within half a cell) and which outside probes it holds.
 * @param {{id: string, at: number[]}[]} places the row's places
 * @param {number[][]} outside probe points in page points
 * @param {{leaks?: boolean, fence?: number[][]|null}} [opt] `leaks: false` skips the leak search; a `fence` polygon
 *   makes the space outside it solid and its edge a border, so a space leaving the fenced map is a border contact
 */
export function reachOf(walls, crop, px, places, outside, { leaks = true, fence = null } = {}) {
  const f = floodFree(walls, crop, REACH_STEP * px, px, fence);
  // The free node nearest a point, looking out a cell: a point on a wall stands on the nearest side of it.
  const nodeAt = ([x, y]) => {
    const i0 = Math.min(f.cols - 1, Math.max(0, Math.floor((x - f.x0) / f.step))), j0 = Math.min(f.rows - 1, Math.max(0, Math.floor((y - f.y0) / f.step)));
    let best = -1, bd = Infinity;
    for (let r = 0; r <= 10 && best < 0; r++) {
      for (let j = Math.max(0, j0 - r); j <= Math.min(f.rows - 1, j0 + r); j++) {
        for (let i = Math.max(0, i0 - r); i <= Math.min(f.cols - 1, i0 + r); i++) {
          if (f.label[j * f.cols + i] < 0) continue;
          const d = Math.hypot(i - i0, j - j0);
          if (d < bd) { bd = d; best = j * f.cols + i; }
        }
      }
    }
    return best;
  };
  const at = (p) => { const n = nodeAt(p); return n < 0 ? -1 : f.label[n]; };
  const inside = ([x, y]) => x >= crop.x && y >= crop.y && x <= crop.x + crop.w && y <= crop.y + crop.h;
  const edge = new Map(); // component -> border nodes
  const area = new Map();
  for (let n = 0; n < f.label.length; n++) {
    const c = f.label[n], i = n % f.cols, j = (n / f.cols) | 0;
    if (c < 0) continue;
    area.set(c, (area.get(c) ?? 0) + 1);
    if (i === 0 || j === 0 || i === f.cols - 1 || j === f.rows - 1 || (f.out && (f.out[n - 1] || f.out[n + 1] || f.out[n - f.cols] || f.out[n + f.cols]))) {
      if (!edge.has(c)) edge.set(c, []);
      edge.get(c).push([f.x0 + (i + 0.5) * f.step, f.y0 + (j + 0.5) * f.step]);
    }
  }
  const seeds = places.map((p) => ({ id: p.id, comp: at(p.at), at: p.at }));
  const probes = outside.map((p) => ({ at: p, comp: inside(p) ? at(p) : -1, off: !inside(p) }));
  const contacts = (c) => {
    const out = [];
    for (const p of edge.get(c) ?? []) {
      const g = out.find((q) => Math.hypot(q.x - p[0], q.y - p[1]) <= 0.5 * px);
      if (g) { g.n++; g.x += (p[0] - g.x) / g.n; g.y += (p[1] - g.y) / g.n; g.members.push(p); } else out.push({ x: p[0], y: p[1], n: 1, members: [p] });
    }
    for (const g of out) {
      const m = g.members.reduce((a, b) => (Math.hypot(b[0] - g.x, b[1] - g.y) < Math.hypot(a[0] - g.x, a[1] - g.y) ? b : a));
      [g.x, g.y] = m;
    }
    return out;
  };
  const comps = [...new Set(seeds.map((s) => s.comp))];
  const nodeOf = nodeAt;
  const clear = f.clear;
  const leaksOf = (c) => {
    const start = nodeOf(seeds.find((s) => s.comp === c).at);
    const targets = [];
    for (const t of contacts(c)) targets.push({ node: nodeOf([t.x, t.y]), to: `border (${t.x.toFixed(0)},${t.y.toFixed(0)})` });
    for (const p of probes.filter((q) => q.comp === c)) targets.push({ node: nodeOf(p.at), to: `probe (${p.at})` });
    const found = [];
    for (const l of leaksFrom(f, clear, start, targets, px)) {
      const dup = found.find((g) => Math.hypot(g.at[0] - l.at[0], g.at[1] - l.at[1]) <= 0.5 * px);
      if (dup) dup.to.push(l.to); else found.push({ ...l, to: [l.to] });
    }
    return found.sort((a, b) => b.gap - a.gap);
  };
  return {
    f, seeds, probes,
    comps: comps.map((c) => ({
      comp: c, places: seeds.filter((s) => s.comp === c).map((s) => s.id), cells: (area.get(c) * REACH_STEP * REACH_STEP) | 0,
      border: edge.has(c), contacts: contacts(c), probes: probes.filter((p) => p.comp === c).map((p) => p.at),
      leaks: leaks && (edge.has(c) || probes.some((p) => p.comp === c)) ? leaksOf(c) : [],
    })),
    outsideOff: probes.filter((p) => p.off).length,
  };
}

/**
 * The shares the owner's soft limit counts: line corrections over the walls traced, and the line length
 * by kind. A rock paint counts as a wall line of its polyline's length, under the kind `paint`; a floor
 * paint draws no wall and counts for nothing.
 */
export function perimeter(row, traced, poly) {
  const lines = (row.scene?.walls?.corrections ?? []).filter((k) => k?.line || (k?.paint && k.as === "rock"));
  const len = (k) => {
    if (k.line) return Math.hypot(k.line[2] - k.line[0], k.line[3] - k.line[1]);
    let n = 0;
    for (let i = 0; i + 3 < k.paint.length; i += 2) n += Math.hypot(k.paint[i + 2] - k.paint[i], k.paint[i + 3] - k.paint[i + 1]);
    return n;
  };
  const kind = (k) => (k.paint ? "paint" : k.is ?? "wall");
  const byKind = {};
  for (const k of lines) byKind[kind(k)] = (byKind[kind(k)] ?? 0) + len(k);
  const total = lengthOf(traced);
  const inPolyWalls = poly ? traced.filter((s) => inPoly((s.c[0] + s.c[2]) / 2, (s.c[1] + s.c[3]) / 2, poly)) : null;
  return { lines: lines.length, line: lines.reduce((n, k) => n + len(k), 0), byKind, total, totalIn: inPolyWalls ? lengthOf(inPolyWalls) : null };
}

/* --------------------------------------------------------------------- setup */

/** Throws when `dir` lies inside this repo: book art stays outside it. */
export function refuseRepoOut(dir) {
  const rel = path.relative(fs.realpathSync(REPO).toLowerCase(), path.resolve(dir).toLowerCase());
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) throw new Error(`--out ${dir} is inside the repo; book art stays outside it`);
}

/** What the corrections of a list weigh against the budget and the cap, as `wallsProblems` counts them. */
export const weightOf = (list) => (list ?? []).reduce((n, k) => n + (k?.at !== undefined ? 0 : k?.box !== undefined || k?.rect !== undefined ? 4 : 1), 0);

/**
 * Load a row and everything a trace of it is judged by: the row's extraction, lattice, key walls
 * selected by position, key door points, and the crop of the row and of each storey rendered to gray.
 * Creates `--out` when given and refuses one inside the repo.
 * @param {object} o the parsed command line (`row` or a row id, `key`, `key-affine`, `key-pad`, `key-poly`, `key-doors`, `doors-crop-relative`, `out`, `book`)
 * @returns {Promise<{row: object, rowId: string, book: string, baseExt: object, lattice: object, px: number, crop: object, scale: number, crops: object[], images: object[], keyFile: object, keyWalls: object[], keyDoorPoints: object[], keyPoly: number[][]|null, traceAt: Function, budget: number, cap: number}>}
 *   `traceAt(mode, threshold, corrections?)` is the importer's trace of the row at that setting; `corrections` replaces the row's own list when given
 */
export async function openRow(o) {
  const row = loadRow(o);
  const rowId = row.id ?? "row";
  const book = o.book ?? row.book ?? rowId.split(".")[0];
  const baseExt = { page: row.pages?.[0], ...row.scene };
  if (o.out) {
    refuseRepoOut(o.out);
    fs.mkdirSync(o.out, { recursive: true });
  }
  const lattice = wallLattice(baseExt);
  if (!lattice) throw new Error("the row has no square grid to trace on");
  const px = lattice.px;
  const crop = baseExt.crop;
  const keyFile = o.key ? JSON.parse(fs.readFileSync(o.key, "utf8")) : { walls: [] };
  const affine = (o["key-affine"] ?? "1,1,0,0").split(",").map(Number);
  const keyPoly = o["key-poly"] ? JSON.parse(fs.readFileSync(o["key-poly"], "utf8")) : null;
  const keyWalls = selectKey(keyFile, affine, crop, Number(o["key-pad"] ?? 0), keyPoly);
  let keyDoorPoints = o["key-doors"] ? JSON.parse(fs.readFileSync(o["key-doors"], "utf8")) : [];
  if (o.doorsCropRelative) keyDoorPoints = keyDoorPoints.map((d) => ({ ...d, at: [d.at[0] + crop.x, d.at[1] + crop.y] }));

  const pdfPath = FILES[book];
  if (!pdfPath || !fs.existsSync(pdfPath)) throw new Error(`no reference PDF for book "${book}"`);
  // The wasm decoders, as the module wires them at boot: a JPEG2000 picture renders blank without them.
  wirePdfjs();
  const { doc } = await openBook(new Uint8Array(fs.readFileSync(pdfPath)), { book });
  const scale = TRACE_PITCH / Number(baseExt.grid.box.w);
  const crops = [crop, ...storeyCrops(baseExt)];
  const images = await withCanvas(async () => {
    const out = [];
    for (const cr of crops) out.push(await extractPageGray(doc, baseExt.page, cr, scale));
    return out;
  });
  if (images.some((i) => !i)) throw new Error("a render failed");

  /** The importer's trace of the row at one setting, with the row's corrections or the list given. */
  const traceAt = (mode, threshold, corrections) => {
    const w = { ...baseExt.walls, mode, threshold };
    if (corrections) w.corrections = corrections;
    if (mode !== baseExt.walls?.mode) { delete w.opening; delete w.partitions; }
    const ext = { ...baseExt, walls: w };
    return (crops.length > 1 ? traceStoreys(images, ext, scale) : traceWalls(images[0], ext, scale));
  };
  return { row, rowId, book, baseExt, lattice, px, crop, scale, crops, images, keyFile, keyWalls, keyDoorPoints, keyPoly, traceAt, budget: correctionBudget(lattice), cap: correctionCap(lattice) };
}
