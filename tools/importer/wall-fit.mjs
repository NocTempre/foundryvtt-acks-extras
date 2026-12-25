/**
 * DEV-ONLY: find a scene row's wall recipe offline, against a local answer key, so the row ships
 * a few settings and clues and the importer reads the plan at import.
 *
 * A recipe is the row's `walls` block: a mode, a threshold, the page's `paper`, a few shift
 * `regions` (a box where the paper, the ink, the close or the threshold is set apart) and a few
 * tags (a `fill` point for each floor kept, a door or secret `line` across a drawn door). The
 * search renders the crop once (headless Edge or Chromium, as the Foundry page does) and judges every
 * candidate by `judgeRecipe`: first the reach of the row's places with every door, plain and
 * secret, open (the target is every place in one space and none at the crop's border; a
 * `--groups` file of place-id lists names the groups meant to be apart, and the places it leaves
 * out stay one space together), then the doors matched less the extra ones, then how much of the
 * key the page actually draws the trace covers (a key stretch with no ink within 0.15 cell is set aside and
 * reported), less the wall that stands inside one space, then, where the owner's hand traces are
 * loaded, how closely the walls follow them. It sweeps mode, threshold and paper and keeps the
 * best of the settings whose cover, less the wall inside one space, is at least half the best's
 * (a trace of next to nothing joins every place in one space); adds one fill point for each floor the places hold when that
 * drops wall outside the fence and loses nothing; proposes a shift region around each stretch of the key the trace lacks
 * and around each narrowest point where a place's floor leaks out of the fence (the setting
 * tried there is the paper off, the ink at the key line's own tone, the close cut or widened, a
 * threshold step), keeping the one that raises the score without wall inside a floor; adds a
 * door or secret `line` across each key door the trace lacks that the page draws; drops each island
 * the walls close off that lies wholly outside the fence (an `at` point with `drop: "island"`, kept
 * only when it takes effect and leaves less wall outside); then drops
 * every region, region setting and tag in turn whose loss leaves the score unchanged, until a
 * pass drops nothing (a drop that leaves more wall outside the fence is kept as a tag the recipe needs). A stretch of the key with no ink under it is reported, never chased. The
 * hand traces only score a candidate: no point of one is read into a recipe. The key's own reach is
 * printed for information and scores nothing, and the islands inside a place's floor are listed with
 * their page points for review, never dropped (a pillar is real, a floor symbol is not).
 *
 * Usage:
 *   node tools/importer/wall-fit.mjs --row row.json --key key.json --affine sx,sy,tx,ty
 *     [--fence poly.json] [--doors doors.json] [--traces a.json,b.json] [--book-pdf file]
 *     [--start bare|row] [--modes hatch,contour,stroke] [--thresholds 60..210:15]
 *     [--regions n] [--tol cells] [--eliminate off] [--groups groups.json] --out dir [--png picture.png]
 * `--start row` judges the row's own recipe and only drops from it; `--start bare` (the default)
 * starts from a mode and a threshold alone. `--groups` is a local JSON array of place-id arrays,
 * each a group meant to be a space of its own; `--tol` is the distance in cells within which a trace
 * and a key wall back each other (0.25 by default); `--eliminate off` skips the dropping pass, to
 * judge a hand-edited recipe quickly. The report, the recipe (`fit-<row>.json`), the
 * two-panel picture (the traced map beside the numbered recipe) and a crop of each stretch that
 * remains go to `--out`, which must lie outside this repo. The report states each recipe's area:
 * the share of the map its shift regions cover.
 *
 * IP posture, as `wall-compare.mjs`: a diagnostic for the authoring agent, never shipped. The
 * pictures draw the Judge's page and the key is the owner's local reference, so neither they nor
 * the key enter a repo. The recipe that results carries settings and tags, never traced geometry.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { dropPoint, enclosedSpaces } from "./wall-islands.mjs";
import {
  closedReach, cluster, expand, formCounts, inPoly, inkNear, judgeRecipe, loadTraces, mapPlaces, openRow, parseArgs, pct, rank, reachOf, refuseRepoOut, regionShare, shortId, weightOf,
} from "./wall-key-lib.mjs";

const o = parseArgs(process.argv.slice(2));
if (!o.row || !o.key || !o.affine || !o.out) throw new Error("usage: --row <file> --key <file> --affine sx,sy,tx,ty --out <dir> [--fence f] [--doors f] [--traces a,b] [--start bare|row]");
refuseRepoOut(o.out);
fs.mkdirSync(o.out, { recursive: true });
const log = (s) => process.stderr.write(`${s}\n`);
const t0 = Date.now();
const lap = () => `${((Date.now() - t0) / 1000).toFixed(0)}s`;

const ctx = await openRow({ ...o, "key-affine": o.affine, "key-poly": o.fence, "key-doors": o.doors });
if (o.traces) ctx.traces = loadTraces(o.traces.split(","));
if (o.tol) ctx.tol = Number(o.tol);
if (o.groups) ctx.groups = JSON.parse(fs.readFileSync(o.groups, "utf8"));
/** @type {{px: number, crop: {x: number, y: number, w: number, h: number}, baseExt: typeof ctx.baseExt, keyPoly: number[][] | null}} */
const { px, crop, baseExt, keyPoly } = ctx;
const places = mapPlaces(baseExt.places);
const FILL_MODES = ["contour", "hatch"];
const MAX_REGIONS = Number(o.regions ?? 8);
const rowWalls = baseExt.walls ?? {};

