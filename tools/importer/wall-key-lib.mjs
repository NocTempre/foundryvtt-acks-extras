/**
 * DEV-ONLY: the row, key, render and judging code the wall dev tools share
 * (`wall-compare.mjs`, `wall-fit.mjs`), so one file owns how a scene row is
 * rendered and how a trace is judged against a local answer key.
 *
 * `openRow` loads a scene row (a register row by id, or a file), refuses an
 * `--out` inside the repo, renders the crop of the row and of each storey to
 * gray at `TRACE_PITCH` in headless Edge or Chromium (`renderGray`, the module's own
 * `extractPageGray` in the browser Foundry runs in, `--book-pdf` naming the
 * book's file when the library path is not the one to use), and reads the key:
 * a file of wall segments in another frame, mapped back into the row's page
 * points by an affine and selected by POSITION, a segment being the row's when
 * both ends lie inside the crop padded by `--key-pad` and inside the `--key-poly`
 * polygon. Its `traceWith` runs the shipped `traceWalls` or `traceStoreys` on the
 * kept render with any `walls` block, so a trace is repeated without a render.
 *
 * `compare` samples both wall sets every tenth of a cell and judges each sample
 * against the other set within a tolerance, kind-blind, with a one-to-one door
 * match; `reachOf` floods the free space of a wall set from the row's places on
 * a `REACH_STEP` lattice; `perimeter` is the share of the walls the owner's soft
 * limit counts. `judgeRecipe` is the score a recipe is searched by, from the
 * reach of the places with every door open against the target (one space, none
 * at the border), the doors, the cover of the key's on-page walls and, where
 * the owner's hand traces are loaded, how closely the walls follow them.
 * All geometry is in page points.
 *
 * IP posture, as `wall-compare.mjs`: a diagnostic for the authoring agent,
 * never shipped; the key is the owner's local reference and enters no repo.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import {
  TRACE_PITCH, correctionBudget, correctionCap, traceStoreys, traceWalls, wallLattice,
} from "../../scripts/importer/wall-trace.mjs";
import { cropsOf } from "../../scripts/importer/wall-storeys.mjs";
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

const MIME = { ".mjs": "text/javascript", ".js": "text/javascript", ".html": "text/html", ".wasm": "application/wasm", ".json": "application/json" };

/**
 * Render crops of one book page to gray in headless Edge, or in Playwright's Chromium where there is no Edge, through the module's own `extract.mjs`, so
 * the pixels are the ones Foundry's browser produces (a node canvas shifts the seams of a tiled page).
 * A local server on the loopback address holds the repository's files and the one PDF; each crop
 * comes back as `{gray, width, height}` at `scale` pixels to the page point. `edge` is the browser's
 * version string, which a report states with its numbers.
 * @param {{pdf: string, book: string, page: number, crops: object[], scale: number}} job
 * @returns {Promise<{images: {gray: Uint8Array, width: number, height: number}[], edge: string}>}
 */
