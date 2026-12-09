/**
 * DEV-ONLY: write a scene row's `walls.corrections` from a local answer key, so the runtime tracer
 * replays simple instructions and never interprets the map. The tracer (`scripts/importer/wall-trace.mjs`)
 * is untouched; this tool is the understanding done once, offline, and it emits only what that tracer
 * already replays: `at` island and door drops (weightless), `line`s (wall, door, secret) and the hand
 * mouth lines it is given. It never emits an erase: where the key has no wall, the trace stays.
 *
 * Inputs are those of `wall-compare.mjs` (row, key, affine, fence, door points) plus `--mouths file`, JSON
 * lines (or one JSON array) of corrections placed by hand where a floor leaves the crop; `#` lines are
 * comments. The stages, each traced through the shipped `traceWalls`/`traceStoreys` (`openRow` in
 * `wall-key-lib.mjs`) at the row's mode and threshold (`--mode`, `--threshold` override):
 *  1. the raw trace, with the mouth lines;
 *  2. `at` island drops: a component of traced walls most of which no key wall backs (a drawn symbol, a
 *     lettering, a flow-line blob) is tried at points that the mode reads, an interior point of the loop
 *     in `grid`/`contour`/`hatch`, a point on the traced stroke in `stroke`; a drop is kept only when
 *     `islandsDropped` rises, key coverage does not fall and the walls the key does not back do not grow;
 *  3. doors: each key door the trace has no door within tolerance of is a door `line`; each traced door
 *     inside the fence with no key door is an `at` door drop, kept when `doorsDropped` rises;
 *  4. key-only walls as `line`s, chained and simplified: a run of key wall farther than `--tol` cells from
 *     every traced wall, skipped when shorter than `--min-piece` cells (offset noise, not a missing
 *     wall). Lines are added longest chain first within the weight cap less a reserve for stage 5, never
 *     past it, and the report says what the cap left out and what the wanted list would weigh;
 *  5. the reach pass: the free space of the traced walls is flooded from the row's `places`, with the
 *     fence's edge counted as the border, and a line is laid across the narrowest gap of a leak under
 *     `--gap` cells wide (a break in a drawn wall, not a corridor). A line stays only when the number of
 *     border contacts falls or the leak's narrowest point is no longer one; an opening wider than that is a
 *     mouth, numbered with the box it touches the border in, for a hand mouth line;
 *  6. ablation (`--ablate off` skips it): each island drop, door correction and key-wall line is left out
 *     in turn and stays out when key coverage, matched doors, the traced doors the key lacks, reach and the
 *     walls the key does not back are no worse. A reach line is judged by the leak it shut and is not ablated.
 *
 * The report holds, after each stage, the weight against budget and cap, the perimeter share (the line
 * corrections' length over the walls traced, as `wall-compare.mjs` defines it, over all of them and inside
 * the fence), the cells the corrections touch, key coverage, doors matched, the traced wall the key does not
 * back, and the traced wall left INSIDE FLOORS. A floor is the free space reached from the places by a
 * flood of the key's walls and the mouth lines (a key door passes it); traced wall the key does not back
 * and that lies in that space is inside a floor. The report says where that flood leaks (a leak in the key
 * makes the figure an upper bound) and floods again with the traced wall not inside floors added. Cases the
 * tool cannot decide are numbered with page-point boxes.
 *
 * Defaults: `--tol` 0.25 cell, `--min-piece` 0.3 cell, `--gap` 0.35 cell.
 *
 * Usage:
 *   node tools/importer/wall-seeds.mjs <rowId> --key key.json [--key-affine sx,sy,tx,ty] [--key-pad pts]
 *     [--key-poly poly.json] [--key-doors doors.json [--doors-crop-relative]] [--mouths file]
 *     [--mode m] [--threshold n] [--tol cells] [--min-piece cells] [--gap cells] [--ablate off] [--out dir]
 *   node tools/importer/wall-seeds.mjs --row row.json ...   (the row from a file)
 * The corrections go to stdout as JSON (or to `<out>/<rowId>-seeds.json`) and the report to stderr (or
 * `<out>/<rowId>-seeds-report.txt`). `--out` must lie outside this repo.
 *
 * IP posture, as `wall-compare.mjs`: a diagnostic for the authoring agent, never shipped. The key and the
 * page are the owner's local reference; the corrections carry page points, never traced geometry.
 */
import fs from "node:fs";
import path from "node:path";
import { wallsProblems } from "../../scripts/importer/wall-trace.mjs";
import {
  KINDS, REACH_STEP, indexSegs, inPoly, judge, matchDoors, nearOnSeg, nearest, openRow, parseArgs, perimeter, reachOf, sample, weightOf, cluster,
} from "./wall-key-lib.mjs";