/**
 * The stated clues of a recipe: its walls block with the geometry-free parts only.
 * @type {(w: Recipe) => Recipe}
 */
const clean = (w) => JSON.parse(JSON.stringify(w));

/** @typedef {{mode: string, threshold: number, paper?: number, regions?: {within: number[], paper?: number, ink?: number, close?: number, threshold?: number}[], corrections?: {at?: number[], line?: number[], along?: number[], fill?: string, drop?: string, is?: string}[]}} Recipe */
/** @typedef {ReturnType<typeof judgeRecipe> & {walls: Recipe, outside: number}} Tried a judgment, the recipe it is of and the cells of wall outside the fence */

/** How much more wall inside one space, in cells, still counts as no more. */
const INSIDE_SLACK = 0.5;

/** The least of an island worth a drop, in square cells, and worth a reviewer's look. */
const ISLAND_DROP = 0.05;
const ISLAND_SHOW = 0.1;

/**
 * A judgment of a recipe, or null when the importer refuses it.
 * @param {Recipe} walls
 * @returns {Tried | null}
 */
function evalWalls(walls) {
  try {
    const j = judgeRecipe(ctx, walls);
    const outside = keyPoly ? j.traced.walls.filter((s) => !inPoly((s.c[0] + s.c[2]) / 2, (s.c[1] + s.c[3]) / 2, keyPoly)).reduce((n, s) => n + Math.hypot(s.c[2] - s.c[0], s.c[3] - s.c[1]), 0) / px : 0;
    return { ...j, walls, outside };
  } catch (err) {
    return null;
  }
}
/** @type {(j: Tried) => string} */
const scoreText = (j) => `closed ${j.score.closed} (${j.open.groups.length} space(s), ${j.open.border.length} at the border), doors ${j.score.doors} (${j.doorsMatched} matched, ${j.doorsExtra} extra), cover ${j.coverPct.toFixed(1)}% less ${j.penalty.toFixed(1)}% interior${j.agree === null ? "" : `, hand traces ${j.agree.toFixed(1)}`}, clues ${j.score.clues}, wall outside the fence ${j.outside.toFixed(1)} cells`;
/**
 * Whether `a` beats `b` on the score and leaves no more wall inside a floor than half a cell beyond `b`'s.
 * @type {(a: Tried | null, b: Tried) => boolean}
 */
const improves = (a, b) => a !== null && rank(a, b) > 0 && a.interior <= b.interior + INSIDE_SLACK;

/* ------------------------------------------------------------------- sweep */