export async function renderGray({ pdf, book, page, crops, scale }) {
  const root = fs.realpathSync(REPO);
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (u === "/") { res.setHeader("content-type", "text/html"); return void res.end("<html><body></body></html>"); }
    const f = u === "/book.pdf" ? pdf : path.join(root, u);
    const inside = u === "/book.pdf" || path.relative(root, path.resolve(f)).split(path.sep)[0] !== "..";
    if (!inside || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.statusCode = 404; return void res.end(); }
    res.setHeader("content-type", MIME[path.extname(f)] ?? "application/octet-stream");
    fs.createReadStream(f).pipe(res);
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  /** @type {import("playwright").Browser|null} */
  let browser = null;
  // The server is closed whatever fails, a launch with no browser included: left open, it keeps the process alive.
  try {
    const { chromium } = createRequire(path.join(root, "package.json"))("playwright");
    /** @type {import("playwright").Browser|null} */
    const edge = await chromium.launch({ channel: "msedge", headless: true }).catch(() => null);
    browser = edge ?? await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
    const tab = await browser.newPage();
    const errors = [];
    tab.on("pageerror", (e) => errors.push(e.message));
    await tab.goto(`http://127.0.0.1:${server.address().port}/`);
    const grays = await tab.evaluate(async ([book, page, crops, scale]) => {
      const bytes = new Uint8Array(await (await fetch("/book.pdf")).arrayBuffer());
      const ex = await import("/scripts/importer/extract.mjs");
      ex.wirePdfjs();
      const { doc } = await ex.openBook(bytes, { book });
      const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
      const out = [];
      for (const crop of crops) {
        const img = await ex.extractPageGray(doc, page, crop, scale);
        out.push(img ? { width: img.width, height: img.height, b64: b64(img.gray) } : null);
      }
      return out;
    }, [book, page, crops, scale]);
    if (grays.some((g) => !g)) throw new Error(`a render failed${errors.length ? `: ${errors[0]}` : ""}`);
    return { images: grays.map((g) => ({ width: g.width, height: g.height, gray: new Uint8Array(Buffer.from(g.b64, "base64")) })), edge: `${edge ? "Edge" : "Chromium"} ${browser.version()}` };
  } finally {
    await browser?.close();
    server.close();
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
    /** @type {number[]} */
    const [a = 0, b = 0, c = 0, d = 0] = s.c;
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
 * @returns {{label: Int32Array, cols: number, rows: number, x0: number, y0: number, step: number, count: number, blockR: Uint8Array, blockD: Uint8Array, clear: Float32Array, out: Uint8Array|null}}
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

/* ----------------------------------------------------------------- judgment */

/**
 * An id without the book it opens with.
 * @type {(id: string) => string}
 */
export const shortId = (id) => id.slice(id.lastIndexOf(".") + 1);

/** @type {(a: string, b: string) => number} */
const byText = (a, b) => a.localeCompare(b);

/**
 * The row's own places, without the probe points a check adds.
 * @type {(places: {id: string, at: number[]}[] | undefined) => {id: string, at: number[]}[]}
 */
export const mapPlaces = (places) => (places ?? []).filter((p) => !p.id.startsWith("probe."));

/** The four sides of a crop as closed walls, so a space that touches the crop's edge stays one space. */
const cropBox = (crop) => [
  [crop.x, crop.y, crop.x + crop.w, crop.y], [crop.x + crop.w, crop.y, crop.x + crop.w, crop.y + crop.h],
  [crop.x, crop.y + crop.h, crop.x + crop.w, crop.y + crop.h], [crop.x, crop.y, crop.x, crop.y + crop.h],
].map((c) => ({ c, door: 0 }));

/**
 * The groups of places that share one space once the crop is shut: the wall set and the crop's four
 * sides flooded, a door passing and a secret door not. A place on no free space is a group of its own.
 * @returns {string[][]} each group's ids sorted, the groups longest first
 */
export function closedReach(walls, crop, px, places) {
  const shut = reachOf([...walls.map((w) => ({ c: w.c, door: w.door })), ...cropBox(crop)], crop, px, mapPlaces(places), [], { leaks: false });
  const groups = [];
  for (const q of shut.comps) {
    if (q.comp < 0) for (const id of q.places) groups.push([id]);
    else groups.push([...q.places].sort());
  }
  return groups.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]));
}

/**
 * The reach of the places with every door, plain and secret, open: the walls without their doors
 * flooded, the crop's own edge left open so a space that leaves the map shows.
 * @param {{c: number[], door: number}[]} walls
 * @param {{x: number, y: number, w: number, h: number}} crop
 * @param {number} px the drawn cell
 * @param {{id: string, at: number[]}[]} places
 * @returns {{groups: string[][], border: string[]}} the groups of places that share one space, longest
 *   first (a place on no free space is a group of its own), and the places whose space touches the crop's border
 */
export function openReach(walls, crop, px, places) {
  /** @type {{comps: {comp: number, places: string[], border: boolean}[]}} */
  const { comps } = reachOf(walls.filter((w) => !w.door), crop, px, mapPlaces(places), [], { leaks: false });
  const groups = comps.flatMap((q) => (q.comp < 0 ? q.places.map((id) => [id]) : [q.places.toSorted(byText)]));
  const border = comps.filter((q) => q.border).flatMap((q) => q.places);
  return { groups: groups.toSorted((a, b) => b.length - a.length || byText(String(a[0]), String(b[0]))), border: border.toSorted(byText) };
}

