/**
 * DEV-ONLY: compare the shipped wall tracer's output on a scene row with a
 * local answer key, so a row's `walls` settings are found offline.
 *
 * The scene extraction is `{page: row.pages[0], ...row.scene}`, traced as the
 * importer traces it: the crop rendered to gray at `TRACE_PITCH` by
 * `extractPageGray` (the render is kept across the settings of a sweep, and
 * `traceWalls` or `traceStoreys` reads it as `traceExtractionWalls` does). The
 * key is a file of wall segments in another frame, mapped back into the row's
 * page points by an affine and selected by POSITION: a segment is the row's
 * when both its ends lie inside the crop, padded by `--key-pad`, and inside
 * the polygon `--key-poly` names, when given: a file of page points `[[x, y], ...]`
 * that fences off a neighbour's walls the crop also holds.
 *
 * Both wall sets are sampled every tenth of a cell. A sample agrees when the
 * other set has a wall within `--tol` cells; geometry is matched kind-blind, so
 * a door traced as a wall counts as covered, and kind is judged by the one-to-one
 * door match. Disagreeing samples of one side and kind are joined into
 * STRETCHES (samples within 0.2 cell of one another), numbered by length. A
 * report holds the coverage in cells and per cent by kind, the door match,
 * the stretches, the mean offset of the trace from the key where they agree
 * (a frame that is off shows here first), the lattice, the correction budget and
 * cap, and the weight of the row's corrections.
 *
 * The reach check measures what the walls do, whatever the key says. The free
 * space of the traced walls is flooded in steps of `REACH_STEP` cell from each
 * of the row's `places` (a wall blocks a step, a door passes it, a secret door
 * blocks it) and the report says which places reach one another, whether any
 * reaches the crop's border, and which `--outside` probe points (page points on
 * the paper outside the map, `x,y;x,y`) it reaches. A place that reaches the
 * border leaves the map through a gap, and the border contacts name where. The
 * perimeter share is the length of the row's `line` corrections over the length
 * of every wall traced, which is the share the owner's soft limit counts.
 *
 * Usage:
 *   node tools/importer/wall-compare.mjs <rowId> --key key.json [--key-affine sx,sy,tx,ty]
 *     [--key-pad pts] [--key-poly poly.json] [--key-doors doors.json [--doors-crop-relative]] [--mode m] [--threshold n]
 *     [--tol cells] [--min-len cells] [--list n] [--zoom z] [--out dir]
 *     [--sweep mode=a,b threshold=lo..hi:step] [--outside x,y;x,y] [--tint off]
 *   node tools/importer/wall-compare.mjs --row row.json ...   (the row from a file)
 * `<rowId>` is searched in `register/<book>/*.json`, the book being the id's
 * prefix (`--book` names another). `--key` holds `{walls: [{c: [x0, y0, x1, y1],
 * door: 0|1|2}]}`; the key's frame is key = s * page + t per axis. `--key-doors`
 * holds `[{at: [x, y]}]`, extra door points in the row's page points.
 * `--out` must lie outside this repo.
 *
 * IP posture, as its siblings: a diagnostic for the authoring agent, never
 * shipped. Its console output is page-point geometry. The PNG draws the
 * Judge's page and the key is the owner's local reference, so neither of them,
 * nor the stretch JSON, enters a repo, a commit message or a register row.
 * The row that results carries settings and corrections, never traced geometry.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { extractPageGray, openBook, wirePdfjs } from "../../scripts/importer/extract.mjs";
import {
  TRACE_PITCH, correctionBudget, correctionCap, storeyCrops, traceStoreys, traceWalls, wallLattice, wallsProblems, wallsWarnings,
} from "../../scripts/importer/wall-trace.mjs";
import { FILES } from "./reference-lib.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SAMPLE = 0.1;
const LINK = 0.2;
/** The reach check's flood step, as a share of the drawn cell. */
const REACH_STEP = 0.1;
/** A flood node nearer a wall than this share of a cell is solid: a gap that narrow is no way through. */
const SOLID = 0.04;

/* ---------------------------------------------------------------- arguments */