/** @type {Tried} */
let cur;
if (o.start === "row") {
  const own = evalWalls(clean(rowWalls));
  if (!own) throw new Error("the row's own recipe is refused by the importer");
  cur = own;
  log(`row's recipe: ${scoreText(cur)}`);
} else {
  const modes = (o.modes ?? "hatch,contour,stroke").split(",");
  const thrs = expand(o.thresholds ?? "60..210:15", true);
  const papers = [undefined, 240, 248, 252, 254];
  const bare = (mode, threshold, paper) => {
    const w = { mode, threshold };
    if (paper !== undefined) w.paper = paper;
    if (mode === rowWalls.mode) for (const k of ["opening", "partitions", "built", "floor"]) if (rowWalls[k] !== undefined) w[k] = rowWalls[k];
    return w;
  };
  const tried = [];
  const consider = (w) => {
    const j = evalWalls(w);
    if (j) tried.push({ w, score: j.score, cover: j.coverPct - j.penalty });
  };
  // A trace of next to nothing agrees with a key that joins every place, and a trace of hatching agrees
  // with one that parts them, so a setting whose cover (less its wall inside one space) is under half the
  // best setting's is no base for a recipe, whatever its reach says.
  const pick = () => {
    const most = Math.max(...tried.map((t) => t.cover));
    return tried.filter((t) => t.cover >= 0.5 * most).sort((a, c) => rank({ score: c.score }, { score: a.score }, { clues: true }))[0];
  };
  for (const mode of modes) for (const threshold of thrs) for (const paper of FILL_MODES.includes(mode) ? papers : [undefined]) consider(bare(mode, threshold, paper));
  let base = pick();
  log(`sweep ${tried.length} settings (${lap()}): best ${base.w.mode} ${base.w.threshold} paper ${base.w.paper ?? "-"}`);
  const b = base.w;
  for (const dt of [-10, -5, 5, 10]) for (const paper of FILL_MODES.includes(b.mode) ? [undefined, 240, 244, 248, 252, 254] : [undefined]) if (b.threshold + dt > 0) consider(bare(b.mode, b.threshold + dt, paper));
  base = pick();
  cur = evalWalls(base.w);
  log(`refined (${lap()}): ${cur.walls.mode} ${cur.walls.threshold} paper ${cur.walls.paper ?? "-"}: ${scoreText(cur)}`);
  const most = Math.max(...tried.map((t) => t.cover));
  const sweepTable = tried.filter((t) => t.cover >= 0.5 * most).sort((a, c) => rank({ score: c.score }, { score: a.score })).slice(0, 12).map((t) => `${t.w.mode} ${t.w.threshold} paper ${t.w.paper ?? "-"}: closed ${t.score.closed} doors ${t.score.doors} cover ${t.score.cover} (net cover ${t.cover.toFixed(0)}%)`);
  log(`top of the sweep among settings that draw a map:\n  ${sweepTable.join("\n  ")}`);

  /* -------------------------------------------------------------- proposals */
  if (FILL_MODES.includes(cur.walls.mode)) {
    // One fill point for each floor a place stands on: the first place of each space the walls part with every door shut.
    const groups = closedReach(cur.traced.walls.map((w) => ({ ...w, door: 0 })), crop, px, baseExt.places);
    const at = groups.map((g) => places.find((p) => p.id === g[0])?.at).filter(Boolean).map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
    const filled = { ...clean(cur.walls), corrections: [...(cur.walls.corrections ?? []), ...at.map((p) => ({ at: p, fill: "floor" }))] };
    const j = evalWalls(filled);
    if (j && rank(j, cur) >= 0 && j.interior <= cur.interior + INSIDE_SLACK && j.outside < cur.outside - 1) {
      log(`fill at ${at.length} floor(s): wall outside the fence ${cur.outside.toFixed(1)} -> ${j.outside.toFixed(1)} cells (${lap()})`);
      cur = j;
    } else log(`fill at ${at.length} floor(s) kept out: ${j ? `outside ${j.outside.toFixed(1)} vs ${cur.outside.toFixed(1)}, closed ${j.score.closed} vs ${cur.score.closed}` : "refused"}`);
  }
  for (let round = 1; round <= MAX_REGIONS && FILL_MODES.includes(cur.walls.mode) && (cur.walls.regions ?? []).length < MAX_REGIONS; round++) {
    const boxes = proposalBoxes(cur);
    let best = null;
    const w0 = cur.walls;
    for (const { box, tone, why } of boxes) {
      for (const set of settingsFor(w0, tone)) {
        const w = { ...clean(w0), regions: [...(w0.regions ?? []), { within: box, ...set }] };
        const j = evalWalls(w);
        if (improves(j, cur) && (!best || rank(j, best.j) > 0)) best = { j, box, set, why };
      }
    }
    if (!best) { log(`regions: no proposal raised the score in round ${round} (${boxes.length} boxes, ${lap()})`); break; }
    log(`region ${(best.j.walls.regions ?? []).length} ${JSON.stringify(best.box)} ${JSON.stringify(best.set)} for ${best.why}: ${scoreText(best.j)} (${lap()})`);
    cur = best.j;
  }
  // A door or secret line across each key door the trace lacks that the page draws.
  for (let again = true; again;) {
    again = false;
    for (const d of cur.r.doors.unmatchedKey) {
      if (inkNear(ctx.images[0], crop, ctx.scale, d.mid[0], d.mid[1], 0.15 * px) >= 240) continue;
      const half = 0.5 * px, [mx, my] = d.mid.map((v) => Math.round(v * 10) / 10);
      const horizontal = d.c ? Math.abs(d.c[2] - d.c[0]) >= Math.abs(d.c[3] - d.c[1]) : null;
      const lines = [];
      if (horizontal !== false) lines.push([mx - half, my, mx + half, my]);
      if (horizontal !== true) lines.push([mx, my - half, mx, my + half]);
      const is = d.door === 2 ? "secret" : "door";
      let best = null;
      for (const line of lines) {
        const j = evalWalls({ ...clean(cur.walls), corrections: [...(cur.walls.corrections ?? []), { line: line.map((v) => Math.round(v * 10) / 10), is }] });
        if (improves(j, cur) && (!best || rank(j, best) > 0)) best = j;
      }
      if (best) { cur = best; again = true; log(`${is} line at ${mx},${my}: ${scoreText(cur)} (${lap()})`); break; }
    }
  }
  // An island the walls close off that lies wholly outside the fence leaves wall outside the map: drop it where that takes effect.
  if (keyPoly) {
    for (const q of enclosedSpaces(cur.traced.walls, { crop, px, places: baseExt.places, fence: keyPoly }).filter((e) => e.inside === 0 && e.area >= ISLAND_DROP)) {
      const at = dropPoint(cur.traced.walls, cur.walls.mode, q);
      if (!at) continue;
      const j = evalWalls({ ...clean(cur.walls), corrections: [...(cur.walls.corrections ?? []), { at, drop: "island" }] });
      const took = j && j.traced.digest.islandsDropped > (cur.traced.digest.islandsDropped ?? 0);
      const point = at.join(",");
      if (took && rank(j, cur) >= 0 && j.interior <= cur.interior + INSIDE_SLACK && j.outside < cur.outside - INSIDE_SLACK) {
        log(`island drop at ${point}: wall outside the fence ${cur.outside.toFixed(1)} -> ${j.outside.toFixed(1)} cells (${lap()})`);
        cur = j;
      } else log(`island outside the fence at ${point} (${q.area.toFixed(2)} cell2) not dropped: ${j ? `${took ? "took effect" : "no effect"}, outside ${j.outside.toFixed(1)} vs ${cur.outside.toFixed(1)}` : "refused"}`);
    }
  }
}