const o = parseArgs(process.argv.slice(2));
const S = await openRow(o);
const { rowId, baseExt, lattice, px, crop, keyWalls, keyDoorPoints, keyPoly, budget, cap } = S;
const mode = o.mode ?? baseExt.walls?.mode;
const thr = Number(o.threshold ?? baseExt.walls?.threshold);
const tolPt = Number(o.tol ?? 0.25) * px;
const minPiece = Number(o["min-piece"] ?? 0.3) * px;
const gapMax = Number(o.gap ?? 0.35) * px;
const places = baseExt.places ?? [];
const EPS = 0.02; // cells: below this a change in a length is no change
const r1 = (v) => Math.round(v * 10) / 10;
const cells = (v) => v / px;
const inFence = ([x, y]) => !keyPoly || inPoly(x, y, keyPoly);
const inCrop = ([x, y]) => x >= crop.x && y >= crop.y && x <= crop.x + crop.w && y <= crop.y + crop.h;
const midOf = (c) => [(c[0] + c[2]) / 2, (c[1] + c[3]) / 2];
const lenOf = (c) => Math.hypot(c[2] - c[0], c[3] - c[1]);
const log = [];
const say = (s) => { log.push(s); process.stderr.write(`${s}\n`); };

/* ----------------------------------------------------------------- the inputs */

/** The hand mouth lines: JSON lines or one array, `#` lines ignored. */
function readMouths(file) {
  const text = fs.readFileSync(file, "utf8");
  if (text.trimStart().startsWith("[")) return JSON.parse(text);
  return text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith("#")).map((l) => JSON.parse(l));
}

const mouths = (o.mouths ? readMouths(o.mouths) : []).map((k) => ({ k, why: "mouth" }));
const mouthSegs = mouths.filter((m) => m.k.line).map((m) => ({ c: m.k.line, door: 0 }));
const refSegs = [...keyWalls, ...mouthSegs];
const keyIx = indexSegs(keyWalls, px);
const refIx = indexSegs(refSegs, px);
const kSamples = sample(keyWalls, 0.1 * px);
const nonDoorKey = keyWalls.filter((s) => !s.door);
const nonDoorIx = indexSegs(nonDoorKey, px);

/** The key's doors, with the extra door points that no key door lies within tolerance of (as `compare` has them). */
const keyDoors = keyWalls.filter((s) => s.door).map((s) => ({ c: s.c, mid: midOf(s.c), door: s.door }));
{
  const ix = indexSegs(keyWalls.filter((s) => s.door), px);
  for (const p of keyDoorPoints) {
    const r = nearest(ix, p.at[0], p.at[1]);
    if (!r || r.d > tolPt) keyDoors.push({ c: null, mid: p.at, door: 1 });
  }
}

/** The door `line` for a key door: its own segment, or a cell's length along the nearest key wall for a door point. */
function doorLineOf(d) {
  if (d.c) return { line: d.c.map(r1), is: d.door === 2 ? "secret" : "door" };
  const r = nearest(nonDoorIx, d.mid[0], d.mid[1]);
  const [a, b, c, e] = r ? nonDoorKey[r.i].c : [d.mid[0] - px / 2, d.mid[1], d.mid[0] + px / 2, d.mid[1]];
  const L = Math.hypot(c - a, e - b) || 1, ux = (c - a) / L, uy = (e - b) / L;
  return { line: [d.mid[0] - (ux * px) / 2, d.mid[1] - (uy * px) / 2, d.mid[0] + (ux * px) / 2, d.mid[1] + (uy * px) / 2].map(r1), is: "door" };
}

/* -------------------------------------------------------------------- floors */

/** The floor: the key's walls and the mouth lines flooded from the places; `labels` are the components the places stand in. */
const floorKey = reachOf(refSegs, crop, px, places, [], { fence: keyPoly });
const floorLabels = new Set(floorKey.seeds.map((s) => s.comp).filter((c) => c >= 0));
const inFloor = (f, labels, x, y) => {
  const i = Math.floor((x - f.x0) / f.step), j = Math.floor((y - f.y0) / f.step);
  return i >= 0 && j >= 0 && i < f.cols && j < f.rows && labels.has(f.label[j * f.cols + i]);
};

/* ------------------------------------------------------------------- measure */

/**
 * What a trace is worth against the key: coverage of the key in cells, doors matched, the wall inside the
 * fence the key and the mouths do not back (`tOnly` samples, in cells), how many places reach the border and
 * where it is touched, and the part of that wall that lies inside a floor.
 */
