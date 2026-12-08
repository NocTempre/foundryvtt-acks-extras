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
 * Usage:
 *   node tools/importer/wall-compare.mjs <rowId> --key key.json [--key-affine sx,sy,tx,ty]
 *     [--key-pad pts] [--key-poly poly.json] [--key-doors doors.json [--doors-crop-relative]] [--mode m] [--threshold n]
 *     [--tol cells] [--min-len cells] [--list n] [--zoom z] [--out dir]
 *     [--sweep mode=a,b threshold=lo..hi:step]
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

/* ------------------------------------------------------------------ drawing */

/** The gray crop with the key thin and the trace thick, by agreement, the stretches numbered, page-point ticks on the top and left edges. */
function draw(createCanvas, image, extraction, result, zoom) {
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
  if (o.out) {
    const stem = `${rowId}-${mode}-${thr}`;
    const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas");
    fs.writeFileSync(path.join(o.out, `${stem}.png`), draw(createCanvas, images[0], baseExt, r, zoom));
    fs.writeFileSync(path.join(o.out, `${stem}.json`), JSON.stringify({
      row: rowId, mode, threshold: thr, lattice, budget, cap, tol, minLen,
      key: { covered: r.kCells }, trace: { backed: r.tCells, walls: r.walls, doors: r.doors.trace },
      doors: { key: r.doors.key, trace: r.doors.trace, matched: r.doors.matched.length, kindAgree: r.doors.kindAgree, unmatchedKey: r.doors.unmatchedKey.map((d) => d.mid), unmatchedTrace: r.doors.unmatchedTrace.map((d) => d.mid) },
      stretches: r.stretches.map(({ n, side, kind, len, box, inside }) => ({ n, side, kind, inside, cells: Number(len.toFixed(2)), box: box.map((v) => Number(v.toFixed(1))) })),
    }, null, 1));
    out(`wrote ${path.join(o.out, `${stem}.png`)}`);
  }
}
process.exit(0);