/** The boxes to try a shift in: the key's lacking stretches that the page draws, and where a place's floor leaves the fence. */
function proposalBoxes(j) {
  const out = [];
  const lacking = j.r.kSamples.filter((s) => !s.ok && s.bin !== "blank");
  for (const g of cluster(lacking, 0.8 * px).sort((a, b) => b.reduce((n, s) => n + s.w, 0) - a.reduce((n, s) => n + s.w, 0)).slice(0, 10)) {
    const len = g.reduce((n, s) => n + s.w, 0) / px;
    if (len < 1) continue;
    const xs = g.map((s) => s.x), ys = g.map((s) => s.y), pad = 0.5 * px;
    const grays = g.map((s) => inkNear(ctx.images[0], crop, ctx.scale, s.x, s.y, 0.06 * px)).sort((a, b) => a - b);
    out.push({ box: boxOf(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad), tone: grays[grays.length >> 1], why: `${len.toFixed(1)} cells of key lacking` });
  }
  if (keyPoly) {
    const reach = reachOf(j.traced.walls.filter((w) => !w.door), crop, px, places, [], { fence: keyPoly });
    for (const q of reach.comps.filter((c) => c.border)) {
      for (const l of q.leaks.slice(0, 3)) {
        const n = l.narrows[0];
        if (!n) continue;
        out.push({ box: boxOf(n.at[0] - 0.75 * px, n.at[1] - 0.75 * px, n.at[0] + 0.75 * px, n.at[1] + 0.75 * px), tone: inkNear(ctx.images[0], crop, ctx.scale, n.at[0], n.at[1], 0.3 * px), why: `a leak of ${n.gap.toFixed(1)} pt at ${n.at.map((v) => v.toFixed(0)).join(",")}` });
      }
    }
  }
  return out;
}