function measure(tr) {
  const walls = tr.walls;
  const tIx = indexSegs(walls, px);
  const kj = judge(kSamples, tIx, tolPt);
  const cov = KINDS.reduce((n, k) => n + kj.covered[k], 0);
  const covTotal = KINDS.reduce((n, k) => n + kj.total[k], 0);
  const inside = walls.filter((s) => inFence(midOf(s.c)));
  const tSamples = sample(inside.filter((s) => !s.door), 0.1 * px);
  judge(tSamples, refIx, tolPt);
  const tOnly = tSamples.filter((s) => !s.ok);
  const traceDoors = inside.filter((s) => s.door).map((s) => ({ c: s.c, mid: midOf(s.c), door: s.door }));
  const dm = matchDoors(keyDoors, traceDoors, tolPt);
  const rc = reachOf(walls, crop, px, places, [], { leaks: false, fence: keyPoly });
  const lost = tOnly.filter((s) => inFloor(floorKey.f, floorLabels, s.x, s.y));
  return {
    cov: cov / px, covTotal: covTotal / px,
    doors: dm.matched.length, doorsKey: keyDoors.length, doorsUnmatchedKey: dm.unmatchedKey, doorsUnmatchedTrace: dm.unmatchedTrace,
    tOnly: tOnly.reduce((n, s) => n + s.w, 0) / px, tOnlySamples: tOnly,
    atBorder: rc.comps.filter((c) => c.border).reduce((n, c) => n + c.places.length, 0),
    contacts: rc.comps.reduce((n, c) => n + c.contacts.length, 0),
    lost, lostCells: lost.reduce((n, s) => n + s.w, 0) / px,
    islands: tr.digest.islandsDropped ?? 0, doorDrops: tr.digest.doorsDropped ?? 0,
  };
}

/** Whether `a` is no worse than `b` on every count the ablation guards: coverage, doors matched and traced doors the key lacks, wall the key does not back, reach. */
const noWorse = (a, b) => a.cov >= b.cov - EPS && a.doors >= b.doors && a.doorsUnmatchedTrace.length <= b.doorsUnmatchedTrace.length && a.tOnly <= b.tOnly + EPS && a.atBorder <= b.atBorder && a.contacts <= b.contacts;

const strip = (list) => list.map((c) => c.k);
const weight = (list) => weightOf(strip(list));
const touchedCells = (list) => {
  const t = new Set();
  const touch = (x, y) => {
    const i = Math.floor((x - lattice.x0) / lattice.px), j = Math.floor((y - lattice.y0) / lattice.py);
    if (i >= 0 && j >= 0 && i < lattice.cols && j < lattice.rows) t.add(`${i},${j}`);
  };
  for (const { k } of list) {
    if (k.at) touch(...k.at);
    else if (k.line) {
      const n = Math.ceil(lenOf(k.line) / (0.05 * px)) + 1;
      for (let q = 0; q <= n; q++) touch(k.line[0] + ((k.line[2] - k.line[0]) * q) / n, k.line[1] + ((k.line[3] - k.line[1]) * q) / n);
    } else if (k.paint) {
      for (let i = 0; i + 3 < k.paint.length; i += 2) {
        const [x0, y0, x1, y1] = k.paint.slice(i, i + 4);
        const n = Math.ceil(lenOf([x0, y0, x1, y1]) / (0.05 * px)) + 1;
        for (let q = 0; q <= n; q++) touch(x0 + ((x1 - x0) * q) / n, y0 + ((y1 - y0) * q) / n);
      }
    }
  }
  return t.size;
};

/** The shipped trace of a list; throws when the list is not one `wallsProblems` accepts. */
function trace(list) {
  const t = S.traceAt(mode, thr, strip(list));
  return t;
}

/** One report row for a stage: what the list weighs, how much of the walls it draws, what the trace is worth. */
function snap(name, list, tr, m) {
  const per = perimeter({ scene: { walls: { corrections: strip(list) } } }, tr.walls, keyPoly);
  const pc = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : "-");
  const row = {
    name, listed: list.length, weight: weight(list), perimeter: pc(per.line, per.total), perimeterIn: pc(per.line, per.totalIn ?? per.total),
    touched: touchedCells(list), cov: `${m.cov.toFixed(1)}/${m.covTotal.toFixed(1)}`, doors: `${m.doors}/${m.doorsKey}`,
    tOnly: m.tOnly.toFixed(1), inside: m.lostCells.toFixed(1), border: `${m.atBorder}p/${m.contacts}c`,
  };
  say(`${name.padEnd(22)} listed ${String(row.listed).padStart(3)}  weight ${String(row.weight).padStart(3)}  perimeter ${row.perimeter.padStart(6)} (in fence ${row.perimeterIn.padStart(6)})  cells touched ${String(row.touched).padStart(3)}  key covered ${row.cov}  doors ${row.doors}  trace-only ${row.tOnly}  inside floors ${row.inside}  border ${row.border}`);
  return { ...row, per };
}