/**
 * The partition a recipe is searched toward: every place of the row in one space, except the groups
 * named in `apart` (arrays of place ids, each meant to be a space of its own), with the places they
 * leave out together in one more.
 * @param {{id: string, at: number[]}[]} places the row's places
 * @param {string[][]|null} apart the groups file's lists, or null for none
 * @returns {string[][]}
 */
export function targetGroups(places, apart) {
  const ids = mapPlaces(places).map((p) => p.id);
  const groups = (apart ?? []).map((g) => g.filter((id) => ids.includes(id))).filter((g) => g.length);
  const named = new Set(groups.flat());
  const rest = ids.filter((id) => !named.has(id));
  return rest.length ? [...groups, rest] : groups;
}

/** How many pairs of places two groupings disagree on: together in one, apart in the other. */
export function partitionDisagree(a, b) {
  const of = (groups) => new Map(groups.flatMap((g, i) => g.map((id) => [id, i])));
  const ma = of(a), mb = of(b);
  const ids = [...new Set([...ma.keys(), ...mb.keys()])];
  let n = 0;
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) if ((ma.get(ids[i]) === ma.get(ids[j])) !== (mb.get(ids[i]) === mb.get(ids[j]))) n++;
  }
  return n;
}

/** The darkest gray of a gray render within `r` page points of a page point; 255 past the render's edge. */
export function inkNear(image, crop, scale, x, y, r) {
  const { gray, width: w, height: h } = image;
  const cx = (x - crop.x) * scale, cy = (y - crop.y) * scale, R = Math.max(1, Math.round(r * scale));
  let m = 255;
  for (let j = -R; j <= R; j++) {
    for (let i = -R; i <= R; i++) {
      const X = Math.round(cx + i), Y = Math.round(cy + j);
      if (X >= 0 && Y >= 0 && X < w && Y < h) m = Math.min(m, gray[Y * w + X]);
    }
  }
  return m;
}

/** The gray at and above which a render pixel holds no ink. */
const BLANK = 240;

/**
 * The key's samples sorted by the ink under them: `blank` (no ink within 0.15 cell, so the stretch is
 * not drawn on this page), and by the darkest gray within 0.06 cell, `dark` (under 120), `mid` (under
 * 200) and `faint`. Marks `s.bin` and returns the length in cells of each bin in the key and of each
 * among the samples the trace lacks (`s.ok` false).
 */
export function binKeyByInk(kSamples, image, crop, scale, px) {
  const all = { dark: 0, mid: 0, faint: 0, blank: 0 }, lacking = { dark: 0, mid: 0, faint: 0, blank: 0 };
  for (const s of kSamples) {
    if (inkNear(image, crop, scale, s.x, s.y, 0.15 * px) >= BLANK) s.bin = "blank";
    else {
      const g = inkNear(image, crop, scale, s.x, s.y, 0.06 * px);
      s.bin = g < 120 ? "dark" : g < 200 ? "mid" : "faint";
    }
    all[s.bin] += s.w / px;
    if (!s.ok) lacking[s.bin] += s.w / px;
  }
  return { all, lacking };
}

/**
 * Wall length, in cells, that stands inside one space: both sides of it lie in the free space of a
 * place, or one side does and the other is a pocket under two cells that is no way out. A wall like
 * that cuts a floor the page draws whole.
 */