/** A region box in page points rounded to a tenth and held inside the crop. */
function boxOf(x0, y0, x1, y1) {
  const r = (v) => Math.round(v * 10) / 10;
  return [Math.max(crop.x, r(x0)), Math.max(crop.y, r(y0)), Math.min(crop.x + crop.w, r(x1)), Math.min(crop.y + crop.h, r(y1))];
}

/** The settings a region may take: the paper off, the ink at the key line's tone, the close cut or widened, a threshold step. */
function settingsFor(w, tone) {
  const ink = Math.min(255, Math.max(1, Math.round(tone) + 15));
  const t = w.threshold;
  return [
    { paper: 256 }, { paper: 256, close: 0 }, { close: 0 }, { close: 0.05 }, { close: 0.12 }, { ink }, { paper: 256, ink }, { paper: 256, ink, close: 0 },
    ...[-30, -15, 15, 30].filter((d) => t + d >= 1 && t + d <= 255).map((d) => ({ threshold: t + d })),
  ];
}

/* ------------------------------------------------------------- elimination */

/** Every way to drop one thing from a recipe: a tag, a region, one setting of a region. */
function drops(w) {
  const out = [];
  (w.corrections ?? []).forEach((k, i) => out.push({ what: `tag ${i + 1}`, walls: { ...clean(w), corrections: w.corrections.filter((_, j) => j !== i) } }));
  (w.regions ?? []).forEach((r, i) => {
    out.push({ what: `region ${i + 1}`, walls: { ...clean(w), regions: w.regions.filter((_, j) => j !== i) } });
    for (const key of Object.keys(r).filter((k) => k !== "within")) {
      if (Object.keys(r).length <= 2) continue;
      const { [key]: _, ...rest } = r;
      out.push({ what: `region ${i + 1} without ${key}`, walls: { ...clean(w), regions: w.regions.map((x, j) => (j === i ? rest : x)) } });
    }
  });
  if (w.paper !== undefined) { const { paper: _, ...rest } = clean(w); out.push({ what: "the global paper", walls: rest }); }
  return out;
}
const dropped = [];
for (let again = o.eliminate !== "off"; again;) {
  again = false;
  for (const d of drops(cur.walls)) {
    const w = d.walls;
    if (w.regions && !w.regions.length) delete w.regions;
    const j = evalWalls(w);
    if (j && rank(j, cur) >= 0 && j.interior <= cur.interior + INSIDE_SLACK && j.outside <= cur.outside + 0.5) { dropped.push(d.what); cur = j; again = true; break; }
  }
}
log(`elimination dropped ${dropped.length}: ${dropped.join("; ") || "nothing"} (${lap()})`);

/* ------------------------------------------------------------------ report */