/* ------------------------------------------------------------------ stage 2: drops */

/** Connected components of traced walls (segments sharing an end within `eps`): arrays of segment indexes. */
function components(walls, eps) {
  const parent = walls.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const grid = new Map();
  walls.forEach((s, i) => {
    for (const [x, y] of [[s.c[0], s.c[1]], [s.c[2], s.c[3]]]) {
      const gx = Math.floor(x / eps), gy = Math.floor(y / eps);
      for (let ax = gx - 1; ax <= gx + 1; ax++) {
        for (let ay = gy - 1; ay <= gy + 1; ay++) {
          for (const [j, qx, qy] of grid.get(`${ax},${ay}`) ?? []) if (Math.hypot(qx - x, qy - y) <= eps) parent[find(i)] = find(j);
        }
      }
      const k = `${gx},${gy}`;
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push([i, x, y]);
    }
  });
  const groups = new Map();
  walls.forEach((_, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(i); });
  return [...groups.values()];
}

/** The point of a loop of segments farthest from them that lies inside them (even-odd), or null. */
function interiorPoint(segs) {
  const xs = segs.flatMap((s) => [s.c[0], s.c[2]]), ys = segs.flatMap((s) => [s.c[1], s.c[3]]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  if (Math.max(x1 - x0, y1 - y0) > 8 * px) return null;
  const step = Math.max(0.04 * px, Math.max(x1 - x0, y1 - y0) / 60);
  let best = null, bd = 0;
  for (let y = y0 + step / 2; y < y1; y += step) {
    for (let x = x0 + step / 2; x < x1; x += step) {
      let odd = false, d = Infinity;
      for (const { c } of segs) {
        if ((c[1] > y) !== (c[3] > y) && x < ((c[2] - c[0]) * (y - c[1])) / (c[3] - c[1]) + c[0]) odd = !odd;
        d = Math.min(d, nearOnSeg(x, y, c).d);
      }
      if (odd && d > bd) { bd = d; best = [x, y]; }
    }
  }
  return best;
}

/** The points a component's `at` drop is tried at, in order. */
function dropPoints(segs) {
  const onStroke = [...segs].sort((a, b) => lenOf(b.c) - lenOf(a.c)).slice(0, 4).map((s) => midOf(s.c));
  if (mode === "stroke") return onStroke;
  const inner = interiorPoint(segs);
  return inner ? [inner, ...onStroke.slice(0, 2)] : onStroke;
}

/** Stage 2: keep each island drop that removes a mark the key does not back and costs the key nothing. */
function islandDrops(list, tr0, m0) {
  const walls = tr0.walls;
  const found = components(walls, 0.06 * px).map((idx) => {
    const segs = idx.map((i) => walls[i]);
    const samples = sample(segs.filter((s) => !s.door), 0.1 * px);
    const total = samples.reduce((n, s) => n + s.w, 0);
    judge(samples, refIx, tolPt);
    const off = samples.filter((s) => !s.ok).reduce((n, s) => n + s.w, 0);
    const inF = segs.filter((s) => inFence(midOf(s.c))).length / segs.length;
    return { segs, len: total, share: total ? off / total : 0, inF };
  }).filter((c) => c.len >= 0.15 * px && c.share >= 0.6 && c.inF >= 0.5 && c.len <= 40 * px).sort((a, b) => b.len - a.len);
  let cur = m0, tries = 0, kept = 0;
  for (const cand of found) {
    for (const at of dropPoints(cand.segs)) {
      tries++;
      const next = [...list, { k: { at: [r1(at[0]), r1(at[1])], drop: "island" }, why: "island" }];
      const tr = trace(next);
      if ((tr.digest.islandsDropped ?? 0) <= cur.islands) continue;
      const m = measure(tr);
      if (m.cov < cur.cov - EPS || m.tOnly > cur.tOnly + EPS) continue;
      list = next;
      cur = m;
      kept++;
      break;
    }
  }
  say(`  island drops: ${found.length} marks the key does not back, ${tries} points tried, ${kept} kept`);
  return { list, m: cur, marks: found.length };
}

/* ------------------------------------------------------------------ stage 3: doors */

/** Stage 3: a door line for each key door the trace has none of, a door drop for each traced door the key lacks. */
function doorStage(list, tr, m) {
  let cur = m;
  const lines = m.doorsUnmatchedKey.map((d) => ({ k: doorLineOf(d), why: "key door" }));
  let next = [...list, ...lines];
  let t = trace(next);
  cur = measure(t);
  const drops = [];
  for (const d of cur.doorsUnmatchedTrace) {
    const cand = [...next, { k: { at: d.mid.map(r1), drop: "door" }, why: "door drop" }];
    const tt = trace(cand);
    if ((tt.digest.doorsDropped ?? 0) <= cur.doorDrops) continue;
    const mm = measure(tt);
    if (mm.cov < cur.cov - EPS) continue;
    next = cand;
    cur = mm;
    drops.push(d.mid);
  }
  say(`  doors: ${lines.length} door lines, ${drops.length} of ${m.doorsUnmatchedTrace.length} unmatched traced doors dropped`);
  return { list: next, m: cur };
}

/* --------------------------------------------------------------- stage 4: key walls */

/** Douglas-Peucker over a polyline of `[x, y]`. */
function simplifyLine(pts, eps) {
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let md = -1, mi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (a[1] - pts[i][1]) - (a[0] - pts[i][0]) * (b[1] - a[1])) / L;
    if (d > md) { md = d; mi = i; }
  }
  return md > eps ? [...simplifyLine(pts.slice(0, mi + 1), eps).slice(0, -1), ...simplifyLine(pts.slice(mi), eps)] : [a, b];
}