export function interiorWall(walls, crop, px, places) {
  const f = floodFree(walls, crop, REACH_STEP * px, px);
  const at = (x, y) => {
    const i = Math.floor((x - f.x0) / f.step), j = Math.floor((y - f.y0) / f.step);
    return i < 0 || j < 0 || i >= f.cols || j >= f.rows ? -2 : f.label[j * f.cols + i];
  };
  const area = new Map(), edge = new Set();
  for (let n = 0; n < f.label.length; n++) {
    const c = f.label[n];
    if (c < 0) continue;
    area.set(c, (area.get(c) ?? 0) + 1);
    const i = n % f.cols, j = (n / f.cols) | 0;
    if (!i || !j || i === f.cols - 1 || j === f.rows - 1) edge.add(c);
  }
  const cells = (c) => (area.get(c) ?? 0) * REACH_STEP * REACH_STEP;
  const home = new Set();
  for (const p of mapPlaces(places)) {
    for (let d = 0; d < 1.5 * px; d += 0.05 * px) {
      let hit = -1;
      for (const [dx, dy] of [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d]]) {
        const c = at(p.at[0] + dx, p.at[1] + dy);
        if (c >= 0) { hit = c; break; }
      }
      if (hit >= 0) { home.add(hit); break; }
    }
  }
  const pocket = (c) => c >= 0 && !home.has(c) && cells(c) < 2 && !edge.has(c);
  const off = 0.15 * px, step = 0.1 * px;
  let len = 0;
  for (const w of walls) {
    if (w.door === 1) continue;
    const [ax, ay, bx, by] = w.c, L = Math.hypot(bx - ax, by - ay);
    if (!L) continue;
    const nx = -(by - ay) / L, ny = (bx - ax) / L;
    for (let t = step / 2; t < L; t += step) {
      const x = ax + ((bx - ax) * t) / L, y = ay + ((by - ay) * t) / L;
      const a = at(x + nx * off, y + ny * off), b = at(x - nx * off, y - ny * off);
      if ((a >= 0 && a === b && home.has(a)) || (home.has(a) && pocket(b)) || (home.has(b) && pocket(a))) len += step;
    }
  }
  return len / px;
}

/**
 * The owner's hand traces, from files of two shapes: `{id: {strokes: [{points: [[x, y], ...]}]}}`
 * (polylines in page points) and `{id: [[x, y], ...]}` (dots in page points); other keys are skipped.
 * Each trace is `{id, pts}` or `{id, dots}`, its id prefixed by the file's name. A trace only scores a
 * candidate; no point of one enters a recipe.
 */
export function loadTraces(files) {
  const out = [];
  for (const file of files) {
    const j = JSON.parse(fs.readFileSync(file, "utf8")), stem = path.basename(file, ".json");
    for (const [id, v] of Object.entries(j)) {
      if (Array.isArray(v?.strokes)) for (const [n, s] of v.strokes.entries()) out.push({ id: `${stem}:${id}`, n, pts: s.points });
      else if (Array.isArray(v) && Array.isArray(v[0]) && v[0].length === 2 && typeof v[0][0] === "number") out.push({ id: `${stem}:${id}`, n: 0, dots: v });
    }
  }
  return out;
}

/**
 * How a wall set follows each hand trace, by trace id: `recall` the share of the trace's length (or its
 * dots) with a wall within `tol` cells, `precision` the share of wall within `band` cells of the trace
 * that lies within `tol` of it. A wall far from every trace of a file counts for nothing, so a trace
 * of one corner does not condemn the rest of the map.
 */
export function traceAgreement(walls, traces, tol, px, band = 0.75) {
  const idx = indexSegs(walls.map((w) => ({ c: w.c, door: w.door })), px);
  const tot = {};
  const sub = (id) => (tot[id] ??= { len: 0, ok: 0, near: 0, off: 0 });
  const byId = new Map();
  for (const t of traces) { if (!byId.has(t.id)) byId.set(t.id, []); byId.get(t.id).push(t); }
  for (const [id, parts] of byId) {
    const a = sub(id);
    const segs = [], dots = [];
    for (const t of parts) {
      for (const d of t.dots ?? []) dots.push(d);
      for (let i = 0; i + 1 < (t.pts?.length ?? 0); i++) segs.push([...t.pts[i], ...t.pts[i + 1]]);
    }
    for (const [x, y] of dots) {
      const r = nearest(idx, x, y);
      a.len += 1;
      if (r && r.d <= tol * px) a.ok += 1;
    }
    for (const c of segs) {
      const L = Math.hypot(c[2] - c[0], c[3] - c[1]), n = Math.max(1, Math.ceil(L / 0.5));
      for (let k = 0; k <= n; k++) {
        const r = nearest(idx, c[0] + ((c[2] - c[0]) * k) / n, c[1] + ((c[3] - c[1]) * k) / n);
        a.len += L / (n + 1);
        if (r && r.d <= tol * px) a.ok += L / (n + 1);
      }
    }
    const dist = (x, y) => {
      let m = Infinity;
      for (const c of segs) m = Math.min(m, nearOnSeg(x, y, c).d);
      for (let k = 0; k < dots.length; k += 3) m = Math.min(m, Math.hypot(dots[k][0] - x, dots[k][1] - y));
      return m;
    };
    for (const w of walls) {
      if (w.door) continue;
      const [ax, ay, bx, by] = w.c, L = Math.hypot(bx - ax, by - ay);
      for (let t = 0.25; t < L; t += 0.5) {
        const d = dist(ax + ((bx - ax) * t) / L, ay + ((by - ay) * t) / L);
        if (d <= band * px) { a.near += 0.5; if (d > tol * px) a.off += 0.5; }
      }
    }
  }
  return Object.fromEntries(Object.entries(tot).map(([id, a]) => [id, { recall: a.len ? a.ok / a.len : 0, precision: a.near ? 1 - a.off / a.near : 1 }]));
}