const stem = ctx.rowId.replace(/[^\w.-]/g, "_");
const recipe = clean(cur.walls);
fs.writeFileSync(path.join(o.out, `fit-${stem}.json`), JSON.stringify(recipe, null, 1));
const share = regionShare(recipe.regions, crop, keyPoly);
const lacking = cluster(cur.r.kSamples.filter((s) => !s.ok && s.bin !== "blank"), 0.8 * px).map((g) => ({ cells: g.reduce((n, s) => n + s.w, 0) / px, g })).filter((c) => c.cells >= 0.5).sort((a, b) => b.cells - a.cells);
/** @type {(groups: string[][]) => string} */
const names = (groups) => groups.map((g) => g.map(shortId).join("+")).join(" | ");
const fenceReach = keyPoly ? (() => {
  const r = reachOf(cur.traced.walls.filter((w) => !w.door), crop, px, places, [], { fence: keyPoly });
  return { border: r.comps.filter((c) => c.border).flatMap((c) => c.places).sort((a, b) => a.localeCompare(b)), leaks: r.comps.filter((c) => c.border).flatMap((c) => c.leaks.slice(0, 3).map((l) => `${c.places.map(shortId).join("+")} narrows to ${l.narrows[0] ? `${l.narrows[0].gap.toFixed(1)} pt at ${l.narrows[0].at.map((v) => v.toFixed(0)).join(",")}` : "open"} then reaches ${l.to[0]}`)) };
})() : null;
const islands = enclosedSpaces(cur.traced.walls, { crop, px, places: baseExt.places, fence: keyPoly });
const reviewIslands = islands.filter((q) => q.inside > 0 && q.inPlace && q.area >= ISLAND_SHOW);
const lines = [
  `${ctx.rowId}  ${ctx.edge}  crop ${crop.w.toFixed(0)}x${crop.h.toFixed(0)}  cell ${px.toFixed(2)}  key ${ctx.keyWalls.length} walls`,
  `recipe: ${recipe.mode} ${recipe.threshold}, paper ${recipe.paper ?? "-"}, ${(recipe.regions ?? []).length} shift region(s), ${(recipe.corrections ?? []).length} tag(s) ${JSON.stringify(formCounts(recipe.corrections))}; weight ${weightOf(recipe.corrections)} of budget ${ctx.budget}, cap ${ctx.cap}`,
  `area: shift regions cover ${(100 * share.share).toFixed(1)}% of ${share.of} (${share.shifted} of ${share.map} pt2)`,
  `score: ${scoreText(cur)}`,
  `reach with every door open: ${names(cur.open.groups)}; at the crop border: ${cur.open.border.map(shortId).join(" ") || "none"}${fenceReach ? `; at the fence: ${fenceReach.border.map(shortId).join(" ") || "none"}` : ""}; target ${names(ctx.target)}; score ${cur.score.closed}`,
  `key's reach with the crop shut (information only): ${names(ctx.keyClosed)}; the trace's, crop shut: ${names(cur.shut)}; ${cur.keyPairs} place pairs differ`,
  `key on the page: ${cur.coverPct.toFixed(1)}% of ${cur.onPage.toFixed(1)} cells covered; the key lacking by ink under it: dark ${cur.bins.lacking.dark.toFixed(1)}, mid ${cur.bins.lacking.mid.toFixed(1)}, faint ${cur.bins.lacking.faint.toFixed(1)} cells; ${cur.bins.all.blank.toFixed(1)} cells of key have no ink under them and are not chased`,
  `wall inside one space ${cur.interior.toFixed(1)} cells; wall outside the fence ${cur.outside.toFixed(1)} cells; trace backed by key ${cur.r.tIn ? pct(cur.r.tIn.covered, cur.r.tIn.total) : "-"}`,
  cur.per ? `hand traces (recall/precision): ${Object.entries(cur.per).map(([id, v]) => `${id} ${(100 * v.recall).toFixed(0)}/${(100 * v.precision).toFixed(0)}`).join(" ")}` : "hand traces: none loaded",
  `${lacking.length} stretches of the on-page key still lacking (>= 0.5 cell): ${lacking.slice(0, 12).map((c) => `${c.cells.toFixed(1)}@${Math.round(c.g[0].x)},${Math.round(c.g[0].y)}`).join(" ")}`,
  ...(fenceReach?.leaks.length ? [`leaks to the fence: ${fenceReach.leaks.join("; ")}`] : []),
  `islands inside a place's floor, for review (never dropped; a pillar is real, a floor symbol is not): ${reviewIslands.length ? reviewIslands.map((q) => `${q.area.toFixed(2)} cell2 at ${q.at.map((v) => v.toFixed(1)).join(",")}`).join("; ") : "none"}`,
  `islands inside the fence in no place's floor: ${islands.filter((q) => q.inside > 0 && !q.inPlace).length}; wholly outside the fence: ${islands.filter((q) => q.inside === 0).length}`,
  `elapsed ${lap()}`,
];
fs.writeFileSync(path.join(o.out, `fit-${stem}-report.txt`), lines.join("\n"));
process.stdout.write(`${lines.join("\n")}\nrecipe ${JSON.stringify(recipe)}\n`);

/* ---------------------------------------------------------------- pictures */