/**
 * Stage 4: the runs of key wall farther than the tolerance from every traced wall, each padded a tenth of a
 * cell along its wall, chained where they meet and simplified. Returns chains of lines (each a list of `line`s),
 * and the pieces and cells skipped for their length.
 */
function keyOnlyChains(tr) {
  const trIx = indexSegs(tr.walls, px);
  const pieces = [];
  let skipped = 0, skippedLen = 0;
  for (const s of nonDoorKey) {
    const [a, b, c, d] = s.c;
    const L = lenOf(s.c);
    const n = Math.max(1, Math.ceil(L / (0.1 * px)));
    let run = null;
    const close = () => {
      if (!run) return;
      const len = (run[1] - run[0]) * L;
      if (len < minPiece) { skipped++; skippedLen += len; } else pieces.push({ s, t0: run[0], t1: run[1] });
      run = null;
    };
    for (let i = 0; i <= n; i++) {
      const t = i / n, x = a + (c - a) * t, y = b + (d - b) * t;
      const r = nearest(trIx, x, y);
      const miss = !r || r.d > tolPt;
      if (miss) run = run ? [run[0], t] : [t, t];
      else close();
    }
    close();
  }
  const lines = [];
  for (const { s, t0, t1 } of pieces) {
    const [a, b, c, d] = s.c;
    const L = lenOf(s.c) || 1, pad = (0.1 * px) / L;
    const u0 = Math.max(0, t0 - pad), u1 = Math.min(1, t1 + pad);
    if ((u1 - u0) * L < 0.1 * px) continue;
    lines.push([a + (c - a) * u0, b + (d - b) * u0, a + (c - a) * u1, b + (d - b) * u1]);
  }
  const join = 0.05 * px, eps = 0.08 * px, used = new Uint8Array(lines.length), chains = [];
  const dd = (u, v) => Math.hypot(u[0] - v[0], u[1] - v[1]);
  for (let i = 0; i < lines.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const pts = [[lines[i][0], lines[i][1]], [lines[i][2], lines[i][3]]];
    for (let grew = true; grew;) {
      grew = false;
      for (let j = 0; j < lines.length; j++) {
        if (used[j]) continue;
        const p = [lines[j][0], lines[j][1]], q = [lines[j][2], lines[j][3]], e = pts[pts.length - 1], f = pts[0];
        if (dd(e, p) <= join) pts.push(q);
        else if (dd(e, q) <= join) pts.push(p);
        else if (dd(f, q) <= join) pts.unshift(p);
        else if (dd(f, p) <= join) pts.unshift(q);
        else continue;
        used[j] = 1;
        grew = true;
      }
    }
    const p = simplifyLine(pts, eps), out = [];
    for (let i2 = 0; i2 + 1 < p.length; i2++) {
      const l = [p[i2][0], p[i2][1], p[i2 + 1][0], p[i2 + 1][1]].map(r1);
      if (lenOf(l) > 0 && inCrop([l[0], l[1]]) && inCrop([l[2], l[3]])) out.push({ line: l, is: "wall" });
    }
    if (out.length) chains.push({ lines: out, len: out.reduce((n, k) => n + lenOf(k.line), 0) });
  }
  return { chains: chains.sort((a, b) => b.len - a.len), skipped, skippedCells: cells(skippedLen) };
}