function parseArgs(argv) {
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
function expand(spec, numeric) {
  const range = /^(-?\d+(?:\.\d+)?)\.\.(-?\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/.exec(spec);
  if (range) {
    const [lo, hi, step] = [Number(range[1]), Number(range[2]), Number(range[3] ?? 1)];
    const out = [];
    for (let v = lo; v <= hi + 1e-9; v += step) out.push(v);
    return out;
  }
  return spec.split(",").map((v) => (numeric ? Number(v) : v));
}

function loadRow(o) {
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
async function withCanvas(run) {
  const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas");
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  try {
    return await run();
  } finally {
    delete globalThis.document;
  }
}

/* ----------------------------------------------------------------- geometry */

const kindOf = (s) => (s.door === 1 ? "door" : s.door === 2 ? "secret" : "wall");
const KINDS = ["wall", "door", "secret"];

/** Distance from a point to a segment, and the nearest point on it. */
function nearOnSeg(x, y, [x0, y0, x1, y1]) {
  const dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / l)) : 0;
  const px = x0 + t * dx, py = y0 + t * dy;
  return { d: Math.hypot(x - px, y - py), px, py };
}

/** A bucket index of segments, so a nearest-wall query reads a few of them. */
function indexSegs(segs, size) {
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
function nearest(index, x, y) {
  const list = index.map.get(`${Math.floor(x / index.size)},${Math.floor(y / index.size)}`);
  let best = null;
  for (const i of list ?? []) {
    const r = nearOnSeg(x, y, index.segs[i].c);
    if (!best || r.d < best.d) best = { ...r, i };
  }
  return best;
}

/** Samples along segments every `step`: `{x, y, w, kind, c}` with `w` the length a sample stands for and `c` its piece. */
function sample(segs, step) {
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
function cluster(samples, radius) {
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
function inPoly(x, y, poly) {
  let in_ = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) in_ = !in_;
  }
  return in_;
}

/** The key's walls in the row's page points: both ends inside the crop padded by `pad`, mapped by the inverse of the affine. */
function selectKey(key, [sx, sy, tx, ty], crop, pad, poly = null) {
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
function judge(samples, otherIndex, tol) {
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
function matchDoors(keyDoors, traceDoors, tol) {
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
function tallyIn(samples, poly) {
  const t = { total: 0, covered: 0 };
  for (const s of samples) if (inPoly(s.x, s.y, poly)) { t.total += s.w; if (s.ok) t.covered += s.w; }
  return t;
}

const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);

/**
 * Compare a trace with the key. `keyDoorPoints` are extra key doors as page points; a point
 * within `tol` of a door segment of the key is that door, not a second one.
 */
function compare({ trace, key, keyDoorPoints, px, tol, minLen, poly }) {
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

const sum = (o, f) => KINDS.reduce((n, kd) => n + o[kd][f], 0);
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");

/* -------------------------------------------------------------------- reach */

/** Total length of walls, in page points. */
const lengthOf = (segs) => segs.reduce((n, s) => n + Math.hypot(s.c[2] - s.c[0], s.c[3] - s.c[1]), 0);

/**
 * Flood the free space of `walls` over the crop on a lattice of `step`-point nodes, four ways. A step
 * between two nodes is blocked by a wall (a door passes it, a secret door does not): a wall blocks the
 * lattice edges it crosses, found per node row and column with the half-open rule, so a wall through
 * a shared vertex blocks once. Every node is labelled with its component.
 * @returns {{label: Int32Array, cols: number, rows: number, x0: number, y0: number, step: number, count: number}}
 */
function floodFree(walls, crop, step, cell) {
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
  return { label, cols, rows, x0: crop.x, y0: crop.y, step, count, blockR, blockD, clear };
}


/** Distance from each flood node to the nearest blocking wall, in page points. */
function clearanceOf(walls, f, cell) {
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
function leaksFrom(f, clear, start, targets, cell) {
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
 */
function reachOf(walls, crop, px, places, outside) {
  const f = floodFree(walls, crop, REACH_STEP * px, px);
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
    if (i === 0 || j === 0 || i === f.cols - 1 || j === f.rows - 1) {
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
      leaks: edge.has(c) || probes.some((p) => p.comp === c) ? leaksOf(c) : [],
    })),
    outsideOff: probes.filter((p) => p.off).length,
  };
}

/** The shares the owner's soft limit counts: line corrections over the walls traced, and the line length by kind. */
function perimeter(row, traced, poly) {
  const lines = (row.scene?.walls?.corrections ?? []).filter((k) => k?.line);
  const len = (k) => Math.hypot(k.line[2] - k.line[0], k.line[3] - k.line[1]);
  const kind = (k) => k.is ?? "wall";
  const byKind = {};
  for (const k of lines) byKind[kind(k)] = (byKind[kind(k)] ?? 0) + len(k);
  const total = lengthOf(traced);
  const inPolyWalls = poly ? traced.filter((s) => inPoly((s.c[0] + s.c[2]) / 2, (s.c[1] + s.c[3]) / 2, poly)) : null;
  return { lines: lines.length, line: lines.reduce((n, k) => n + len(k), 0), byKind, total, totalIn: inPolyWalls ? lengthOf(inPolyWalls) : null };
}

/* ------------------------------------------------------------------ drawing */

/**
 * The gray crop with the key thin and the trace thick, by agreement, the stretches numbered, page-point ticks on the top
 * and left edges. With a reach result, the free space each place reaches is tinted (blue where it stays inside the
 * crop, orange where it touches the border), the places and the outside probes are ringed, and a border contact is a cross.
 */
function draw(createCanvas, image, extraction, result, zoom, reach, tint = true) {
  const { gray, width, height } = image;
  const crop = extraction.crop, s = (width / crop.w) * zoom;
  const c = createCanvas(Math.round(width * zoom), Math.round(height * zoom));
  const k = c.getContext("2d");
  const base = createCanvas(width, height), bk = base.getContext("2d"), im = bk.createImageData(width, height);
  for (let i = 0; i < gray.length; i++) {
    const v = 120 + gray[i] * 0.53;
    im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = v;
    im.data[4 * i + 3] = 255;
  }
  bk.putImageData(im, 0, 0);
  k.drawImage(base, 0, 0, c.width, c.height);
  const X = (x) => (x - crop.x) * s, Y = (y) => (y - crop.y) * s;
  if (reach && tint) {
    const { f } = reach, colours = new Map(reach.comps.map((q) => [q.comp, q.border ? "#ff8c00" : "#2f7fff"]));
    k.globalAlpha = 0.18;
    for (let n = 0; n < f.label.length; n++) {
      const col = colours.get(f.label[n]);
      if (!col) continue;
      k.fillStyle = col;
      k.fillRect(X(f.x0 + (n % f.cols) * f.step), Y(f.y0 + ((n / f.cols) | 0) * f.step), f.step * s + 0.5, f.step * s + 0.5);
    }
    k.globalAlpha = 1;
  }
  const colour = (smp) => {
    const door = smp.kind !== "wall";
    if (smp.ok) return door ? "#e8b800" : "#16a34a";
    return smp.side === "key" ? (door ? "#00b8e6" : "#1d4ed8") : (door ? "#d400d4" : "#e11d1d");
  };
  const piece = (smp) => { k.beginPath(); k.moveTo(X(smp.c[0]), Y(smp.c[1])); k.lineTo(X(smp.c[2]), Y(smp.c[3])); k.stroke(); };
  k.lineCap = "round";
  k.globalAlpha = 0.5;
  k.lineWidth = Math.max(5, 7 * zoom);
  for (const smp of result.tSamples) { k.strokeStyle = colour({ ...smp, side: "trace" }); piece(smp); }
  k.globalAlpha = 1;
  k.lineWidth = Math.max(1.5, 1.5 * zoom);
  for (const smp of result.kSamples) { k.strokeStyle = colour({ ...smp, side: "key" }); piece(smp); }
  k.font = `bold ${Math.round(13 * Math.max(1, zoom))}px sans-serif`;
  k.lineJoin = "round";
  for (const st of result.stretches) {
    const label = String(st.n), x = X((st.box[0] + st.box[2]) / 2) + 6, y = Y((st.box[1] + st.box[3]) / 2) - 6;
    k.lineWidth = 4;
    k.strokeStyle = "#fff";
    k.strokeText(label, x, y);
    k.fillStyle = st.side === "key-only" ? "#1d4ed8" : "#e11d1d";
    k.fillText(label, x, y);
  }
  if (reach) {
    k.lineWidth = 2;
    k.font = `bold ${Math.round(12 * Math.max(1, zoom))}px sans-serif`;
    for (const p of reach.seeds) {
      k.strokeStyle = "#7c1fb8";
      k.beginPath();
      k.arc(X(p.at[0]), Y(p.at[1]), 7 * zoom, 0, 2 * Math.PI);
      k.stroke();
      k.fillStyle = "#7c1fb8";
      k.fillText(p.id.replace(/^.*\./, ""), X(p.at[0]) + 9 * zoom, Y(p.at[1]) - 7 * zoom);
    }
    for (const p of reach.probes) {
      if (p.off) continue;
      k.strokeStyle = p.comp >= 0 && reach.comps.some((q) => q.comp === p.comp) ? "#e11d1d" : "#555";
      k.strokeRect(X(p.at[0]) - 6 * zoom, Y(p.at[1]) - 6 * zoom, 12 * zoom, 12 * zoom);
    }
    k.strokeStyle = "#d4009e";
    k.lineWidth = 3;
    for (const q of reach.comps) for (const l of q.leaks.slice(0, 14)) {
      k.beginPath();
      l.path.forEach(([x, y], i) => (i ? k.lineTo(X(x), Y(y)) : k.moveTo(X(x), Y(y))));
      k.stroke();
      k.beginPath();
      k.arc(X(l.at[0]), Y(l.at[1]), 5 * zoom, 0, 2 * Math.PI);
      k.stroke();
    }
    k.lineWidth = 2;
    k.strokeStyle = "#ff6a00";
    for (const q of reach.comps) for (const t of q.contacts) {
      k.beginPath();
      k.moveTo(X(t.x) - 9 * zoom, Y(t.y) - 9 * zoom); k.lineTo(X(t.x) + 9 * zoom, Y(t.y) + 9 * zoom);
      k.moveTo(X(t.x) + 9 * zoom, Y(t.y) - 9 * zoom); k.lineTo(X(t.x) - 9 * zoom, Y(t.y) + 9 * zoom);
      k.stroke();
    }
  }
  k.fillStyle = "#000";
  k.font = `${Math.round(11 * Math.max(1, zoom))}px sans-serif`;
  for (let x = Math.ceil(crop.x / 10) * 10; x < crop.x + crop.w; x += 10) {
    k.fillRect(X(x), 0, 1, x % 50 ? 4 : 8);
    if (x % 50 === 0) k.fillText(String(x), X(x) + 2, 20);
  }
  for (let y = Math.ceil(crop.y / 10) * 10; y < crop.y + crop.h; y += 10) {
    k.fillRect(0, Y(y), y % 50 ? 4 : 8, 1);
    if (y % 50 === 0) k.fillText(String(y), 10, Y(y) - 2);
  }
  return c.toBuffer("image/png");
}

/* --------------------------------------------------------------------- main */

const o = parseArgs(process.argv.slice(2));
const row = loadRow(o);
const rowId = row.id ?? "row";
const book = o.book ?? row.book ?? rowId.split(".")[0];
const baseExt = { page: row.pages?.[0], ...row.scene };
if (o.out) {
  const rel = path.relative(fs.realpathSync(REPO).toLowerCase(), path.resolve(o.out).toLowerCase());
  if (rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel))) throw new Error(`--out ${o.out} is inside the repo; book art stays outside it`);
  fs.mkdirSync(o.out, { recursive: true });
}
const tol = Number(o.tol ?? 0.25), minLen = Number(o["min-len"] ?? 0.3), list = Number(o.list ?? 15), zoom = Number(o.zoom ?? 1);
const lattice = wallLattice(baseExt);
if (!lattice) throw new Error("the row has no square grid to trace on");
const px = lattice.px;
const crop = baseExt.crop;

const outside = (o.outside ?? "").split(";").filter(Boolean).map((p) => p.split(",").map(Number));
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

/** The importer's trace of the row at one setting. */
function traceAt(mode, threshold) {
  const w = { ...baseExt.walls, mode, threshold };
  if (mode !== baseExt.walls?.mode) { delete w.opening; delete w.partitions; }
  const ext = { ...baseExt, walls: w };
  return (crops.length > 1 ? traceStoreys(images, ext, scale) : traceWalls(images[0], ext, scale));
}

const settings = [];
if (o.sweep) {
  const spec = Object.fromEntries(o.sweep.map((t) => t.split(/=(.*)/s).slice(0, 2)));
  const modes = spec.mode ? expand(spec.mode, false) : [o.mode ?? baseExt.walls?.mode];
  const thrs = spec.threshold ? expand(spec.threshold, true) : [Number(o.threshold ?? baseExt.walls?.threshold)];
  for (const m of modes) for (const t of thrs) settings.push([m, t]);
} else settings.push([o.mode ?? baseExt.walls?.mode, Number(o.threshold ?? baseExt.walls?.threshold)]);

const weightOf = (list) => (list ?? []).reduce((n, k) => n + (k?.at !== undefined ? 0 : k?.box !== undefined || k?.rect !== undefined ? 4 : 1), 0);
const budget = correctionBudget(lattice), cap = correctionCap(lattice);
const out = (s) => process.stdout.write(`${s}\n`);

out(`${rowId}  page ${baseExt.page}  crop ${["x", "y", "w", "h"].map((n) => crop[n].toFixed(1)).join(" ")}  cell ${px.toFixed(2)}  lattice ${lattice.cols}x${lattice.rows}  budget ${budget}  cap ${cap}  corrections weigh ${weightOf(baseExt.walls?.corrections)} (${(baseExt.walls?.corrections ?? []).length} listed)`);
out(`key: ${keyWalls.length} walls selected by position of ${(keyFile.walls ?? []).length}; ${keyWalls.filter((w) => w.door).length} door segments; ${keyDoorPoints.length} extra door points; tol ${tol} cell, min stretch ${minLen} cell`);
if (o.sweep) out("mode     thr   key%    trace%  keyOnly(n/cells)  traceOnly(n/cells)  walls doors matched");

for (const [mode, thr] of settings) {
  let traced;
  try {
    traced = traceAt(mode, thr);
  } catch (err) {
    out(`${mode} ${thr}: ${err.message}`);
    continue;
  }
  const r = compare({ trace: traced.walls, key: keyWalls, keyDoorPoints, px, tol, minLen, poly: keyPoly });
  const kOnly = r.stretches.filter((s) => s.side === "key-only"), tOnly = r.stretches.filter((s) => s.side === "trace-only");
  const cells = (a) => a.reduce((n, s) => n + s.len, 0).toFixed(1);
  if (o.sweep) {
    out(`${mode.padEnd(8)} ${String(thr).padEnd(5)} ${pct(sum(r.kCells, "covered"), sum(r.kCells, "total")).padEnd(7)} ${(r.tIn ? pct(r.tIn.covered, r.tIn.total) : pct(sum(r.tCells, "covered"), sum(r.tCells, "total"))).padEnd(7)} ${`${kOnly.length}/${cells(kOnly)}`.padEnd(17)} ${`${tOnly.length}/${cells(tOnly)}`.padEnd(19)} ${String(r.walls).padEnd(5)} ${String(r.doors.trace).padEnd(5)} ${r.doors.matched.length}/${r.doors.key}`);
  } else {
    out(`\n== ${mode} ${thr}   trace ${r.walls} walls, ${r.doors.trace} doors; problems: ${wallsProblems({ ...baseExt.walls, mode, threshold: thr }, baseExt).join("; ") || "none"}; warnings: ${wallsWarnings(baseExt.walls, baseExt).join("; ") || "none"}`);
    out(`digest ${JSON.stringify(traced.digest)}`);
    for (const [name, c] of [["key covered by trace", r.kCells], ["trace backed by key", r.tCells]]) {
      out(`${name}: ${sum(c, "covered").toFixed(1)} of ${sum(c, "total").toFixed(1)} cells ${pct(sum(c, "covered"), sum(c, "total"))}  (${KINDS.filter((x) => c[x].total).map((x) => `${x} ${c[x].covered.toFixed(1)}/${c[x].total.toFixed(1)} ${pct(c[x].covered, c[x].total)}`).join(", ")})`);
    }
    if (r.tIn) out(`trace backed by key, inside the polygon: ${(r.tIn.covered / px).toFixed(1)} of ${(r.tIn.total / px).toFixed(1)} cells ${pct(r.tIn.covered, r.tIn.total)}`);
    out(`doors: key ${r.doors.key}, trace ${r.doors.trace}, matched ${r.doors.matched.length} (kind agrees ${r.doors.kindAgree}); key doors unmatched ${r.doors.unmatchedKey.map((d) => `[${d.mid.map((v) => v.toFixed(1))}]`).join(" ") || "none"}; trace doors unmatched ${r.doors.unmatchedTrace.map((d) => `[${d.mid.map((v) => v.toFixed(1))}]`).join(" ") || "none"}`);
    out(`offset of trace from key where near (n ${r.offset.n}): dx ${r.offset.dx?.toFixed(3)} cell, dy ${r.offset.dy?.toFixed(3)} cell, median gap ${r.offset.medianD?.toFixed(3)} cell`);
    out(`stretches >= ${minLen} cell: ${r.stretches.length} (key-only ${r.stretches.filter((s) => s.side === "key-only").length}, trace-only ${r.stretches.filter((s) => s.side === "trace-only").length}); ${r.small} shorter ones not listed`);
    for (const s of r.stretches.slice(0, list)) out(`  #${s.n} ${s.side} ${s.kind} ${s.len.toFixed(2)} cells${s.inside === false ? " (outside polygon)" : ""}  box ${s.box.map((v) => v.toFixed(0)).join(",")}`);
  }
  let reach = null;
  if (!o.sweep && ((baseExt.places ?? []).length || outside.length)) {
    reach = reachOf(traced.walls, crop, px, baseExt.places ?? [], outside);
    const per = perimeter(row, traced.walls, keyPoly);
    const cellsOf = (v) => (v / px).toFixed(1);
    out(`perimeter share: ${per.lines} line corrections, ${cellsOf(per.line)} cells (${Object.entries(per.byKind).map(([kd, v]) => `${kd} ${cellsOf(v)}`).join(", ")}) of ${cellsOf(per.total)} cells of wall traced = ${pct(per.line, per.total)}${per.totalIn === null ? "" : `; of ${cellsOf(per.totalIn)} cells inside the polygon = ${pct(per.line, per.totalIn)}`}`);
    out(`reach (flood at ${REACH_STEP} cell): ${reach.comps.length} separate free space(s) among ${reach.seeds.length} places${outside.length ? `, ${outside.length} outside probes (${reach.outsideOff} off the crop)` : ""}`);
    for (const q of reach.comps) {
      out(`  space ${q.cells} cells: ${q.places.join(" ") || "-"}; border ${q.border ? `REACHED at ${q.contacts.slice(0, 12).map((t) => `(${t.x.toFixed(0)},${t.y.toFixed(0)})x${t.n}`).join(" ")}${q.contacts.length > 12 ? ` +${q.contacts.length - 12} more` : ""}` : "closed"}; outside probes reached: ${q.probes.map((p) => `(${p})`).join(" ") || "none"}`);
      for (const l of q.leaks.slice(0, 14)) out(`    leak: narrowest ${l.narrows.map((q) => `${q.gap.toFixed(1)} pt at (${q.at.map((v) => v.toFixed(0))})`).join("; ") || "none under 0.45 cell"} leads to ${l.to.slice(0, 3).join(", ")}${l.to.length > 3 ? ` +${l.to.length - 3}` : ""}`);
    }
    out(`  place pairs that reach each other: ${reach.seeds.flatMap((a, i) => reach.seeds.slice(i + 1).map((b) => (a.comp === b.comp ? 1 : 0))).reduce((n, v) => n + v, 0)} of ${(reach.seeds.length * (reach.seeds.length - 1)) / 2}`);
  }
  if (o.out) {
    const stem = `${rowId}-${mode}-${thr}`;
    const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas");
    fs.writeFileSync(path.join(o.out, `${stem}.png`), draw(createCanvas, images[0], baseExt, r, zoom, reach, o.tint !== "off"));
    fs.writeFileSync(path.join(o.out, `${stem}.json`), JSON.stringify({
      row: rowId, mode, threshold: thr, lattice, budget, cap, tol, minLen,
      key: { covered: r.kCells }, trace: { backed: r.tCells, walls: r.walls, doors: r.doors.trace },
      doors: { key: r.doors.key, trace: r.doors.trace, matched: r.doors.matched.length, kindAgree: r.doors.kindAgree, unmatchedKey: r.doors.unmatchedKey.map((d) => d.mid), unmatchedTrace: r.doors.unmatchedTrace.map((d) => d.mid) },
      perimeter: reach ? perimeter(row, traced.walls, keyPoly) : undefined,
      reach: reach ? { places: reach.comps.map(({ comp, places, cells, border, contacts, probes }) => ({ places, cells, border, contacts: contacts.map((t) => [Number(t.x.toFixed(1)), Number(t.y.toFixed(1)), t.n]), probes })) } : undefined,
      stretches: r.stretches.map(({ n, side, kind, len, box, inside }) => ({ n, side, kind, inside, cells: Number(len.toFixed(2)), box: box.map((v) => Number(v.toFixed(1))) })),
    }, null, 1));
    out(`wrote ${path.join(o.out, `${stem}.png`)}`);
  }
}
process.exit(0);