const { createCanvas, loadImage } = createRequire(import.meta.url)("@napi-rs/canvas");

/** The radius of a place's dot and the gap to its name, in pixels. */
const DOT = 3;

/**
 * The row's places as named dots.
 * @param {import("@napi-rs/canvas").SKRSContext2D} k
 * @param {(x: number, y: number) => number[]} P page points to pixels
 */
function markPlaces(k, P) {
  k.font = "10px sans-serif";
  k.fillStyle = "#e07000";
  for (const { id, at } of places) {
    const [a, b] = P(Number(at[0]), Number(at[1])).map(Number);
    k.beginPath();
    k.arc(Number(a), Number(b), DOT, 0, 2 * Math.PI);
    k.fill();
    k.fillText(shortId(id), Number(a) + DOT, Number(b) - DOT);
  }
}

/**
 * The gray crop (or a part of it) with the walls by kind; with `recipe`, the regions and tags numbered; with `key`, the key thin and the hand traces.
 * @param {{walls: {c: number[], door: number, invisible?: boolean}[], recipe?: Recipe | null, key?: boolean, box?: number[] | null, zoom: number, title: string}} what
 * @returns {Buffer}
 */
function panel({ walls, recipe: rec = null, key = false, box = null, zoom, title }) {
  const { gray, width, height } = ctx.images[0];
  const b = box ?? [crop.x, crop.y, crop.x + crop.w, crop.y + crop.h], s = ctx.scale * zoom;
  const W = Math.round((b[2] - b[0]) * s), H = Math.round((b[3] - b[1]) * s) + 22;
  const c = createCanvas(W, H), k = c.getContext("2d");
  const base = createCanvas(width, height), im = base.getContext("2d").createImageData(width, height);
  for (let i = 0; i < gray.length; i++) { const v = 120 + gray[i] * 0.53; im.data[4 * i] = im.data[4 * i + 1] = im.data[4 * i + 2] = v; im.data[4 * i + 3] = 255; }
  base.getContext("2d").putImageData(im, 0, 0);
  k.fillStyle = "#fff"; k.fillRect(0, 0, W, H);
  k.drawImage(base, -(b[0] - crop.x) * s, -(b[1] - crop.y) * s, width * zoom, height * zoom);
  const P = (x, y) => [(x - b[0]) * s, (y - b[1]) * s];
  const seg = (cc, col, lw) => { k.strokeStyle = col; k.lineWidth = lw; k.beginPath(); k.moveTo(...P(cc[0], cc[1])); k.lineTo(...P(cc[2], cc[3])); k.stroke(); };
  if (key) for (const w of ctx.keyWalls) seg(w.c, w.door ? "rgba(255,0,255,0.8)" : "rgba(160,0,200,0.55)", 1);
  if (key) for (const t of ctx.traces ?? []) { k.fillStyle = k.strokeStyle = "rgba(255,120,0,0.6)"; for (const [x, y] of t.dots ?? []) { const [a, c2] = P(x, y); k.fillRect(a - 0.6, c2 - 0.6, 1.2, 1.2); } if (t.pts) { k.lineWidth = 2; k.beginPath(); t.pts.forEach(([x, y], i) => (i ? k.lineTo(...P(x, y)) : k.moveTo(...P(x, y)))); k.stroke(); } }
  if (!rec) markPlaces(k, P);
  for (const w of walls) seg(w.c, w.door === 1 ? "#00a000" : w.door === 2 ? "#ff00ff" : w.invisible ? "#ff8c00" : "#0050ff", 2);
  if (rec) {
    const label = (x, y, txt, col) => { k.font = "bold 12px sans-serif"; const [a, c2] = P(x, y); k.fillStyle = col; k.fillRect(a + 3, c2 - 13, k.measureText(txt).width + 4, 14); k.fillStyle = "#fff"; k.fillText(txt, a + 5, c2 - 2); };
    (rec.regions ?? []).forEach((r, i) => { k.strokeStyle = "#e000e0"; k.lineWidth = 2; k.setLineDash([6, 4]); const [a, c2] = P(r.within[0], r.within[1]), [d, e] = P(r.within[2], r.within[3]); k.strokeRect(a, c2, d - a, e - c2); k.setLineDash([]); label(r.within[0], r.within[1] + 4, `S${i + 1}`, "#b000b0"); });
    (rec.corrections ?? []).forEach((t, i) => {
      if (t.at) { const [a, c2] = P(...t.at); k.fillStyle = "#008800"; k.beginPath(); k.arc(a, c2, 4, 0, 7); k.fill(); label(t.at[0], t.at[1], String(i + 1), "#008800"); }
      else if (t.line) { seg(t.line, "#c00000", 3); label(t.line[0], t.line[1], String(i + 1), "#c00000"); }
      else if (t.along) { seg(t.along, "#ff6a00", 2); label(t.along[0], t.along[1], String(i + 1), "#ff6a00"); }
    });
  }
  k.fillStyle = "#000"; k.fillRect(0, H - 22, W, 22); k.fillStyle = "#fff"; k.font = "13px sans-serif"; k.fillText(title, 6, H - 6);
  return c.toBuffer("image/png");
}