/** Stage 4: lay the chains longest first within the cap less `reserve` lines for the reach pass. */
function keyStage(list, tr, reserve) {
  const { chains, skipped, skippedCells } = keyOnlyChains(tr);
  const wanted = chains.reduce((n, c) => n + c.lines.length, 0);
  let next = [...list];
  let cut = 0, cutCells = 0;
  const seen = new Set(next.filter((c) => c.k.line).map((c) => c.k.line.join()));
  for (const ch of chains) {
    const fresh = ch.lines.filter((k) => !seen.has(k.line.join()));
    if (weight(next) + fresh.length > cap - reserve) { cut += fresh.length; cutCells += cells(ch.len); continue; }
    for (const k of fresh) { next.push({ k, why: "key wall" }); seen.add(k.line.join()); }
  }
  say(`  key walls: ${chains.length} chains, ${wanted} lines wanted, ${wanted - cut} laid; skipped ${skipped} runs under ${(minPiece / px).toFixed(2)} cell (${skippedCells.toFixed(1)} cells)${cut ? `; ${cut} lines (${cutCells.toFixed(1)} cells) over the cap, left out` : ""}`);
  return { list: next, wanted, cut, cutCells, skipped, skippedCells };
}

/* ----------------------------------------------------------------- stage 5: reach */

/**
 * The line that shuts a leak at its narrowest point: from the nearest wall point there along the ray through
 * the point to the first wall it meets, a little long at both ends. Null when no wall closes it within a cell.
 */
function gapLine(walls, at) {
  const ix = indexSegs(walls.filter((s) => s.door !== 1), px);
  const r = nearest(ix, at[0], at[1]);
  if (!r || r.d < 1e-6) return null;
  const u = [(at[0] - r.px) / r.d, (at[1] - r.py) / r.d];
  let hit = Infinity;
  for (const s of walls) {
    if (s.door === 1) continue;
    const [x1, y1, x2, y2] = s.c, ex = x2 - x1, ey = y2 - y1, den = u[0] * ey - u[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((x1 - r.px) * ey - (y1 - r.py) * ex) / den, w = ((x1 - r.px) * u[1] - (y1 - r.py) * u[0]) / den;
    if (t > 0.5 * r.d && t <= px && w >= 0 && w <= 1 && t < hit) hit = t;
  }
  if (!Number.isFinite(hit)) return null;
  const ext = 0.05 * px;
  return [r.px - u[0] * ext, r.py - u[1] * ext, r.px + u[0] * (hit + ext), r.py + u[1] * (hit + ext)].map(r1);
}

/** Stage 5: close leaks to the border one line at a time; a line stays when the contacts fall or its leak's narrowest point is no longer one. */
function reachStage(list, tr, m) {
  let cur = m, t = tr, kept = 0, tried = 0;
  const failed = new Set();
  const leaksOf = (walls) => {
    const r = reachOf(walls, crop, px, places, [], { fence: keyPoly });
    return r.comps.filter((c) => c.border && c.places.length).flatMap((c) => c.leaks).filter((l) => l.narrows.length);
  };
  let leaks = leaksOf(t.walls);
  for (let guard = 0; guard < 80; guard++) {
    const leak = leaks.find((l) => l.narrows[0].gap <= gapMax && !failed.has(l.narrows[0].at.map(Math.round).join()));
    if (!leak) break;
    const at = leak.narrows[0].at, key = at.map(Math.round).join();
    const line = gapLine(t.walls, at);
    if (!line || list.some((c) => c.k.line?.join() === line.join()) || weight(list) + 1 > cap) { failed.add(key); continue; }
    tried++;
    const next = [...list, { k: { line, is: "wall" }, why: "reach" }];
    const tt = trace(next);
    const mm = measure(tt);
    const after = leaksOf(tt.walls);
    const shut = !after.some((l) => Math.hypot(l.narrows[0].at[0] - at[0], l.narrows[0].at[1] - at[1]) < 0.6 * px);
    if ((mm.contacts < cur.contacts || shut) && mm.cov >= cur.cov - EPS) { list = next; t = tt; cur = mm; leaks = after; kept++; } else failed.add(key);
  }
  say(`  reach: ${tried} gap lines tried, ${kept} kept; border contacts ${m.contacts} -> ${cur.contacts}`);
  return { list, tr: t, m: cur, tried, kept, failed: failed.size };
}

/**
 * The openings through which spaces reach the border: the border nodes of a space joined where they touch.
 * `{box, width, at}` per run of more than two nodes, widest first; `width` is the run's extent in cells.
 */
function openingsOf(r) {
  const step = REACH_STEP * px, out = [];
  for (const c of r.comps.filter((q) => q.border && q.places.length)) {
    const pts = c.contacts.flatMap((g) => g.members);
    const parent = pts.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) if (Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]) <= 1.5 * step) parent[find(i)] = find(j);
    const groups = new Map();
    pts.forEach((q, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(q); });
    for (const g of groups.values()) {
      if (g.length < 3) continue;
      const xs = g.map((q) => q[0]), ys = g.map((q) => q[1]);
      const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      out.push({ box, width: Math.hypot(box[2] - box[0], box[3] - box[1]) / px, at: [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2] });
    }
  }
  return out.sort((x, y) => y.width - x.width);
}

