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
 * perimeter share is the length of the row's `line` corrections and rock `paint`s over the length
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
 * `--out` must lie outside this repo. `--book-pdf <file>` names the page's book
 * where the library path is not the one to read; `--traces a.json,b.json` loads
 * the owner's hand traces, which only score. The row, key, render and reach code
 * is `wall-key-lib.mjs`, shared with `wall-fit.mjs`. Without `--sweep` the report
 * adds the shut-crop reach of the trace and of the key, the key's cover with the
 * stretches the page does not draw set aside, the wall that stands inside one
 * space, the recipe's forms, and the share of the map its shift regions cover.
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
import { wallsProblems, wallsWarnings } from "../../scripts/importer/wall-trace.mjs";
import {
  KINDS, REACH_STEP, compare, expand, formCounts, judgeRecipe, loadTraces, openRow, parseArgs, pct, perimeter, reachOf, regionShare, shortId, sum, weightOf,
} from "./wall-key-lib.mjs";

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
      k.fillText(shortId(String(p.id)), X(p.at[0]) + 9 * zoom, Y(p.at[1]) - 7 * zoom);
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
const ctx = await openRow(o);
const {
  row, rowId, baseExt, lattice, px, crop, images, keyFile, keyWalls, keyDoorPoints, keyPoly, traceAt, budget, cap,
} = ctx;
if (o.traces) ctx.traces = loadTraces(o.traces.split(","));
ctx.tol = Number(o.tol ?? 0.25);
ctx.minLen = Number(o["min-len"] ?? 0.3);
const tol = Number(o.tol ?? 0.25), minLen = Number(o["min-len"] ?? 0.3), list = Number(o.list ?? 15), zoom = Number(o.zoom ?? 1);
const outside = (o.outside ?? "").split(";").filter(Boolean).map((p) => p.split(",").map(Number));

const settings = [];
if (o.sweep) {
  const spec = Object.fromEntries(o.sweep.map((t) => t.split(/=(.*)/s).slice(0, 2)));
  const modes = spec.mode ? expand(spec.mode, false) : [o.mode ?? baseExt.walls?.mode];
  const thrs = spec.threshold ? expand(spec.threshold, true) : [Number(o.threshold ?? baseExt.walls?.threshold)];
  for (const m of modes) for (const t of thrs) settings.push([m, t]);
} else settings.push([o.mode ?? baseExt.walls?.mode, Number(o.threshold ?? baseExt.walls?.threshold)]);

const out = (s) => process.stdout.write(`${s}\n`);

out(`${rowId}  page ${baseExt.page}  crop ${["x", "y", "w", "h"].map((n) => crop[n].toFixed(1)).join(" ")}  cell ${px.toFixed(2)}  lattice ${lattice.cols}x${lattice.rows}  budget ${budget}  cap ${cap}  corrections weigh ${weightOf(baseExt.walls?.corrections)} (${(baseExt.walls?.corrections ?? []).length} listed)`);
out(`key: ${keyWalls.length} walls selected by position of ${(keyFile.walls ?? []).length}; ${keyWalls.filter((w) => w.door).length} door segments; ${keyDoorPoints.length} extra door points; tol ${tol} cell, min stretch ${minLen} cell`);
if (o.sweep) out("mode     thr   key%    trace%  keyOnly(n/cells)  traceOnly(n/cells)  walls doors matched");

for (const [mode, thr] of settings) {
  let traced, r, judged = null;
  try {
    if (o.sweep) {
      traced = traceAt(mode, thr);
      r = compare({ trace: traced.walls, key: keyWalls, keyDoorPoints, px, tol, minLen, poly: keyPoly });
    } else {
      judged = judgeRecipe(ctx, ctx.wallsAt(mode, thr));
      ({ traced, r } = judged);
    }
  } catch (err) {
    out(`${mode} ${thr}: ${err.message}`);
    continue;
  }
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
    const names = (groups) => groups.map((g) => g.map(shortId).join("+")).join(" | ");
    out(`reach with every door open: trace ${names(judged.open.groups)}; at the crop border: ${judged.open.border.map((id) => shortId(id)).join(" ") || "none"}`);
    out(`closed reach (crop shut): trace ${names(judged.shut)}`);
    out(`closed reach of the key:   ${names(ctx.keyClosed)}  (${judged.keyPairs} place pairs differ from the trace's; information only)`);
    const b = judged.bins;
    out(`on-page key (ink within 0.15 cell): ${judged.coverPct.toFixed(1)}% of ${judged.onPage.toFixed(1)} cells; key off the page ${b.all.blank.toFixed(1)} cells; lacking by ink under it: dark ${b.lacking.dark.toFixed(1)}, mid ${b.lacking.mid.toFixed(1)}, faint ${b.lacking.faint.toFixed(1)}`);
    out(`wall inside one space: ${judged.interior.toFixed(1)} cells (${judged.penalty.toFixed(1)}% of the on-page key)`);
    if (judged.per) out(`hand traces (recall/precision at 0.12 cell): ${Object.entries(judged.per).map(([id, v]) => `${id} ${(100 * v.recall).toFixed(0)}/${(100 * v.precision).toFixed(0)}`).join(" ")}`);
    const shift = regionShare(baseExt.walls?.regions, crop, keyPoly);
    out(`recipe: ${JSON.stringify(formCounts(baseExt.walls?.corrections))}; ${(baseExt.walls?.regions ?? []).length} shift region(s) cover ${(100 * shift.share).toFixed(1)}% of ${shift.of} (${shift.shifted} of ${shift.map} pt2); paper ${baseExt.walls?.paper ?? "-"}`);
    out(`offset of trace from key where near (n ${r.offset.n}): dx ${r.offset.dx?.toFixed(3)} cell, dy ${r.offset.dy?.toFixed(3)} cell, median gap ${r.offset.medianD?.toFixed(3)} cell`);
    out(`stretches >= ${minLen} cell: ${r.stretches.length} (key-only ${r.stretches.filter((s) => s.side === "key-only").length}, trace-only ${r.stretches.filter((s) => s.side === "trace-only").length}); ${r.small} shorter ones not listed`);
    for (const s of r.stretches.slice(0, list)) out(`  #${s.n} ${s.side} ${s.kind} ${s.len.toFixed(2)} cells${s.inside === false ? " (outside polygon)" : ""}  box ${s.box.map((v) => v.toFixed(0)).join(",")}`);
  }
  let reach = null;
  if (!o.sweep && ((baseExt.places ?? []).length || outside.length)) {
    reach = reachOf(traced.walls, crop, px, baseExt.places ?? [], outside);
    const per = perimeter(row, traced.walls, keyPoly);
    const cellsOf = (v) => (v / px).toFixed(1);
    out(`perimeter share: ${per.lines} line and rock-paint corrections, ${cellsOf(per.line)} cells (${Object.entries(per.byKind).map(([kd, v]) => `${kd} ${cellsOf(v)}`).join(", ")}) of ${cellsOf(per.total)} cells of wall traced = ${pct(per.line, per.total)}${per.totalIn === null ? "" : `; of ${cellsOf(per.totalIn)} cells inside the polygon = ${pct(per.line, per.totalIn)}`}`);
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