const recipeLines = [
  `${ctx.rowId}: ${recipe.mode} ${recipe.threshold}, paper ${recipe.paper ?? "-"}`,
  `area: ${(100 * share.share).toFixed(1)}% of ${share.of} in shift regions`,
  "",
  ...(recipe.regions ?? []).map((r, i) => `S${i + 1} box ${r.within.map((v) => Math.round(v)).join(",")}: ${Object.entries(r).filter(([k2]) => k2 !== "within").map(([k2, v]) => `${k2} ${v}`).join(", ")}`),
  "",
  ...(recipe.corrections ?? []).map((t, i) => `${i + 1} ${t.fill ? `fill floor at ${t.at?.join(",")}` : t.along ? `along ${t.along.map(Math.round).join(",")} is ${t.is}` : t.line ? `line ${t.is} ${t.line.map((v) => Math.round(v)).join(",")}` : JSON.stringify(t)}`),
];
const zoom = Number(o.zoom ?? Math.min(1.2, 1400 / Math.max(crop.w, crop.h) / ctx.scale * 1.0));
const left = await loadImage(panel({ walls: cur.traced.walls, zoom, title: `the traced map (blue wall, green door, magenta secret)` }));
const right = await loadImage(panel({ walls: [], recipe, zoom, title: `the recipe: ${recipe.mode} ${recipe.threshold}, ${(recipe.regions ?? []).length} regions, ${(recipe.corrections ?? []).length} tags` }));
const LW = 440, sheet = createCanvas(left.width + right.width + LW + 20, Math.max(left.height, 30 + recipeLines.length * 19)), sk = sheet.getContext("2d");
sk.fillStyle = "#fff"; sk.fillRect(0, 0, sheet.width, sheet.height);
sk.drawImage(left, 0, 0); sk.drawImage(right, left.width + 10, 0);
sk.fillStyle = "#000"; sk.font = "14px sans-serif";
recipeLines.forEach((l, i) => sk.fillText(l, left.width + right.width + 30, 26 + i * 19));
const png = o.png ?? path.join(o.out, `fit-${stem}.png`);
refuseRepoOut(path.dirname(path.resolve(png)));
fs.writeFileSync(png, sheet.toBuffer("image/png"));
fs.mkdirSync(path.join(o.out, "cases"), { recursive: true });
for (const [n, c] of lacking.slice(0, 12).entries()) {
  const xs = c.g.map((s) => s.x), ys = c.g.map((s) => s.y), pad = 3 * px;
  const box = [Math.max(crop.x, Math.min(...xs) - pad), Math.max(crop.y, Math.min(...ys) - pad), Math.min(crop.x + crop.w, Math.max(...xs) + pad), Math.min(crop.y + crop.h, Math.max(...ys) + pad)];
  fs.writeFileSync(path.join(o.out, "cases", `${stem}-case${n + 1}.png`), panel({ walls: cur.traced.walls, recipe, key: true, box, zoom: Math.max(2, 4 / ctx.scale * 2), title: `case ${n + 1}: ${c.cells.toFixed(1)} cells of the key lacking near ${Math.round(xs[0])},${Math.round(ys[0])} (purple key, orange hand trace, blue trace)` }));
}
log(`wrote ${png} and ${Math.min(12, lacking.length)} case crop(s) (${lap()})`);
process.exit(0);