/* ---------------------------------------------------------------- stage 6: ablation */

/** Stage 6: leave each generated correction out in turn; it stays out when nothing the guard counts is worse. */
function ablate(list, m) {
  let cur = m, out = [...list], dropped = 0;
  const by = {};
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].why === "mouth" || out[i].why === "reach") continue;
    const trial = out.filter((_, j) => j !== i);
    const mm = measure(trace(trial));
    if (noWorse(mm, cur)) { by[out[i].why] = (by[out[i].why] ?? 0) + 1; out = trial; cur = mm; dropped++; }
  }
  say(`  ablation: ${dropped} of ${list.filter((c) => c.why !== "mouth" && c.why !== "reach").length} candidates left out (${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(", ") || "none"})`);
  return { list: out, m: cur, dropped };
}

/* -------------------------------------------------------------------- the run */

const t0 = Date.now();
const rawTr = S.traceAt(mode, thr, []);
const rawM = measure(rawTr);
say(`${rowId} ${mode} ${thr}  lattice ${lattice.cols}x${lattice.rows}  budget ${budget}  cap ${cap}  key ${keyWalls.length} walls, ${keyDoors.length} doors; ${mouths.length} mouth lines; places ${places.length}`);
const stages = [];
stages.push(snap("raw trace", [], rawTr, rawM));

let list = [...mouths];
let tr = trace(list), m = measure(tr);
stages.push(snap("mouths", list, tr, m));

const isl = islandDrops(list, tr, m);
list = isl.list; m = isl.m; tr = trace(list);
stages.push(snap("island drops", list, tr, m));

const dr = doorStage(list, tr, m);
list = dr.list; tr = trace(list); m = measure(tr);
stages.push(snap("doors", list, tr, m));

const RESERVE = 12;
const ks = keyStage(list, tr, RESERVE);
list = ks.list; tr = trace(list); m = measure(tr);
stages.push(snap("key walls", list, tr, m));

const rs = reachStage(list, tr, m);
list = rs.list; tr = rs.tr; m = rs.m;
stages.push(snap("reach", list, tr, m));

let ab = null;
if (o.ablate !== "off") {
  ab = ablate(list, m);
  list = ab.list; tr = trace(list); m = measure(tr);
  stages.push(snap("ablation", list, tr, m));
}

/* ---------------------------------------------------------------- the report */