/** The area of the shift regions inside the map as a share of the map, counted on a one-point lattice: the map is the fence when one is given, else the crop. */
export function regionShare(regions, crop, fence = null) {
  let map = 0, shifted = 0;
  for (let y = Math.floor(crop.y); y < crop.y + crop.h; y++) {
    for (let x = Math.floor(crop.x); x < crop.x + crop.w; x++) {
      const px = x + 0.5, py = y + 0.5;
      if (fence && !inPoly(px, py, fence)) continue;
      map++;
      if ((regions ?? []).some((r) => px >= r.within[0] && px < r.within[2] && py >= r.within[1] && py < r.within[3])) shifted++;
    }
  }
  return { map, shifted, share: map ? shifted / map : 0, of: fence ? "the fenced map" : "the crop" };
}

/** The corrections of a list counted by form, `line` by its kind, `at` as `fill` or `drop`. */
export function formCounts(list) {
  const out = {};
  for (const k of list ?? []) {
    const form = k.at ? (k.fill ? "fill" : `drop ${k.drop ?? "island"}`) : k.line ? `line ${k.is ?? "wall"}` : k.paint ? `paint ${k.as}` : k.along ? "along" : Object.keys(k).find((f) => ["cell", "edge", "box", "rect"].includes(f)) ?? "other";
    out[form] = (out[form] ?? 0) + 1;
  }
  return out;
}

/** What the clues of a recipe amount to: shift regions plus corrections that weigh or place something. */
export const clueCount = (walls) => (walls.regions ?? []).length + (walls.corrections ?? []).length;

/**
 * Judge a `walls` block of the opened row against its key. The trace is compared with the key's on-page
 * walls, and the scores read in this order, each quantised so a hair's gain does not outrank a clue:
 * `closed` the pairs of places the trace's spaces with every door open and the target partition
 * (`targetGroups`: one space, less the groups file's) disagree on, plus the places whose space reaches
 * the crop's border (fewer is better); the key's own reach is carried as `keyPairs` and scores nothing;
 * `doors` matched key doors less the trace's extra ones; `cover` the per cent of the key on the page
 * the trace covers, less the interior wall as a share of that key (quantised to half a per cent);
 * `agree` where hand traces are loaded, the mean over them of recall times precision, in per cent;
 * and `clues`, fewer first. `better(a, b)` orders two judgments by these.
 * @param {object} ctx `openRow`'s result, with `traces` when hand traces score the candidate and
 *   `tol` and `minLen` (cells) when not the defaults, and `groups` (the groups file's lists of places meant to be apart)
 * @param {object} walls the whole `walls` block to trace
 */