const finalKs = strip(list);
const problems = wallsProblems({ ...baseExt.walls, mode, threshold: thr, corrections: finalKs }, baseExt);
const per = perimeter({ scene: { walls: { corrections: finalKs } } }, tr.walls, keyPoly);
const byKind = Object.entries(per.byKind).map(([k, v]) => `${k} ${cells(v).toFixed(1)}`).join(", ");
const share = per.line / per.total, shareIn = per.line / (per.totalIn ?? per.total);
const band = (v) => (v <= 0.1 ? "at or under 10%" : v <= 0.2 ? "10 to 20%" : "OVER 20%");
say("");
say(`== ${rowId}: ${finalKs.length} corrections (${finalKs.filter((k) => k.at).length} at, ${finalKs.filter((k) => k.line).length} line, ${finalKs.filter((k) => k.is === "wall" && k.line).length} wall) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
say(`weight ${weight(list)} of budget ${budget} and cap ${cap}${weight(list) > budget ? " (OVER the budget)" : ""}; wallsProblems: ${problems.join("; ") || "accepted"}`);
if (ks.cut) say(`NEEDS MORE THAN THE CAP: ${ks.cut} key-wall lines (${ks.cutCells.toFixed(1)} cells) were left out to stay within it, so the wanted list weighs ${weight(list) + ks.cut}; the figures below are for the list emitted`);
say(`perimeter share: ${cells(per.line).toFixed(1)} cells of line and rock-paint corrections (${byKind}) of ${cells(per.total).toFixed(1)} cells of wall traced = ${(100 * share).toFixed(1)}% (${band(share)}); of ${cells(per.totalIn ?? per.total).toFixed(1)} inside the fence = ${(100 * shareIn).toFixed(1)}% (${band(shareIn)})`);
say(`cells touched: ${touchedCells(list)} of ${lattice.cols * lattice.rows} lattice cells (${(100 * touchedCells(list) / (lattice.cols * lattice.rows)).toFixed(1)}%), by at drops and lines`);
say(`key covered: ${m.cov.toFixed(1)} of ${m.covTotal.toFixed(1)} cells (raw ${rawM.cov.toFixed(1)}); doors matched ${m.doors} of ${m.doorsKey} (raw ${rawM.doors}); trace-only wall inside the fence ${m.tOnly.toFixed(1)} cells (raw ${rawM.tOnly.toFixed(1)})`);
say(`inside floors: ${m.lostCells.toFixed(1)} cells of traced wall the key does not back lie in the key's floor (raw ${rawM.lostCells.toFixed(1)}); the floor is the flood of key walls and mouth lines from the places`);
for (const c of floorKey.comps.filter((q) => q.border)) {
  say(`  the floor flood LEAKS at ${c.contacts.length} border contacts (${c.places.length} places): ${c.leaks.slice(0, 6).map((l) => `${l.narrows[0] ? `${l.narrows[0].gap.toFixed(1)} pt at (${l.narrows[0].at.map((v) => v.toFixed(0))})` : "open"} to ${l.to[0]}`).join("; ") || "-"}; the inside-floor figure is an upper bound`);
}
if (!floorKey.comps.some((q) => q.border)) say("  the floor flood closes: no place of it reaches the border");
{
  const kept = m.tOnlySamples.filter((s) => !inFloor(floorKey.f, floorLabels, s.x, s.y)).map((s) => ({ c: s.c, door: 0 }));
  const floor2 = reachOf([...refSegs, ...kept], crop, px, places, [], { leaks: false, fence: keyPoly });
  const reached = floor2.comps.filter((c) => c.border);
  say(`  with the traced wall that is not inside floors added to the flood, ${reached.length ? `it reaches the border at ${reached.reduce((n, c) => n + c.contacts.length, 0)} contacts (${reached.reduce((n, c) => n + c.places.length, 0)} places)` : "it closes"}`);
}
const reachFinal = reachOf(tr.walls, crop, px, places, [], { fence: keyPoly });
say(`reach of the traced walls with the corrections: ${reachFinal.comps.length} free spaces among ${places.length} places; ${reachFinal.comps.filter((c) => c.border).length ? `BORDER REACHED at ${reachFinal.comps.reduce((n, c) => n + c.contacts.length, 0)} contacts by ${reachFinal.comps.filter((c) => c.border).reduce((n, c) => n + c.places.length, 0)} places` : "border closed"} (border = crop edge and fence edge, flood step ${REACH_STEP} cell)`);

say("");
say("cases the tool cannot decide:");
let n = 0;
const boxOf = (x, y, r = 0.7 * px) => `[${[x - r, y - r, x + r, y + r].map((v) => v.toFixed(0))}]`;
const breaks = reachFinal.comps.filter((c) => c.border).flatMap((c) => c.leaks).filter((l) => l.narrows[0] && l.narrows[0].gap <= gapMax);
for (const l of breaks.slice(0, 12)) say(`  ${++n}. break of ${l.narrows[0].gap.toFixed(1)} pt to ${l.to[0]} that a line across it did not shut: box ${boxOf(...l.narrows[0].at)}`);
const openings = openingsOf(reachFinal);
for (const run of openings.slice(0, 12)) say(`  ${++n}. opening to the border, about ${run.width.toFixed(1)} cells across, box [${run.box.map((v) => v.toFixed(0))}]: needs a hand mouth line`);
if (openings.length > 12) say(`  ... ${openings.length - 12} more openings to the border`);
const rest = [...cluster(m.lost, 0.2 * px)].map((g) => ({ len: g.reduce((a, s) => a + s.w, 0) / px, xs: g.map((s) => s.x), ys: g.map((s) => s.y) })).sort((a, b) => b.len - a.len);
for (const g of rest.slice(0, 12)) say(`  ${++n}. ${g.len.toFixed(1)} cells of traced wall inside a floor, no drop reaches it (fused to a stroke network): box [${[Math.min(...g.xs), Math.min(...g.ys), Math.max(...g.xs), Math.max(...g.ys)].map((v) => v.toFixed(0))}]`);
if (rest.length > 12) say(`  ... ${rest.length - 12} smaller stretches of inside-floor wall not listed (${rest.slice(12).reduce((a, g) => a + g.len, 0).toFixed(1)} cells)`);
for (const d of m.doorsUnmatchedKey) say(`  ${++n}. key door with no traced door within tolerance after the lines: box ${boxOf(...d.mid)}`);
for (const d of m.doorsUnmatchedTrace.slice(0, 8)) say(`  ${++n}. traced door the key lacks and no drop removed: box ${boxOf(...d.mid)}`);
if (n === 0) say("  none");

const outJson = JSON.stringify(finalKs, null, 0).replace(/\},\{/g, "},\n{");
if (o.out) {
  fs.writeFileSync(path.join(o.out, `${rowId}-seeds.json`), `${outJson}\n`);
  fs.writeFileSync(path.join(o.out, `${rowId}-seeds-report.txt`), `${log.join("\n")}\n`);
} else process.stdout.write(`${outJson}\n`);
process.exit(0);