export function judgeRecipe(ctx, walls) {
  const { px, crop, scale, images, keyWalls, keyDoorPoints, keyPoly, baseExt } = ctx;
  const traced = ctx.traceWith(walls);
  const r = compare({ trace: traced.walls, key: keyWalls, keyDoorPoints, px, tol: ctx.tol ?? 0.25, minLen: ctx.minLen ?? 0.3, poly: keyPoly });
  ctx.keyClosed ??= closedReach(keyWalls, crop, px, baseExt.places);
  ctx.target ??= targetGroups(baseExt.places, ctx.groups);
  const shut = closedReach(traced.walls, crop, px, baseExt.places);
  const open = openReach(traced.walls, crop, px, baseExt.places);
  const bins = binKeyByInk(r.kSamples, images[0], crop, scale, px);
  const onPage = bins.all.dark + bins.all.mid + bins.all.faint;
  const covered = onPage - (bins.lacking.dark + bins.lacking.mid + bins.lacking.faint);
  const interior = interiorWall(traced.walls, crop, px, baseExt.places);
  const doorsExtra = r.doors.unmatchedTrace.length, doorsMatched = r.doors.matched.length;
  const coverPct = onPage ? (100 * covered) / onPage : 0;
  const penalty = onPage ? (100 * interior) / onPage : 0;
  let agree = null, per = null;
  if (ctx.traces?.length) {
    per = traceAgreement(traced.walls, ctx.traces, 0.12, px);
    const v = Object.values(per);
    agree = (100 * v.reduce((n, a) => n + a.recall * a.precision, 0)) / v.length;
  }
  return {
    traced, r, shut, open, keyPairs: partitionDisagree(shut, ctx.keyClosed), bins, per, interior, coverPct, penalty,
    score: {
      closed: partitionDisagree(open.groups, ctx.target) + open.border.length, doors: doorsMatched - doorsExtra,
      cover: Math.round((coverPct - penalty) * 2) / 2, agree: agree === null ? 0 : Math.round(agree), clues: clueCount(walls),
    },
    doorsMatched, doorsExtra, onPage, agree,
  };
}

/**
 * The order of two judgments, positive when `a` is the better: fewer disagreeing pairs, then more net
 * doors, more cover, more agreement, and with `clues` set fewer clues. Zero is a tie on what was read.
 */
export function rank(a, b, { clues = false } = {}) {
  const x = a.score, y = b.score;
  const d = y.closed - x.closed || x.doors - y.doors || x.cover - y.cover || x.agree - y.agree || (clues ? y.clues - x.clues : 0);
  return Math.sign(d);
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
 * @param {object} o the parsed command line (`row` or a row id, `key`, `key-affine`, `key-pad`, `key-poly`, `key-doors`, `doors-crop-relative`, `out`, `book`, `book-pdf`)
 * @returns {Promise<{row: object, rowId: string, book: string, baseExt: object, lattice: object, px: number, crop: object, scale: number, crops: object[], images: object[], edge: string, keyFile: object, keyWalls: object[], keyDoorPoints: object[], keyPoly: number[][]|null, traceAt: Function, traceWith: Function, wallsAt: Function, budget: number, cap: number}>}
 *   `traceWith(walls)` is the importer's trace of the row under a whole `walls` block; `wallsAt(mode, threshold, corrections?)` is the row's block at that setting (`corrections` replacing the row's own list when given) and `traceAt` traces it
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

  const pdfPath = o["book-pdf"] ?? FILES[book];
  if (!pdfPath || !fs.existsSync(pdfPath)) throw new Error(`no reference PDF for book "${book}" (--book-pdf <file> names one)`);
  const scale = TRACE_PITCH / Number(baseExt.grid.box.w);
  const crops = cropsOf(baseExt);
  const { images, edge } = await renderGray({ pdf: pdfPath, book, page: baseExt.page, crops, scale });
  process.stderr.write(`render: ${edge}, page ${baseExt.page}, ${crops.length} crop(s) at ${scale.toFixed(3)} px/pt\n`);

  /** The importer's trace of the extraction with the `walls` block given, the whole of it. */
  const traceWith = (walls) => {
    const ext = { ...baseExt, walls };
    return (crops.length > 1 ? traceStoreys(images, ext, scale) : traceWalls(images[0], ext, scale));
  };
  /** The row's `walls` block at one mode and threshold, with the row's corrections or the list given. */
  const wallsAt = (mode, threshold, corrections) => {
    const w = { ...baseExt.walls, mode, threshold };
    if (corrections) w.corrections = corrections;
    if (mode !== baseExt.walls?.mode) { delete w.opening; delete w.partitions; }
    return w;
  };
  /** The importer's trace of the row at one setting, with the row's corrections or the list given. */
  const traceAt = (mode, threshold, corrections) => traceWith(wallsAt(mode, threshold, corrections));
  return { row, rowId, book, baseExt, lattice, px, crop, scale, crops, images, edge, keyFile, keyWalls, keyDoorPoints, keyPoly, traceAt, traceWith, wallsAt, budget: correctionBudget(lattice), cap: correctionCap(lattice) };
}
