/**
 * Walls are traced off a plan's picture, and a correction says what a cell,
 * an edge or an island IS.
 *
 * Every plan here is drawn by the suite on a lattice of its own, so no page
 * is read and nothing printed is reproduced. What this guards is what a Judge
 * would meet as a dungeon whose rooms do not join: a lattice read a cell off,
 * a throat's door read as open, an asserted door that a traced wall still
 * runs through, a correction cap that lets a tracing ship as corrections, a
 * double door read as one, a secret door standing in one mouth of its cell, a
 * wall the crop's own edge draws across a room, a raised structure a token
 * walks through, and walls that land in the scene a frame away from the
 * picture under them.
 */
import { behindWays, drawnThin, stillShut, strayWalls } from "./wall-key-lib.mjs";
import { createHash } from "node:crypto";
import {
  CORRECTION_CEILING, CORRECTION_SHARE, TRACE_PITCH, WALL_MODES, WALL_TRACE_VERSION, correctionBudget, correctionCap, traceStoreys, traceWalls, wallLattice,
  wallsProblems, wallsWarnings,
} from "../../scripts/importer/wall-trace.mjs";
import { tightWalls, wallGaps } from "../../scripts/importer/wall-tight.mjs";
import { extractionProblems, sceneData, sceneFrame, wallSources } from "../../scripts/importer/scene-binding.mjs";
import { withWorldIds } from "../../scripts/importer/adventure-binding.mjs";
import { MODULE_ID } from "../../scripts/importer/constants.mjs";
import { failed, softHolds as ok, softSame as check } from "../suite.mjs";

/* ---------------- an invented plan ---------------- */

// A 20x15 lattice of 10-point cells over a 200x150 crop at (30, 40); the
// render is TRACE_PITCH pixels to the cell.
const CELL = 10;
const crop = { x: 30, y: 40, w: 200, h: 150 };
const grid = { family: "square", box: { w: CELL, h: CELL }, centre: [crop.x + CELL / 2, crop.y + CELL / 2], distance: 10, units: "ft" };
const scale = TRACE_PITCH / CELL;
const W = crop.w * scale;
const H = crop.h * scale;
const extractionOf = (walls, extra = {}) => ({ page: 1, crop, grid, walls, ...extra });

/**
 * A gray canvas and the pens the plans are drawn with.
 * @param {number} fill
 */
function canvas(fill) {
  const g = new Uint8Array(W * H).fill(fill);
  const rect = (x0, y0, x1, y1, v) => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(H, Math.round(y1)); y++) {
      for (let x = Math.max(0, Math.round(x0)); x < Math.min(W, Math.round(x1)); x++) g[y * W + x] = v;
    }
  };
  const cells = (c0, r0, c1, r1, v) => rect(c0 * TRACE_PITCH, r0 * TRACE_PITCH, (c1 + 1) * TRACE_PITCH, (r1 + 1) * TRACE_PITCH, v);
  return { gray: g, width: W, height: H, rect, cells };
}

// Rock is dark; two rooms and a three-cell corridor are light, ruled with a
// faint grid; the corridor's middle cell holds a door drawn as two lines
// across the gap. A 2x2 island of floor stands apart from both rooms.
const floorMap = new Set();
const markFloor = (c0, r0, c1, r1) => {
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) floorMap.add(`${c},${r}`);
};
function dungeon() {
  const p = canvas(60);
  const rooms = [[2, 2, 6, 6], [7, 4, 9, 4], [10, 3, 15, 9], [17, 11, 18, 12]];
  for (const [c0, r0, c1, r1] of rooms) {
    p.cells(c0, r0, c1, r1, 255);
    markFloor(c0, r0, c1, r1);
  }
  for (const [c0, r0, c1, r1] of rooms) {
    for (let c = c0; c <= c1 + 1; c++) p.rect(c * TRACE_PITCH, r0 * TRACE_PITCH, c * TRACE_PITCH + 1, (r1 + 1) * TRACE_PITCH, 110);
    for (let r = r0; r <= r1 + 1; r++) p.rect(c0 * TRACE_PITCH, r * TRACE_PITCH, (c1 + 1) * TRACE_PITCH, r * TRACE_PITCH + 1, 110);
  }
  const mid = 8.5 * TRACE_PITCH;
  for (const dx of [-6, 5]) p.rect(mid + dx, 4 * TRACE_PITCH + 2, mid + dx + 1, 5 * TRACE_PITCH - 2, 0);
  return p;
}
const plan = dungeon();
const boundaryEdges = (floor) => {
  let n = 0;
  for (let r = -1; r <= 15; r++) {
    for (let c = -1; c <= 20; c++) {
      const here = floor.has(`${c},${r}`);
      if (here !== floor.has(`${c + 1},${r}`)) n++;
      if (here !== floor.has(`${c},${r + 1}`)) n++;
    }
  }
  return n;
};
/** @type {(walls: {c: number[], door?: number, terrain?: boolean, invisible?: boolean}[]) => number} */
const lengthOf = (walls) => walls.reduce((sum, s) => sum + Math.hypot(s.c[2] - s.c[0], s.c[3] - s.c[1]), 0);
/** @type {typeof lengthOf} */
const wallLength = (walls) => lengthOf(walls.filter((s) => !s.door && !s.terrain));
const near = (a, b, tol = 1e-6) => a.length === b.length && a.every((v, k) => Math.abs(v - b[k]) < tol);

/* ---------------- the lattice and the checks ---------------- */

check("the lattice starts at the crop's corner cell and counts whole cells", wallLattice(extractionOf({ mode: "grid", threshold: 160 })), {
  x0: 30, y0: 40, px: 10, py: 10, cols: 20, rows: 15,
});
check("a crop cutting a cell starts the lattice at the next line", (() => {
  const L = wallLattice({ crop: { x: 33, y: 40, w: 200, h: 150 }, grid });
  return [L.x0, L.cols];
})(), [40, 19]);
check("the cap is a share of the cells, rounded down", correctionCap(wallLattice(extractionOf({}))), Math.floor(CORRECTION_CEILING * 300));
check("the budget is a smaller share of the cells", [correctionBudget(wallLattice(extractionOf({}))), CORRECTION_SHARE < CORRECTION_CEILING],
  [Math.floor(CORRECTION_SHARE * 300), true]);
check("four modes", WALL_MODES, ["grid", "contour", "stroke", "hatch"]);

const fine = { mode: "grid", threshold: 160 };
check("a plain walls block holds", wallsProblems(fine, extractionOf(fine)), []);
ok("a hex grid cannot be traced", wallsProblems(fine, { crop, grid: { ...grid, family: "hexCols" } }).some((p) => p.includes("square grid")));
ok("an unknown mode is refused", wallsProblems({ ...fine, mode: "sketch" }, extractionOf(fine)).some((p) => /walls.mode/.test(p)));
ok("a threshold must be a gray level", wallsProblems({ ...fine, threshold: 300 }, extractionOf(fine)).some((p) => p.includes("threshold")));
ok("an unknown key is named", wallsProblems({ ...fine, walls: [] }, extractionOf(fine)).some((p) => p.includes('unknown key "walls"')));
const overCap = Array.from({ length: correctionCap(wallLattice(extractionOf(fine))) + 1 }, (_, i) => ({ cell: [i % 20, Math.floor(i / 20)], is: "floor" }));
ok("corrections past the cap are refused", wallsProblems({ ...fine, corrections: overCap }, extractionOf(fine)).some((p) => p.includes("over the cap")));
check("corrections at the cap hold", wallsProblems({ ...fine, corrections: overCap.slice(1) }, extractionOf(fine)), []);
ok("a cell off the lattice is refused", wallsProblems({ ...fine, corrections: [{ cell: [20, 0], is: "floor" }] }, extractionOf(fine)).some((p) => p.includes("outside")));
ok("the last row's north edge is on the lattice", !wallsProblems({ ...fine, corrections: [{ edge: [0, 15, "n"], is: "wall" }] }, extractionOf(fine)).length);
ok("an edge past the last column is refused", wallsProblems({ ...fine, corrections: [{ edge: [20, 0, "n"], is: "wall" }] }, extractionOf(fine)).some((p) => p.includes("outside")));
ok("stroke mode asserts no floor", wallsProblems({ mode: "stroke", threshold: 200, corrections: [{ cell: [1, 1], is: "floor" }] }, extractionOf(fine)).some((p) => p.includes("stroke mode")));
ok("a cell asserted twice is refused", wallsProblems({ ...fine, corrections: [{ cell: [1, 1], is: "floor" }, { cell: [1, 1], is: "solid" }] }, extractionOf(fine)).some((p) => p.includes("second time")));
ok("a correction names one target", wallsProblems({ ...fine, corrections: [{ cell: [1, 1], edge: [1, 1, "n"], is: "open" }] }, extractionOf(fine)).some((p) => p.includes("exactly one")));
ok("an island point must be inside the crop", wallsProblems({ ...fine, corrections: [{ at: [0, 0], drop: "island" }] }, extractionOf(fine)).some((p) => p.includes("outside the crop")));
const dropDoor = [{ at: [crop.x + 5, crop.y + 5], drop: "door" }];
ok("grid mode drops no door by its point", wallsProblems({ ...fine, corrections: dropDoor }, extractionOf(fine)).some((p) => p.includes('drop must be "island" in grid mode')));
check("contour mode drops a door by its point", wallsProblems({ mode: "contour", threshold: 160, corrections: dropDoor }, extractionOf(fine)), []);
check("stroke mode drops a door by its point, and names a drawn door's kind by its cell",
  wallsProblems({ mode: "stroke", threshold: 80, corrections: [...dropDoor, { cell: [1, 1], is: "secret" }] }, extractionOf(fine)), []);
const dropWindow = [{ at: [crop.x + 5, crop.y + 5], drop: "window" }];
check("stroke mode drops a window by its point", wallsProblems({ mode: "stroke", threshold: 80, corrections: dropWindow }, extractionOf(fine)), []);
ok("contour mode reads no window to drop", wallsProblems({ mode: "contour", threshold: 160, corrections: dropWindow }, extractionOf(fine)).some((p) => p.includes("drop must be")));
ok("extractionProblems carries the walls checks", extractionProblems({ ...extractionOf({ ...fine, mode: "sketch" }) }).some((p) => /walls.mode/.test(p)));

const boxOf = (box, is = "terrain") => ({ ...fine, corrections: [{ box, is }] });
check("a terrain box holds", wallsProblems(boxOf([2, 2, 6, 6]), extractionOf(fine)), []);
check("a box may close on the lattice's last lines", wallsProblems(boxOf([0, 0, 20, 15]), extractionOf(fine)), []);
ok("a box must run from a line to a later one", wallsProblems(boxOf([6, 2, 6, 6]), extractionOf(fine)).some((p) => p.includes("later one")));
ok("a box past the lattice is refused", wallsProblems(boxOf([2, 2, 21, 6]), extractionOf(fine)).some((p) => p.includes("later one")));
ok("a box names four lattice lines", wallsProblems(boxOf([2, 2, 6]), extractionOf(fine)).some((p) => p.includes("box must be")));
ok("a box is terrain", wallsProblems(boxOf([2, 2, 6, 6], "wall"), extractionOf(fine)).some((p) => p.includes("for a box")));
// Six boxes weigh 24; with 36 cells the list sits at the cap of 60.
const heavy = [[1, 1, 3, 3], [5, 1, 7, 3], [9, 1, 11, 3], [13, 1, 15, 3], [1, 5, 3, 7], [5, 5, 7, 7]].map((box) => ({ box, is: "terrain" }))
  .concat(Array.from({ length: 36 }, (_, i) => ({ cell: [i % 20, 10 + Math.floor(i / 20)], is: "floor" })));
check("boxes weigh four against the cap", wallsProblems({ ...fine, corrections: heavy }, extractionOf(fine)), []);
ok("a box past the cap is refused by its weight", wallsProblems({ ...fine, corrections: [...heavy, { cell: [16, 11], is: "floor" }] }, extractionOf(fine))
  .some((p) => p.includes("weigh 61 (a box 4), over the cap of 60")));

// The budget warns between itself and the cap, and is silent on either side.
const cellsUpTo = (n) => Array.from({ length: n }, (_, i) => ({ cell: [i % 20, Math.floor(i / 20)], is: "floor" }));
const warnedOf = (list) => wallsWarnings({ ...fine, corrections: list }, extractionOf(fine));
check("corrections within the budget warn of nothing, and a point weighs nothing", warnedOf([...cellsUpTo(30), { at: [crop.x + 5, crop.y + 5], drop: "island" }]), []);
check("corrections past the budget hold", wallsProblems({ ...fine, corrections: cellsUpTo(31) }, extractionOf(fine)), []);
ok("corrections past the budget are warned by their weight", warnedOf(cellsUpTo(31)).length === 1
&& /weigh 31 \(a box 4\), over the budget of 30/.test(warnedOf(cellsUpTo(31))[0]));
ok("a box weighs four against the budget", (warnedOf([...cellsUpTo(28), { box: [1, 11, 3, 13], is: "terrain" }])[0] ?? "").includes("weigh 32 "));
check("corrections past the cap are refused, not warned", warnedOf(cellsUpTo(61)), []);

const lineOf = (line, is = "door", mode = "grid") => ({ mode, threshold: 160, corrections: [{ line, is }] });
const slant = [crop.x + 5, crop.y + 5, crop.x + 25, crop.y + 15];
check("a line between two points in the crop holds", wallsProblems(lineOf(slant), extractionOf(fine)), []);
check("a line asserts in stroke mode too", wallsProblems(lineOf(slant, "invisible", "stroke"), extractionOf(fine)), []);
ok("a line's ends must lie inside the crop", wallsProblems(lineOf([0, 0, crop.x + 5, crop.y + 5]), extractionOf(fine)).some((p) => p.includes("end outside the crop")));
ok("a line has length", wallsProblems(lineOf([crop.x + 5, crop.y + 5, crop.x + 5, crop.y + 5]), extractionOf(fine)).some((p) => p.includes("no length")));
ok("a line names two points", wallsProblems(lineOf([crop.x + 5, crop.y + 5, crop.x + 25]), extractionOf(fine)).some((p) => p.includes("line must be")));
ok("a line is never asserted open", wallsProblems(lineOf(slant, "open"), extractionOf(fine)).some((p) => p.includes("for a line")));
ok("a line asserted twice is refused", wallsProblems({ ...fine, corrections: [{ line: slant, is: "door" }, { line: slant, is: "wall" }] }, extractionOf(fine)).some((p) => p.includes("second time")));

const rectOf = (rect, is = "terrain") => ({ mode: "stroke", threshold: 80, corrections: [{ rect, is }] });
const flat = [crop.x + 20, crop.y + 20, crop.x + 40, crop.y + 30];
check("a rect between two points in the crop holds", wallsProblems(rectOf(flat), extractionOf(fine)), []);
check("a rect may be turned", wallsProblems(rectOf([...flat, 30]), extractionOf(fine)), []);
ok("a rect turned past the crop's edge is refused", wallsProblems(rectOf([crop.x + 1, crop.y + 1, crop.x + 41, crop.y + 11, 45]), extractionOf(fine))
  .some((p) => p.includes("corner outside the crop")));
ok("a rect runs from its top-left corner", wallsProblems(rectOf([flat[2], flat[1], flat[0], flat[3]]), extractionOf(fine)).some((p) => p.includes("top-left")));
ok("a rect names two points and a turn at most", wallsProblems(rectOf(flat.slice(0, 3)), extractionOf(fine)).some((p) => p.includes("rect must be")));
ok("a rect is terrain", wallsProblems(rectOf(flat, "wall"), extractionOf(fine)).some((p) => p.includes("for a rect")));
ok("a rect weighs four against the budget", (warnedOf([...cellsUpTo(28), { rect: flat, is: "terrain" }])[0] ?? "").includes("weigh 32 "));

/* ---------------- grid mode ---------------- */

const traced = traceWalls(plan, extractionOf(fine), scale);
const d = traced.digest;
check("grid: the floor is the drawn rooms, cell for cell", d.floorCells, floorMap.size);
check("grid: the rooms join through the corridor; the island stands apart", [d.regions, d.largestRegion], [2, floorMap.size - 4]);
check("grid: the drawn door is read as a door, the corridor's other cells as open", d.throats, { door: 1, symbol: 0, secret: 0, open: 2 });
check("grid: one door wall", d.doors, 1);
ok("grid: wall length is every boundary edge", Math.abs(wallLength(traced.walls) - boundaryEdges(floorMap) * CELL) < 1e-6, `${wallLength(traced.walls)} vs ${boundaryEdges(floorMap) * CELL}`);
// A trace saved with a book's text is read back in place of this tracer's own, keyed by WALL_TRACE_VERSION.
// A change that moves the walls of this plan moves a saved trace too: bump the version, then update the pin.
const PINNED = { version: 3, sha256: "4b1450ee3b1fedf1719e59803d3273ab02db23ae623a78c6e6faa6aacf4faf5e" };
check("a saved trace's version is the tracer's", WALL_TRACE_VERSION, PINNED.version);
check("this tracer's output on the grid plan is the pinned one: bump WALL_TRACE_VERSION with a change to it", createHash("sha256").update(JSON.stringify(traced)).digest("hex"), PINNED.sha256);
const door = traced.walls.find((s) => s.door);
check("grid: the door stands across the corridor's middle, in page points", door.c, [crop.x + 8.5 * CELL, crop.y + 4 * CELL, crop.x + 8.5 * CELL, crop.y + 5 * CELL]);
ok("grid: every plain wall lies on a lattice line", traced.walls.filter((s) => !s.door).every(({ c }) => [0, 1].some((k) => Math.abs(c[k] - c[k + 2]) < 1e-6 && Number.isInteger(Math.round((c[k] - (k ? crop.y : crop.x)) / CELL * 1e6) / 1e6))));

const fixed = traceWalls(plan, extractionOf({
  ...fine,
  corrections: [
    { cell: [4, 4], is: "solid" },
    { cell: [7, 4], is: "secret" },
    { edge: [2, 2, "n"], is: "door" },
    { at: [crop.x + 17.5 * CELL, crop.y + 11.5 * CELL], drop: "island" },
  ],
}), scale);
check("grid: a cell asserted solid leaves the floor", fixed.digest.floorCells, floorMap.size - 1 - 4);
check("grid: the dropped island leaves one region", fixed.digest.regions, 1);
check("grid: the island's point is dropped, not refused", [fixed.digest.islandsDropped, fixed.digest.islandsRefused], [1, 0]);
for (const [what, at] of [["the plan's floor", [4.5, 4.5]], ["the rock framing it", [0.5, 0.5]]]) {
  const kept = traceWalls(plan, extractionOf({ ...fine, corrections: [{ at: [crop.x + at[0] * CELL, crop.y + at[1] * CELL], drop: "island" }] }), scale);
  check(`grid: a point on ${what} is refused and the plan stands`,
    [kept.digest.islandsDropped, kept.digest.islandsRefused, kept.digest.floorCells, kept.walls.length], [0, 1, d.floorCells, traced.walls.length]);
}
check("grid: an open throat asserted secret is a secret door on each of its mouths", fixed.walls.filter((s) => s.door === 2).map((s) => s.c),
  [[crop.x + 7 * CELL, crop.y + 4 * CELL, crop.x + 7 * CELL, crop.y + 5 * CELL], [crop.x + 8 * CELL, crop.y + 4 * CELL, crop.x + 8 * CELL, crop.y + 5 * CELL]]);
check("grid: an edge asserted a door is one, on the edge", fixed.walls.filter((s) => s.door === 1).map((s) => s.c).sort((a, b) => a[0] - b[0])[0], [crop.x + 2 * CELL, crop.y + 2 * CELL, crop.x + 3 * CELL, crop.y + 2 * CELL]);
const opened = traceWalls(plan, extractionOf({ ...fine, corrections: [{ edge: [2, 2, "n"], is: "open" }, { cell: [8, 4], is: "open" }] }), scale);
ok("grid: an edge asserted open loses its wall", Math.abs(wallLength(opened.walls) - (boundaryEdges(floorMap) - 1) * CELL) < 1e-6);
check("grid: a door asserted open is gone", opened.digest.doors, 0);

{
  // A page of bare paper: a hair line at y 20, dashes at y 40, shaded floor from y 60 down, and nothing at y 10.
  const [width, height] = [100, 100];
  const gray = Uint8Array.from({ length: width * height }, (_, n) => {
    const [x, y] = [n % width, Math.floor(n / width)];
    if (y >= 60) return 200;
    return y === 20 || (y === 40 && x % 6 < 3) ? 60 : 255;
  });
  const thin = drawnThin({ image: { gray, width, height }, crop: { x: 0, y: 0 }, scale: 1 });
  const stray = (y) => strayWalls([{ c: [10, y, 90, y] }], 20, () => false, thin).length;
  check("a hair line, a row of dashes and the end of the shading each draw a wall, bare paper and bare floor none", [20, 40, 60, 10, 80].map(stray), [0, 0, 0, 1, 1]);
}

{
  // A line is laid last: a door line replaces the traced door within half a
  // cell of it and lies aslant where it was drawn; the other kinds stand as
  // asserted, and a door line far from any traced door replaces none.
  const aslant = [crop.x + 8.2 * CELL, crop.y + 4 * CELL, crop.x + 8.8 * CELL, crop.y + 5 * CELL];
  const down = (x) => [crop.x + x * CELL, crop.y + 3 * CELL, crop.x + x * CELL, crop.y + 9 * CELL];
  const lined = traceWalls(plan, extractionOf({ ...fine, corrections: [
    { line: aslant, is: "door" }, { line: down(12), is: "invisible" }, { line: down(13), is: "terrain" }, { line: down(14), is: "wall" },
  ] }), scale);
  const lineDoors = lined.walls.filter((s) => s.door);
  ok("grid: a door line replaces the traced door and lies where it was drawn",
    lined.digest.doorsReplaced === 1 && lineDoors.length === 1 && near(lineDoors[0].c, aslant, 1e-9), JSON.stringify(lineDoors));
  check("grid: an invisible, a terrain and a wall line each stand as asserted",
    [(s) => s.invisible, (s) => s.terrain, (s) => !s.door && !s.invisible && !s.terrain].map((is) => Number(((lengthOf(lined.walls.filter(is)) - lengthOf(traced.walls.filter(is))) / CELL).toFixed(6))).concat(lined.walls.find((s) => s.invisible).door), [6, 6, 6, 0]);
  const apart = traceWalls(plan, extractionOf({ ...fine, corrections: [{ line: [crop.x + 13 * CELL, crop.y + 5 * CELL, crop.x + 14 * CELL, crop.y + 5 * CELL], is: "door" }] }), scale);
  check("grid: a door line far from the traced door replaces none", [apart.digest.doorsReplaced, apart.digest.doors], [0, 2]);

  // A rect three cells by one, turned a quarter about its centre, stands
  // upright: its four sides are terrain, on the turned corners.
  const turned = traceWalls(plan, extractionOf({ ...fine, corrections: [
    { rect: [crop.x + 11 * CELL, crop.y + 4 * CELL, crop.x + 14 * CELL, crop.y + 5 * CELL, 90], is: "terrain" },
  ] }), scale);
  const sides = turned.walls.filter((s) => s.terrain);
  const corner = (x, y) => [crop.x + x * CELL, crop.y + y * CELL];
  const want = [corner(13, 3), corner(13, 6), corner(12, 6), corner(12, 3)];
  ok("grid: a turned rect stands as four terrain sides on its turned corners",
    turned.digest.terrain === d.terrain + 4 && sides.length === 4
    && sides.every((s, i) => near(s.c, [...want[i], ...want[(i + 1) % 4]], 1e-9)), JSON.stringify(sides.map((s) => s.c)));
}

{
  // Two rooms either side of a one-cell rock band, a door drawn inside the
  // band: the band reads as rock, and the drawn door makes its cell a door.
  const band = canvas(60);
  band.cells(2, 2, 6, 4, 255);
  band.cells(2, 6, 6, 8, 255);
  band.rect(4.2 * TRACE_PITCH, 5.4 * TRACE_PITCH, 4.8 * TRACE_PITCH, 5.6 * TRACE_PITCH, 255);
  const drawn = traceWalls(band, extractionOf(fine), scale);
  check("grid: a door drawn inside a rock band is found and joins the rooms", [drawn.digest.doors, drawn.digest.regions], [1, 1]);
  const flankOpened = traceWalls(band, extractionOf({ ...fine, corrections: [{ cell: [3, 5], is: "floor" }] }), scale);
  check("grid: a drawn door whose flank is asserted floor is no door", [flankOpened.digest.doors, flankOpened.digest.regions], [0, 1]);
}

{
  // The corridor's door box split by a bar across its middle is a double
  // door: two leaves on the box's centre line, meeting at the bar. A bar at
  // the box's end, where its lines close, splits nothing.
  const mid = 8.5 * TRACE_PITCH;
  const split = dungeon();
  split.rect(mid - 6, 4.5 * TRACE_PITCH, mid + 6, 4.5 * TRACE_PITCH + 2, 0);
  const out = traceWalls(split, extractionOf(fine), scale);
  const doors = out.walls.filter((s) => s.door === 1).map((s) => s.c);
  // The long lines are drawn at mid - 6 and mid + 5, the bar on render rows 225 and 226.
  const x = crop.x + (mid - 0.5) / scale;
  const bar = crop.y + 225.5 / scale;
  ok("grid: a split box is two leaves on its centre line meeting at the bar, the cell's whole width",
    out.digest.splitBoxes === 1 && doors.length === 2
    && near(doors[0], [x, crop.y + 4 * CELL, x, bar])
    && near(doors[1], [x, bar, x, crop.y + 5 * CELL]), JSON.stringify(doors));
  const capped = dungeon();
  capped.rect(mid - 6, 4 * TRACE_PITCH + 12, mid + 6, 4 * TRACE_PITCH + 14, 0);
  const one = traceWalls(capped, extractionOf(fine), scale);
  check("grid: a bar near a box's end is no split", [one.digest.splitBoxes, one.digest.doors], [0, 1]);
  // A box drawn half the passage long, asserted a door: its closed end lies
  // mid-opening with the box's lines on one side only.
  const short = canvas(60);
  for (const [c0, r0, c1, r1] of [[2, 2, 6, 6], [7, 4, 9, 4], [10, 3, 15, 9]]) short.cells(c0, r0, c1, r1, 255);
  for (const dx of [-6, 5]) short.rect(mid + dx, 4 * TRACE_PITCH + 2, mid + dx + 1, 4.5 * TRACE_PITCH, 0);
  short.rect(mid - 6, 4.5 * TRACE_PITCH, mid + 6, 4.5 * TRACE_PITCH + 2, 0);
  const closed = traceWalls(short, extractionOf({ ...fine, corrections: [{ cell: [8, 4], is: "door" }] }), scale);
  check("grid: a box's closed end mid-opening is no split", [closed.digest.splitBoxes, closed.digest.doors], [0, 1]);
}

{
  // Two cells of a rock band opened and asserted doors are one opening; the
  // box across both, split on the cells' shared line, is two leaves on its
  // centre line, each from an end of the opening to the bar. Unsplit, each
  // cell has its own door.
  const P = TRACE_PITCH;
  const pair = canvas(60);
  pair.cells(2, 2, 6, 4, 255);
  pair.cells(2, 6, 6, 8, 255);
  pair.cells(3, 5, 4, 5, 255);
  for (const y of [5.3 * P, 5.7 * P]) pair.rect(3 * P + 3, y, 5 * P - 3, y + 2, 0);
  for (const x of [3 * P + 3, 5 * P - 5]) pair.rect(x, 5.3 * P, x + 2, 5.7 * P + 2, 0);
  const asserted = extractionOf({ ...fine, corrections: [{ cell: [3, 5], is: "door" }, { cell: [4, 5], is: "door" }] });
  const unsplit = traceWalls(pair, asserted, scale).walls.filter((s) => s.door).map((s) => s.c);
  check("grid: an unsplit box over two asserted cells is a door across each", unsplit,
    [[crop.x + 3 * CELL, crop.y + 5.5 * CELL, crop.x + 4 * CELL, crop.y + 5.5 * CELL], [crop.x + 4 * CELL, crop.y + 5.5 * CELL, crop.x + 5 * CELL, crop.y + 5.5 * CELL]]);
  pair.rect(4 * P - 1, 5.3 * P, 4 * P + 1, 5.7 * P + 2, 0);
  const out = traceWalls(pair, asserted, scale);
  const doors = out.walls.filter((s) => s.door).map((s) => s.c);
  // The long lines' centres are render rows 265.5 and 285.5, the bar columns 199 and 200.
  const y = crop.y + 275.5 / scale;
  const bar = crop.x + 199.5 / scale;
  ok("grid: a box split on two cells' shared line is two leaves meeting at the bar across both",
    out.digest.splitBoxes === 1 && doors.length === 2
    && near(doors[0], [crop.x + 3 * CELL, y, bar, y])
    && near(doors[1], [bar, y, crop.x + 5 * CELL, y]), JSON.stringify(doors));
}

{
  // A terrain box stands where no traced wall does: inside a room it is four
  // sides of terrain; an edge asserted open cuts one side; along a room's
  // wall the wall stays.
  /** @type {(o: ReturnType<typeof traceWalls>) => ReturnType<typeof traceWalls>["walls"]} */
  const terrainOf = (o) => o.walls.filter((s) => s.terrain);
  const inside = traceWalls(plan, extractionOf({ ...fine, corrections: [{ box: [11, 4, 14, 7], is: "terrain" }] }), scale);
  check("grid: a terrain box in a room is its four sides, apart from the walls",
    [inside.digest.terrain, lengthOf(terrainOf(inside)), inside.digest.walls, wallLength(inside.walls)], [4, 12 * CELL, d.walls, wallLength(traced.walls)]);
  const ramp = traceWalls(plan, extractionOf({ ...fine, corrections: [{ box: [11, 4, 14, 7], is: "terrain" }, { edge: [12, 7, "n"], is: "open" }] }), scale);
  check("grid: an edge asserted open cuts a box side", [ramp.digest.terrain, lengthOf(terrainOf(ramp))], [5, 11 * CELL]);
  const along = traceWalls(plan, extractionOf({ ...fine, corrections: [{ box: [10, 3, 12, 5], is: "terrain" }] }), scale);
  check("grid: a box side along a traced wall stays a wall", [lengthOf(terrainOf(along)), wallLength(along.walls)], [5 * CELL, wallLength(traced.walls)]);
}

{
  // The crop's partial strip past the lattice decides a border wall. The
  // crop starts 0.7 cell before the lattice's first column and 0.15 cell
  // above its first row, and ends 0.3 cell past its last column and 0.85
  // cell below its last row.
  const P = TRACE_PITCH;
  const crop2 = { x: 33, y: 38.5, w: 200, h: 150 };
  const ox = (40 - crop2.x) * scale;
  const oy = (40 - crop2.y) * scale;
  const edged = canvas(60);
  const at = (c0, r0, c1, r1, v) => edged.rect(ox + c0 * P, oy + r0 * P, ox + (c1 + 1) * P, oy + (r1 + 1) * P, v);
  at(0, 3, 3, 6, 255);
  at(6, 0, 9, 2, 255);
  at(12, 11, 15, 13, 255);
  edged.rect(ox + 12 * P, oy + 14 * P, ox + 16 * P, H, 255);
  at(16, 6, 18, 8, 255);
  const out = traceWalls(edged, { page: 1, crop: crop2, grid, walls: fine }, scale);
  const on = (pred) => out.walls.filter(({ c }) => pred(c)).map(({ c }) => c);
  check("grid: a room against a deep rock strip is walled on the border",
    [on((c) => c[0] === c[2] && Math.abs(c[0] - 40) < 1e-6), on((c) => c[0] === c[2] && Math.abs(c[0] - 230) < 1e-6)].map((l) => l.map((c) => c.map((v) => +v.toFixed(6)))),
    [[[40, 70, 40, 110]], [[230, 100, 230, 130]]]);
  check("grid: a strip under a quarter cell, or of floor, walls nothing",
    [on((c) => c[1] === c[3] && Math.abs(c[1] - 40) < 1e-6).length, on((c) => c[1] === c[3] && Math.abs(c[1] - 180) < 1e-6).length], [0, 0]);
}

/* ---------------- contour mode ---------------- */

{
  const cave = canvas(50);
  const cx = 10 * TRACE_PITCH;
  const cy = 7.5 * TRACE_PITCH;
  const R = 4 * TRACE_PITCH;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot(x - cx, y - cy) <= R) cave.gray[y * W + x] = 250;
  const out = traceWalls(cave, extractionOf({ mode: "contour", threshold: 160 }), scale);
  check("contour: one outline", out.digest.loops, 1);
  const off = out.walls.flatMap(({ c }) => [[c[0], c[1]], [c[2], c[3]]])
    .map(([x, y]) => Math.abs(Math.hypot((x - crop.x) * scale - cx, (y - crop.y) * scale - cy) - R) / TRACE_PITCH);
  ok("contour: the outline follows the cave within a sixth of a cell", Math.max(...off) < 1 / 6, `max ${Math.max(...off).toFixed(3)} cell`);
  ok("contour: the outline is not a lattice staircase", out.walls.length > 12);
  const withDoor = traceWalls(cave, extractionOf({ mode: "contour", threshold: 160, corrections: [{ cell: [10, 3], is: "door" }] }), scale);
  check("contour: a door asserted on a cell is there", withDoor.digest.doors, 1);

  // A room drawn two pixels inside its cells still walls on the lattice; its
  // corners are chamfered by the box mean, its sides are not.
  const room = canvas(50);
  room.rect(3 * TRACE_PITCH + 2, 3 * TRACE_PITCH + 2, 9 * TRACE_PITCH - 2, 7 * TRACE_PITCH - 2, 250);
  const snapped = traceWalls(room, extractionOf({ mode: "contour", threshold: 160 }), scale);
  const onLine = (v, origin) => Math.abs(((v - origin) / CELL) - Math.round((v - origin) / CELL)) < 1e-9;
  const sides = snapped.walls.filter(({ c }) => Math.hypot(c[2] - c[0], c[3] - c[1]) > CELL);
  check("contour: the room's four sides are traced", sides.length, 4);
  ok("contour: a side near a grid line is snapped onto it", sides.every(({ c }) => (c[0] === c[2] && onLine(c[0], crop.x)) || (c[1] === c[3] && onLine(c[1], crop.y))));

  // A floor island holding a rock blob: once the island is dropped, the blob
  // is part of the rock framing the plan, so a second point on it is refused.
  const islanded = canvas(50);
  islanded.cells(2, 2, 8, 6, 250);
  islanded.cells(12, 3, 14, 5, 250);
  islanded.rect(12.8 * TRACE_PITCH, 3.8 * TRACE_PITCH, 13.6 * TRACE_PITCH, 4.6 * TRACE_PITCH, 50);
  const roomOnly = canvas(50);
  roomOnly.cells(2, 2, 8, 6, 250);
  const both = traceWalls(islanded, extractionOf({ mode: "contour", threshold: 160, corrections: [
    { at: [crop.x + 12.3 * CELL, crop.y + 3.3 * CELL], drop: "island" },
    { at: [crop.x + 13.2 * CELL, crop.y + 4.2 * CELL], drop: "island" },
  ] }), scale);
  check("contour: a blob an earlier drop joined to the framing rock is refused",
    [both.digest.islandsDropped, both.digest.islandsRefused, wallLength(both.walls).toFixed(6)],
    [1, 1, wallLength(traceWalls(roomOnly, extractionOf({ mode: "contour", threshold: 160 }), scale).walls).toFixed(6)]);
}

{
  // A door drawn across a corridor between two rooms, and a light sliver
  // between a room's west wall and a grid line beside it, closed at both ends
  // by rock: both are light rectangles with rock at their ends, and only the
  // door has floor beyond both long sides.
  // Drawn once as described and once mirrored across the diagonal, so a door
  // across a corridor running either way is read.
  const P = TRACE_PITCH;
  const drawPlan = (flip) => {
    const p = canvas(50);
    const R = (x0, y0, x1, y1, v) => (flip ? p.rect(y0, x0, y1, x1, v) : p.rect(x0, y0, x1, y1, v));
    const C = (c0, r0, c1, r1, v) => R(c0 * P, r0 * P, (c1 + 1) * P, (r1 + 1) * P, v);
    C(3, 3, 8, 6, 250);
    C(3, 4, 3, 4, 50);
    R(3.2 * P, 3 * P, 3.2 * P + 1, 4 * P, 110);
    C(9, 5, 11, 5, 250);
    C(12, 3, 15, 7, 250);
    R(10.35 * P, 5 * P, 10.4 * P, 6 * P, 0);
    R(10.6 * P, 5 * P, 10.65 * P, 6 * P, 0);
    return p;
  };
  const plan = drawPlan(false);
  const rec = { mode: "contour", threshold: 160 };
  const out = traceWalls(plan, extractionOf(rec), scale);
  const doorsOf = (o) => o.walls.filter((s) => s.door).map((s) => [((s.c[0] + s.c[2]) / 2 - crop.x) / CELL, ((s.c[1] + s.c[3]) / 2 - crop.y) / CELL]);
  const found = doorsOf(out);
  ok("contour: the door in the corridor is read, the sliver beside the wall is not",
    found.length === 1 && Math.abs(found[0][0] - 10.5) < 0.1 && Math.abs(found[0][1] - 5.5) < 0.1, JSON.stringify(found));
  const across = doorsOf(traceWalls(drawPlan(true), extractionOf(rec), scale));
  ok("contour: mirrored, the door is still read and the sliver still is not",
    across.length === 1 && Math.abs(across[0][0] - 5.5) < 0.1 && Math.abs(across[0][1] - 10.5) < 0.1, JSON.stringify(across));
  // The point lies nearer the corridor's wall than the door; the door goes.
  const dropped = traceWalls(plan, extractionOf({ ...rec, corrections: [{ at: [crop.x + 10.8 * CELL, crop.y + 5.05 * CELL], drop: "door" }] }), scale);
  check("contour: a door dropped by a point near it is gone", [doorsOf(dropped).length, dropped.digest.doorsDropped], [0, 1]);
  check("contour: dropping a door cuts no wall", wallLength(dropped.walls), wallLength(out.walls));
  const missed = traceWalls(plan, extractionOf({ ...rec, corrections: [{ at: [crop.x + 13.5 * CELL, crop.y + 4.5 * CELL], drop: "door" }] }), scale);
  check("contour: a point with no door within half a cell drops nothing", [doorsOf(missed).length, missed.digest.doorsDropped], [1, 0]);
  // A door line drawn aslant between the door's two strokes, short of the
  // corridor's walls, replaces the traced door and reaches both walls.
  const aslant = traceWalls(plan, extractionOf({ ...rec, corrections: [{ line: [crop.x + 10.45 * CELL, crop.y + 5.15 * CELL, crop.x + 10.55 * CELL, crop.y + 5.85 * CELL], is: "door" }] }), scale);
  const leaf = aslant.walls.filter((s) => s.door).map((s) => [(s.c[1] - crop.y) / CELL, (s.c[3] - crop.y) / CELL]);
  ok("contour: a door line short of its walls replaces the traced door and closes against both",
    aslant.digest.doorsReplaced === 1 && leaf.length === 1 && leaf[0][0] > 4.95 && leaf[0][0] <= 5 && leaf[0][1] >= 6 && leaf[0][1] < 6.05, JSON.stringify(leaf));
}

{
  // Two rooms joined by a two-cell corridor.
  const pair = canvas(50);
  pair.cells(2, 3, 6, 7, 250);
  pair.cells(7, 5, 8, 5, 250);
  pair.cells(9, 3, 13, 7, 250);
  const rec = { mode: "contour", threshold: 160 };
  const hid = traceWalls(pair, extractionOf({ ...rec, corrections: [{ cell: [7, 5], is: "secret" }] }), scale);
  const mids = hid.walls.filter((s) => s.door === 2).map(({ c }) => [((c[0] + c[2]) / 2 - crop.x) / CELL, ((c[1] + c[3]) / 2 - crop.y) / CELL]);
  ok("contour: a secret asserted on a cell stands on both its mouths",
    mids.length === 2 && near(mids.map((m) => m[0]).sort(), [7, 8], 0.05) && mids.every((m) => Math.abs(m[1] - 5.5) < 0.05), JSON.stringify(mids));

  const boxed = traceWalls(pair, extractionOf({ ...rec, corrections: [{ box: [9, 3, 12, 6], is: "terrain" }, { edge: [10, 6, "n"], is: "open" }] }), scale);
  const terrain = boxed.walls.filter((s) => s.terrain);
  check("contour: a terrain box's sides survive an edge cut as terrain", [terrain.length, lengthOf(terrain).toFixed(6)], [6, (11 * CELL).toFixed(6)]);

  // The crop's own edge is no wall: a room running off the crop is walled on
  // its other three sides only.
  const edge = canvas(50);
  edge.cells(0, 3, 5, 7, 250);
  const cut = traceWalls(edge, extractionOf(rec), scale);
  ok("contour: no wall runs along the crop's edge", cut.walls.every(({ c }) => !(c[0] === crop.x && c[2] === crop.x)));
  check("contour: a room the crop cuts keeps its other three sides", cut.walls.filter(({ c }) => Math.hypot(c[2] - c[0], c[3] - c[1]) > CELL).length, 3);
}

/* ---------------- hatch mode ---------------- */

{
  // Rock drawn as blocks of hatching parted by channels of paper, round two
  // rooms joined by a corridor a cell wide. Each block's box mean is rock,
  // and each is under a third of a cell, so contour mode takes it for a mark.
  const P = TRACE_PITCH;
  const hatched = canvas(250);
  for (let by = 0; by < H; by += 32) for (let bx = 0; bx < W; bx += 32) for (let y = by; y < by + 24; y += 4) hatched.rect(bx, y, bx + 24, y + 2, 40);
  const rooms = [[2, 3, 6, 9], [7, 5, 9, 5], [10, 2, 16, 11]];
  for (const [c0, r0, c1, r1] of rooms) hatched.cells(c0, r0, c1, r1, 250);
  const rec = { mode: "contour", threshold: 170 };
  check("hatch: contour reads hatching parted by paper as floor", traceWalls(hatched, extractionOf(rec), scale).walls.length, 0);
  const out = traceWalls(hatched, extractionOf({ ...rec, mode: "hatch" }), scale);
  check("hatch: the closed rock rings the rooms and their corridor as one floor", out.digest.loops, 1);
  const [gone] = /** @type {{c: [number, number, number, number]}[]} */ (out.walls);
  const middle = [(gone.c[0] + gone.c[2]) / 2, (gone.c[1] + gone.c[3]) / 2];
  const parted = traceWalls(hatched, extractionOf({ ...rec, mode: "hatch", corrections: [{ at: middle, drop: "wall" }] }), scale);
  const passing = [out, parted].map(({ walls }) => walls.filter(({ c: [x0, y0, x1, y1] }) => {
    const long = Math.hypot(x1 - x0, y1 - y0);
    const along = ((middle[0] - x0) * (x1 - x0) + (middle[1] - y0) * (y1 - y0)) / long;
    return along > 0 && along < long && Math.abs((middle[0] - x0) * (y1 - y0) - (middle[1] - y0) * (x1 - x0)) / long < 0.3 * CELL;
  }).length);
  check("hatch: a wall dropped by its point is gone", passing, [1, 0]);
  // How far a point lies outside every room along either axis, in cells. A
  // room's edge cuts the hatching anywhere, so the paper channel beside it
  // and a block's sliver stay floor, as on a page; the outline lies within
  // a channel and the box mean's reach of the drawn edge.
  const outside = ([x, y]) => Math.min(...rooms.map(([c0, r0, c1, r1]) => {
    const u = (x - crop.x) / CELL;
    const v = (y - crop.y) / CELL;
    return Math.max(0, c0 - u, u - c1 - 1, r0 - v, v - r1 - 1);
  }));
  const far = Math.max(...out.walls.flatMap(({ c }) => [outside([c[0], c[1]]), outside([c[2], c[3]])]));
  ok("hatch: every wall end lies within a channel's reach of a room's or the corridor's outline", far < 0.4, `${far.toFixed(3)} cell`);
  const len = wallLength(out.walls);
  ok("hatch: the outline runs the rooms' and the corridor's length", Math.abs(len - 62 * CELL) < 0.12 * 62 * CELL, `${len.toFixed(1)} vs ${62 * CELL}`);
  ok("hatch: the hatching beside the crop's edge is rock, not floor", out.walls.every(({ c }) => !((c[0] - crop.x) * scale < P / 2 || (c[1] - crop.y) * scale < P / 2)));

  // A grid of small dark marks on the second room's floor, closer together
  // than the closing reaches: each is a speck, so they never close into a block.
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) hatched.rect(12.5 * P + i * 16, 5.5 * P + j * 16, 12.5 * P + i * 16 + 9, 5.5 * P + j * 16 + 9, 40);
  const marked = traceWalls(hatched, extractionOf({ ...rec, mode: "hatch" }), scale);
  const deep = ([x, y]) => (x - crop.x) / CELL > 10.5 && (x - crop.x) / CELL < 16.5 && (y - crop.y) / CELL > 2.5 && (y - crop.y) / CELL < 11.5;
  ok("hatch: marks on a floor are no wall", marked.digest.loops === 1 && marked.walls.every(({ c }) => !(deep([c[0], c[1]]) || deep([c[2], c[3]]))), `${marked.digest.loops} loops`);
}

/* ---------------- stroke mode ---------------- */

{
  // Dark wall strokes on a light floor, as the importer's render draws them.
  // An odd width centres each stroke on its lattice line.
  const P = TRACE_PITCH;
  const t = 9;
  const drawHouse = () => {
    const c = canvas(235);
    const pen = (c0, r0, c1, r1) => c.rect(c0 * P - t / 2, r0 * P - t / 2, c1 * P + t / 2, r1 * P + t / 2, 40);
    pen(3, 3, 12, 3);
    pen(3, 10, 12, 10);
    pen(3, 3, 3, 10);
    pen(12, 3, 12, 10);
    c.rect(6 * P, 6.2 * P, 6.8 * P, 6.32 * P, 40); // a bench: long enough to thin to a path, too short to be a wall
    return { ...c, pen };
  };
  const house = drawHouse();
  const line = house.pen;
  const rec = { mode: "stroke", threshold: 80 };
  const out = traceWalls(house, extractionOf(rec), scale);
  const len = wallLength(out.walls);
  ok("stroke: the walls run the drawn outline's length", Math.abs(len - 32 * CELL) < 0.08 * 32 * CELL, `${len.toFixed(1)} vs ${32 * CELL}`);
  const nearOutline = ([x, y]) => {
    const u = (x - crop.x) / CELL;
    const v = (y - crop.y) / CELL;
    return (Math.abs(u - 3) < 0.15 || Math.abs(u - 12) < 0.15 || Math.abs(v - 3) < 0.15 || Math.abs(v - 10) < 0.15);
  };
  ok("stroke: every wall end lies on the drawn outline", out.walls.every(({ c }) => nearOutline([c[0], c[1]]) && nearOutline([c[2], c[3]])));
  ok("stroke: a compact mark is no wall", out.walls.every(({ c }) => !(Math.abs((c[0] - crop.x) / CELL - 6.4) < 0.6 && Math.abs((c[1] - crop.y) / CELL - 6.26) < 0.3)));

  const doored = traceWalls(house, extractionOf({ ...rec, corrections: [{ edge: [3, 5, "w"], is: "door" }] }), scale);
  const doors = doored.walls.filter((s) => s.door);
  ok("stroke: an edge asserted a door is one cell of door", doors.length === 1 && near([...doors[0].c].sort((a, b) => a - b), [crop.x + 3 * CELL, crop.x + 3 * CELL, crop.y + 5 * CELL, crop.y + 6 * CELL].sort((a, b) => a - b), 0.02 * CELL), JSON.stringify(doors));
  const throughDoor = doored.walls.filter((s) => !s.door && Math.abs(s.c[0] - (crop.x + 3 * CELL)) < 2 && Math.abs(s.c[2] - (crop.x + 3 * CELL)) < 2)
    .some((s) => Math.min(s.c[1], s.c[3]) < crop.y + 5.5 * CELL && Math.max(s.c[1], s.c[3]) > crop.y + 5.5 * CELL);
  ok("stroke: no traced wall still runs through the asserted door", !throughDoor);
  ok("stroke: the cut keeps the wall either side of the door", Math.abs(wallLength(doored.walls) - (len - CELL)) < 0.05 * CELL * 32);

  const gap = traceWalls(house, extractionOf({ ...rec, corrections: [{ cell: [7, 3], is: "open" }] }), scale);
  ok("stroke: a cell asserted open cuts the wall crossing it", wallLength(gap.walls) < len - 0.5 * CELL);
  const outlineKept = traceWalls(house, extractionOf({ ...rec, corrections: [{ at: [crop.x + 3 * CELL, crop.y + 6 * CELL], drop: "island" }] }), scale);
  check("stroke: a point on the outline is refused, for the outline is the plan",
    [outlineKept.digest.islandsRefused, outlineKept.walls.length], [1, out.walls.length]);
  line(5, 12, 9, 12); // a separate stroke, long enough to trace
  const fenced = wallLength(traceWalls(house, extractionOf(rec), scale).walls);
  ok("stroke: a separate stroke traces as walls", fenced > len + 3 * CELL, `${fenced.toFixed(1)} vs ${len.toFixed(1)}`);
  const markDropped = traceWalls(house, extractionOf({ ...rec, corrections: [{ at: [crop.x + 7 * CELL, crop.y + 12 * CELL], drop: "island" }] }), scale);
  check("stroke: a point on the separate stroke drops it alone", [markDropped.digest.islandsDropped, wallLength(markDropped.walls).toFixed(6)], [1, len.toFixed(6)]);
  const raised = traceWalls(house, extractionOf({ ...rec, corrections: [{ box: [5, 5, 8, 8], is: "terrain" }] }), scale);
  check("stroke: a terrain box is its four sides", [raised.digest.terrain, lengthOf(raised.walls.filter((s) => s.terrain))], [4, 12 * CELL]);

  // A door drawn as a box of paper across a wall, closed by a thin outline;
  // two such boxes end to end, a bar apart, are one box split by its bar.
  const doorway = drawHouse();
  const box = (x0, x1, y0, y1) => {
    doorway.rect(x0 - 2, y0 - 2, x1 + 2, y1 + 2, 40);
    doorway.rect(x0, y0, x1, y1, 235);
  };
  box(6.1 * P, 6.9 * P, 10 * P - 4, 10 * P + 7); // its centre a pixel and a half inside row 10
  box(6.1 * P, 6.97 * P, 3 * P - 6, 3 * P + 6);
  box(7.03 * P, 7.9 * P, 3 * P - 6, 3 * P + 6);
  const inCells = (x, y) => [(x - crop.x) / CELL, (y - crop.y) / CELL];
  const crosses = (walls, [u, v]) => walls.some(({ c }) => {
    const [ax, ay] = inCells(c[0], c[1]);
    const [bx, by] = inCells(c[2], c[3]);
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const k = l2 ? Math.max(0, Math.min(1, ((u - ax) * dx + (v - ay) * dy) / l2)) : 0;
    return Math.hypot(u - (ax + k * dx), v - (ay + k * dy)) < 0.1;
  });
  const boxed = traceWalls(doorway, extractionOf(rec), scale);
  check("stroke: a drawn box is a door, and a box split by its bar is two", [boxed.digest.boxes, boxed.digest.doors], [{ door: 1, split: 1 }, 3]);
  const single = boxed.walls.filter((s) => s.door && Math.abs(inCells(s.c[0], s.c[1])[1] - 10) < 0.3);
  const span = single.flatMap((s) => [inCells(s.c[0], s.c[1])[0], inCells(s.c[2], s.c[3])[0]]);
  ok("stroke: the door runs its box's length, wall end to wall end",
    single.length === 1 && Math.min(...span) > 5.85 && Math.min(...span) < 6.15 && Math.max(...span) > 6.85 && Math.max(...span) < 7.15, JSON.stringify(span));
  ok("stroke: no plain wall runs through a drawn box", !crosses(boxed.walls.filter((s) => !s.door), [6.5, 10]) && !crosses(boxed.walls.filter((s) => !s.door), [7, 3]));
  const leaves = boxed.walls.filter((s) => s.door && Math.abs(inCells(s.c[0], s.c[1])[1] - 3) < 0.3);
  ok("stroke: a split box's two leaves meet at its bar", leaves.length === 2
  && leaves.every((s) => [inCells(s.c[0], s.c[1]), inCells(s.c[2], s.c[3])].some(([u, v]) => Math.hypot(u - 7, v - 3) < 0.08)));
  const unhung = traceWalls(doorway, extractionOf({ ...rec, corrections: [{ at: [crop.x + 6.5 * CELL, crop.y + 10 * CELL], drop: "door" }] }), scale);
  check("stroke: a door dropped by its point leaves its opening open", [unhung.digest.doorsDropped, unhung.digest.doors, crosses(unhung.walls, [6.5, 10])], [1, 2, false]);
  const hidden = traceWalls(doorway, extractionOf({ ...rec, corrections: [{ cell: [6, 10], is: "secret" }] }), scale);
  check("stroke: a cell names the kind of the drawn door in it", [hidden.digest.secret, hidden.digest.doors, hidden.digest.unplaced], [1, 2, 0]);
  const along = (y) => [crop.x + 6 * CELL, crop.y + y * CELL, crop.x + 7 * CELL, crop.y + y * CELL];
  const restated = traceWalls(doorway, extractionOf({ ...rec, corrections: [{ line: along(10), is: "wall" }] }), scale);
  check("stroke: a wall line along a drawn door replaces it", [restated.digest.doorsReplaced, restated.digest.doors], [1, 2]);
  const beside = traceWalls(doorway, extractionOf({ ...rec, corrections: [{ line: along(10.5), is: "wall" }] }), scale);
  check("stroke: a wall line half a cell off a drawn door leaves it", [beside.digest.doorsReplaced, beside.digest.doors], [0, 3]);

  // A thick wall down from the top to the bottom wall, its box a short reach
  // short of the junction: the stretch between them is wall, not a tine.
  const tee = drawHouse();
  tee.rect(8 * P - 10, 3 * P, 8 * P + 10, 10 * P, 40);
  tee.rect(8 * P - 14, 8.7 * P - 2, 8 * P + 14, 9.5 * P + 2, 40);
  tee.rect(8 * P - 12, 8.7 * P, 8 * P + 12, 9.5 * P, 235);
  const teed = traceWalls(tee, extractionOf(rec), scale);
  const toSeg = (x, y, [ax, ay, bx, by]) => {
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const k = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    return Math.hypot(x - (ax + k * dx), y - (ay + k * dy));
  };
  const gapOf = ([x, y], self) => Math.min(...teed.walls.filter((s) => s !== self).map((s) => toSeg(x, y, s.c)));
  const loose = teed.walls.filter((s) => s.door).flatMap((s) => [[s.c[0], s.c[1]], [s.c[2], s.c[3]]].map((p) => gapOf(p, s)));
  ok("stroke: a door short of a junction meets the wall at both ends", teed.digest.doors === 1 && loose.every((g) => g < 0.02 * CELL), JSON.stringify(loose.map((g) => +(g / CELL).toFixed(3))));

  // A gap cut through the bottom wall at column 7, row by row from the inner
  // face to the outer: as wide at both faces it is a doorway, wider at the
  // outer face it is a window.
  /** @type {(c: ReturnType<typeof canvas>, inner: number, outer: number) => Parameters<typeof traceWalls>[0]} */
  const cutGap = (c, inner, outer) => {
    for (let y = Math.floor(10 * P - t / 2) - 1; y <= Math.ceil(10 * P + t / 2) + 1; y++) {
      const f = Math.max(0, Math.min(1, (y - (10 * P - t / 2)) / t));
      const half = (inner + (outer - inner) * f) / 2;
      c.rect(7 * P - half, y, 7 * P + half, y + 1, 235);
    }
    return c;
  };
  const gapAt = [7, 10];
  const windowed = traceWalls(cutGap(drawHouse(), 16, 32), extractionOf(rec), scale);
  const sees = windowed.walls.filter((s) => s.invisible);
  check("stroke: a gap that splays is one window", [windowed.digest.windows, crosses(sees, gapAt), crosses(windowed.walls.filter((s) => !s.invisible), gapAt)], [1, true, false]);
  const below = traceWalls(cutGap(drawHouse(), 16, 32), { ...extractionOf(rec), travel: "delve" }, scale);
  check("stroke: underground such a gap is wall, which light does not pass", [below.digest.windows, below.walls.some((s) => s.invisible), crosses(below.walls, gapAt)], [0, false, true]);
  const indoors = traceWalls(cutGap(drawHouse(), 16, 32), { ...extractionOf(rec), travel: "delve", windows: true }, scale);
  check("stroke: a building that is delved keeps its window", [indoors.digest.windows, indoors.walls.some((s) => s.invisible)], [1, true]);
  const doorway2 = traceWalls(cutGap(drawHouse(), 16, 16), extractionOf(rec), scale);
  check("stroke: a gap as wide at both faces is a doorway, open", [doorway2.digest.windows, crosses(doorway2.walls, gapAt)], [0, false]);
  check("stroke: a gap that widens by less than the splay is a doorway", traceWalls(cutGap(drawHouse(), 16, 18), extractionOf(rec), scale).digest.windows, 0);
  check("stroke: a splayed gap wider than half a cell is a doorway", traceWalls(cutGap(drawHouse(), 28, 44), extractionOf(rec), scale).digest.windows, 0);
  const corridor = cutGap(drawHouse(), 16, 16);
  for (const side of [-1, 1]) corridor.rect(7 * P + side * 20 - t / 2, 8 * P, 7 * P + side * 20 + t / 2, 10 * P, 40);
  check("stroke: a doorway at the end of a wider corridor is no window", traceWalls(corridor, extractionOf(rec), scale).digest.windows, 0);
  const unglazed = traceWalls(cutGap(drawHouse(), 16, 32), extractionOf({ ...rec, corrections: [{ at: [crop.x + 7 * CELL, crop.y + 10 * CELL], drop: "window" }] }), scale);
  check("stroke: a window dropped by its point leaves its gap as drawn", [unglazed.digest.windows, crosses(unglazed.walls, gapAt)], [0, false]);
  const walled = traceWalls(cutGap(drawHouse(), 16, 32), extractionOf({ ...rec, corrections: [{ line: [crop.x + 6.5 * CELL, crop.y + 10 * CELL, crop.x + 7.5 * CELL, crop.y + 10 * CELL], is: "wall" }] }), scale);
  check("stroke: a line along a window replaces it", [walled.digest.windows, walled.digest.invisible, crosses(walled.walls, gapAt)], [1, 0, true]);
  const hung = cutGap(drawHouse(), 16, 32);
  hung.rect(6.6 * P - 2, 10 * P - 6, 7.4 * P + 2, 10 * P + 6, 40);
  hung.rect(6.6 * P, 10 * P - 4, 7.4 * P, 10 * P + 4, 235);
  const boxedGap = traceWalls(hung, extractionOf(rec), scale);
  check("stroke: a door drawn over a splayed gap covers its splay: a door, and no window", [boxedGap.digest.doors, boxedGap.digest.windows, boxedGap.digest.invisible], [1, 0, 0]);

  // A thick top wall with a notch cut from its inner face down to a slit at
  // its outer face: the window is the slit, and the notch's sides are wall.
  const notched = drawHouse();
  const T = 24;
  notched.rect(3 * P - t / 2, 3 * P - T / 2, 12 * P + t / 2, 3 * P + T / 2, 40);
  for (let y = 3 * P - T / 2; y < 3 * P + T / 2; y++) {
    const half = 2 + (16 * (y - (3 * P - T / 2))) / T;
    notched.rect(7 * P - half, y, 7 * P + half, y + 1, 235);
  }
  const slit = traceWalls(notched, extractionOf(rec), scale);
  const glazed = slit.walls.filter((s) => s.invisible);
  const outer = 3 - T / 2 / P;
  check("stroke: a notch cut to a slit is one window", slit.digest.windows, 1);
  ok("stroke: the notch's window is its slit, at the outer face",
    glazed.length > 0 && glazed.every((s) => lengthOf([s]) < 0.3 * CELL && [s.c[1], s.c[3]].every((y) => Math.abs((y - crop.y) / CELL - outer) < 0.15)),
    JSON.stringify(glazed.map((s) => s.c.map((v) => +v.toFixed(2)))));
  ok("stroke: no wall a sense passes crosses the notch above its slit", !crosses(glazed, [7, 3]));

  // Two round marks a third of a cell apart: neither is a jamb.
  const posts = drawHouse();
  for (const cx of [5 * P, 5 * P + 46]) {
    for (let y = -13; y <= 13; y++) {
      const half = Math.sqrt(169 - y * y);
      posts.rect(cx - half, 7 * P + y, cx + half, 7 * P + y + 1, 40);
    }
  }
  check("stroke: two round marks facing each other are no window", traceWalls(posts, extractionOf(rec), scale).digest.windows, 0);
  // The same, the left one drawn out to a point toward the right: the point's
  // thin cross-section is no measure of the mark's thickness.
  const egg = drawHouse();
  for (let y = -13; y <= 13; y++) {
    const half = Math.sqrt(169 - y * y);
    egg.rect(5 * P - half, 7 * P + y, 5 * P + Math.max(half, 18 * (1 - Math.abs(y) / 13)), 7 * P + y + 1, 40);
    egg.rect(5 * P + 51 - half, 7 * P + y, 5 * P + 51 + half, 7 * P + y + 1, 40);
  }
  check("stroke: a pointed mark facing a round one is no window", traceWalls(egg, extractionOf(rec), scale).digest.windows, 0);

  // A splayed gap, as at row 10, cut through a stroke too short to be jambs.
  const dashes = drawHouse();
  dashes.rect(7 * P - 30, 12 * P - t / 2, 7 * P + 30, 12 * P + t / 2, 40);
  for (let y = Math.floor(12 * P - t / 2) - 1; y <= Math.ceil(12 * P + t / 2) + 1; y++) {
    const half = 8 + 8 * Math.max(0, Math.min(1, (y - (12 * P - t / 2)) / t));
    dashes.rect(7 * P - half, y, 7 * P + half, y + 1, 235);
  }
  check("stroke: a splayed gap between two short marks is no window", traceWalls(dashes, extractionOf(rec), scale).digest.windows, 0);
}

{
  // Partitions drawn four pixels wide inside a house drawn nine: the default
  // opening takes them for the lattice, a stated opening of a pixel keeps them.
  const P = TRACE_PITCH;
  const thin = canvas(235);
  const pen = (c0, r0, c1, r1, t) => thin.rect(c0 * P - Math.floor(t / 2), r0 * P - Math.floor(t / 2), c1 * P + Math.ceil(t / 2), r1 * P + Math.ceil(t / 2), 40);
  pen(3, 3, 12, 3, 9);
  pen(3, 10, 12, 10, 9);
  pen(3, 3, 3, 10, 9);
  pen(12, 3, 12, 10, 9);
  for (const c of [6, 9]) pen(c, 3, c, 10, 4);
  const rec = { mode: "stroke", threshold: 80 };
  const partitions = (o) => o.walls.filter(({ c }) => [6, 9].some((k) => Math.abs((c[0] - crop.x) / CELL - k) < 0.15 && Math.abs((c[2] - crop.x) / CELL - k) < 0.15));
  const plain = traceWalls(thin, extractionOf(rec), scale);
  check("stroke: the default opening takes a four-pixel partition away", partitions(plain).length, 0);
  check("stroke: an opening stated at the default traces the same walls", traceWalls(thin, extractionOf({ ...rec, opening: 0.03 }), scale).walls, plain.walls);
  const kept = traceWalls(thin, extractionOf({ ...rec, opening: 0.02 }), scale);
  ok("stroke: a stated opening of a pixel keeps both partitions, wall to wall",
    [6, 9].every((k) => Math.abs(lengthOf(partitions(kept).filter(({ c }) => Math.abs((c[0] - crop.x) / CELL - k) < 0.15)) - 7 * CELL) < 0.3 * CELL), JSON.stringify(partitions(kept).map((s) => s.c)));
  ok("an opening is stroke mode's alone", wallsProblems({ mode: "grid", threshold: 160, opening: 0.02 }, extractionOf(fine)).some((p) => p.includes("stroke mode only")));
  ok("an opening is a small share of the cell", wallsProblems({ ...rec, opening: 0.5 }, extractionOf(fine)).some((p) => /walls.opening/.test(p)));
}

{
  // A double door drawn as two slivers of paper in a thin outline, set in a gap
  // of the top wall: each leaf is under the area a box alone may have, so it is
  // read only beside its other leaf across the bar. A lone sliver of the same
  // size in a second gap is no door.
  const P = TRACE_PITCH;
  const t = 9;
  const house = canvas(235);
  const pen = (c0, r0, c1, r1) => house.rect(c0 * P - t / 2, r0 * P - t / 2, c1 * P + t / 2, r1 * P + t / 2, 40);
  pen(3, 10, 12, 10);
  pen(3, 3, 3, 10);
  pen(12, 3, 12, 10);
  pen(3, 3, 7.9, 3);
  pen(8.9, 3, 12, 3);
  pen(10.4, 3, 10.4, 3);
  const leaf = (x0, x1) => house.rect(x0, 3 * P - 2, x1, 3 * P + 2, 235);
  const rim = (x0, x1) => {
    house.rect(x0, 3 * P - 4, x1, 3 * P - 2, 40);
    house.rect(x0, 3 * P + 2, x1, 3 * P + 4, 40);
  };
  rim(7.9 * P, 8.9 * P);
  leaf(7.9 * P + 2, 7.9 * P + 17);
  leaf(7.9 * P + 21, 7.9 * P + 36);
  house.rect(7.9 * P + 17, 3 * P - 4, 7.9 * P + 21, 3 * P + 4, 40);
  const sliver = traceWalls(house, extractionOf({ mode: "stroke", threshold: 80 }), scale);
  const topDoors = sliver.walls.filter((s) => s.door && Math.abs((s.c[1] - crop.y) / CELL - 3) < 0.3);
  ok("stroke: two slivers under a box's area, a bar apart, are one split door",
    sliver.digest.boxes.split === 1 && topDoors.length === 2, JSON.stringify([sliver.digest.boxes, topDoors.length]));
}

{
  // A door asserted on a rock cell between two rooms: the outline walls both
  // its mouths, and the door would sit on a wall. The mouths are cut over the
  // cell's width, its flanks stand, and the outline elsewhere is as traced.
  const rooms = canvas(50);
  rooms.cells(3, 3, 8, 6, 250);
  rooms.cells(3, 8, 8, 11, 250);
  const rec = { mode: "contour", threshold: 160 };
  const closed = traceWalls(rooms, extractionOf(rec), scale);
  const opened = traceWalls(rooms, extractionOf({ ...rec, corrections: [{ cell: [5, 7], is: "door" }] }), scale);
  /** @type {(o: ReturnType<typeof traceWalls>) => ReturnType<typeof traceWalls>["walls"]} */
  const plain = (o) => o.walls.filter((s) => !s.door);
  const covers = (walls, u, v) => walls.some(({ c }) => {
    const [ax, ay, bx, by] = [(c[0] - crop.x) / CELL, (c[1] - crop.y) / CELL, (c[2] - crop.x) / CELL, (c[3] - crop.y) / CELL];
    return Math.abs(ay - v) < 0.05 && Math.abs(by - v) < 0.05 && Math.min(ax, bx) <= u && Math.max(ax, bx) >= u;
  });
  ok("contour: a door asserted on a rock cell is walled on both mouths before it opens", covers(plain(closed), 5.5, 7) && covers(plain(closed), 5.5, 8));
  ok("contour: its two mouths are open", !covers(plain(opened), 5.5, 7) && !covers(plain(opened), 5.5, 8));
  check("contour: the outline beside the mouths is kept", [covers(plain(opened), 4.5, 7), covers(plain(opened), 7.5, 8)], [true, true]);
  const door = opened.walls.filter((s) => s.door);
  ok("contour: the door lies across the cell, closed against its flanks", door.length === 1 && near(door[0].c, [crop.x + 5 * CELL, crop.y + 7.5 * CELL, crop.x + 6 * CELL, crop.y + 7.5 * CELL], 0.5), JSON.stringify(door.map((s) => s.c)));
  ok("contour: the outline's length is its old length less two mouths plus two flanks", Math.abs(lengthOf(plain(opened)) - lengthOf(plain(closed))) < 1e-6,
    `${lengthOf(plain(opened))} vs ${lengthOf(plain(closed))}`);
  const secret = traceWalls(rooms, extractionOf({ ...rec, corrections: [{ cell: [5, 7], is: "secret" }] }), scale);
  check("contour: a secret door on a rock cell is its two halves, with the mouths cut under them",
    [secret.walls.filter((s) => s.door === 2).length, covers(plain(secret), 5.5, 7), covers(plain(secret), 5.5, 8)], [2, false, false]);
}

{
  // A door's box in a corridor cell, its outline heavy, can close a ring of
  // its own about its centre; a ring that holds ink just inside its stroke is
  // no label, and masking it would read the throat open. A circled label in a
  // room beside it keeps its ring.
  const P = TRACE_PITCH;
  const p = canvas(60);
  p.cells(2, 2, 6, 6, 255);
  p.cells(7, 4, 9, 4, 255);
  p.cells(10, 2, 14, 6, 255);
  const mx = 8.5 * P;
  const my = 4.5 * P;
  p.rect(mx - 21, my - 21, mx + 21, my + 21, 0); // the box's outline
  p.rect(mx - 15, my - 15, mx + 15, my + 15, 255); // the box's paper
  const lx = 12.5 * P;
  const ly = 4.5 * P;
  for (let y = Math.round(ly - 30); y < ly + 30; y++) {
    for (let x = Math.round(lx - 30); x < lx + 30; x++) if (Math.abs(Math.hypot(x - lx, y - ly) - 24) < 2.2) p.gray[y * W + x] = 0;
  }
  const out = traceWalls(p, extractionOf({ mode: "grid", threshold: 95 }), scale);
  check("grid: a door box's ring is no label and a circled label's is", out.digest.labels, 1);
  check("grid: the throat in a box that closes a ring of its own is read as a door", out.digest.throats.door, 1);
}

/* ---------------- a plan of storeys ---------------- */

{
  // Two storeys sixteen cells apart down the page, each a room of its own; a
  // wall line drawn across the upper storey's room is a correction in its
  // own crop's page points.
  const up = { x: crop.x, y: crop.y + 16 * CELL };
  const ground = canvas(50);
  ground.cells(2, 2, 6, 6, 250);
  const upper = canvas(50);
  upper.cells(10, 3, 15, 9, 250);
  const split = { line: [up.x + 12 * CELL, up.y + 3 * CELL, up.x + 12 * CELL, up.y + 10 * CELL], is: "wall" };
  const rec = { mode: "contour", threshold: 160, corrections: [split] };
  const storeyed = extractionOf(rec, { levels: [up] });
  check("a plan of storeys with a line in a storey's crop holds", wallsProblems(rec, storeyed), []);
  const out = traceStoreys([ground, upper], storeyed, scale);
  check("storeys: each wall is tagged with its storey", [...new Set(out.walls.map((s) => s.storey))], [0, 1]);
  const alone = (image, corrections = []) => traceWalls(image, extractionOf({ ...rec, corrections }), scale).walls;
  check("storeys: the first storey's walls are its own trace's", out.walls.filter((s) => s.storey === 0).map(({ c, door }) => ({ c, door })), alone(ground));
  check("storeys: a storey above is carried into the first's page points, its own correction with it",
    out.walls.filter((s) => s.storey === 1).map(({ c, door }) => ({ c, door })),
    alone(upper, [{ line: split.line.map((v, k) => v - (k % 2 ? up.y - crop.y : 0)), is: "wall" }]));
  ok("storeys: a storey's correction is drawn on it alone", out.walls.every((s) => !(s.storey === 0 && Math.abs(s.c[0] - (crop.x + 12 * CELL)) < 0.01)));
  check("storeys: the digest sums the storeys", [out.digest.storeys, out.digest.loops, out.digest.corrections], [2, 2, 1]);
  let refused = "";
  try {
    traceWalls(ground, storeyed, scale);
  } catch (error) {
    refused = error.message;
  }
  ok("storeys: traceWalls refuses a plan of storeys", refused.includes("storey by storey"));
  refused = "";
  try {
    traceStoreys([ground], storeyed, scale);
  } catch (error) {
    refused = error.message;
  }
  ok("storeys: a render is owed for each storey", refused.includes("one render of each"));

  ok("storeys: a cell names no storey", wallsProblems({ ...rec, corrections: [{ cell: [3, 3], is: "floor" }] }, storeyed).some((p) => p.includes("names no storey")));
  ok("storeys: a line between two storeys' crops is refused",
    wallsProblems({ ...rec, corrections: [{ line: [crop.x + CELL, crop.y + CELL, up.x + CELL, up.y + CELL], is: "wall" }] }, storeyed).some((p) => p.includes("no one storey's crop")));
  ok("storeys: two storeys' crops may not overlap", wallsProblems(rec, extractionOf(rec, { levels: [{ x: crop.x, y: crop.y + 5 * CELL }] })).some((p) => p.includes("overlap")));
  const lattice = wallLattice(storeyed);
  check("storeys: the cap counts every storey's cells", correctionCap(lattice, 2), 2 * correctionCap(lattice));
  const drawn = Array.from({ length: correctionCap(lattice) + 1 }, (_, i) => [up.x + (2 + (i % 15)) * CELL, up.y + (2 + Math.floor(i / 15)) * CELL]).map(([x, y]) => ({ line: [x, y, x + 2, y], is: "wall" }));
  ok("storeys: corrections past one storey's cap and within two storeys' hold", wallsProblems({ ...rec, corrections: drawn }, storeyed).every((p) => !p.includes("over the cap")));
}

/* ---------------- refusals ---------------- */

let threw = "";
try {
  traceWalls(plan, extractionOf({ mode: "grid", threshold: 0 }), scale);
} catch (error) {
  threw = error.message;
}
ok("an extraction the checks refuse is not traced", threw.includes("threshold"));
threw = "";
try {
  traceWalls({ gray: new Uint8Array(10), width: W, height: H }, extractionOf(fine), scale);
} catch (error) {
  threw = error.message;
}
ok("a render of the wrong size is not traced", threw.includes("stated size"));

/* ---------------- into the scene ---------------- */

{
  // Turned a quarter, the walls turn with the picture: a point on the crop's
  // top-right corner lands at the picture's top-left.
  const extraction = extractionOf(fine, { turn: 1 });
  const frame = sceneFrame(extraction, { pixelsPerPoint: 10 });
  const rows = wallSources([{ c: [crop.x + crop.w, crop.y, crop.x + crop.w, crop.y + CELL], door: 2 }, { c: [crop.x, crop.y, crop.x + 0.01, crop.y], door: 0 }], frame);
  check("walls are carried through the picture's frame and rounded", rows, [{ c: [0, 0, 100, 0], door: 2 }]);
  check("a terrain wall carries core's terrain senses and no door",
    wallSources([{ c: [crop.x + crop.w, crop.y, crop.x + crop.w, crop.y + CELL], door: 0, terrain: true }], frame),
    [{ c: [0, 0, 100, 0], door: 0, light: 10, sight: 10, sound: 10, move: 20 }]);
  check("an invisible wall carries core's invisible senses and no door",
    wallSources([{ c: [crop.x + crop.w, crop.y, crop.x + crop.w, crop.y + CELL], door: 0, invisible: true }], frame),
    [{ c: [0, 0, 100, 0], door: 0, light: 0, sight: 0, sound: 0, move: 20 }]);
  const onStoreys = [0, 1].map((storey) => ({ c: [crop.x + crop.w, crop.y, crop.x + crop.w, crop.y + CELL], door: 0, storey }));
  check("a storey's wall stands on its storey's level alone",
    wallSources(onStoreys, frame, ["levelAAAAAAAAAAA", "storey0000000001"]).map((s) => s.levels), [["levelAAAAAAAAAAA"], ["storey0000000001"]]);
  ok("a wall of a map of one storey states no level, so core stands it on every one", wallSources(onStoreys, frame).every((s) => !("levels" in s)));

  const level = { id: "levelAAAAAAAAAAA", name: "Level" };
  const walled = sceneData({ id: "zz1.map", book: "zz1", name: "Map", extraction, src: "a.webp", level, walls: rows, pixelsPerPoint: 10, indoorName: "Indoors" });
  check("a walled map is dark and locked so, seen by token vision, its fog each user's own, with no weather",
    [walled.tokenVision, walled.fog, walled.environment, walled.weather, walled.walls.length],
    [true, { mode: 1 }, { darknessLevel: 1, darknessLock: true, globalLight: { enabled: false } }, "", 1]);
  check("a walled map is roofed: one region over its picture, drawn on the Regions layer, keeping weather out", walled.regions, [{
    name: "Indoors", visibility: 0, locked: true,
    shapes: [{ type: "rectangle", x: 0, y: 0, width: walled.width, height: walled.height, rotation: 0, hole: false }],
    behaviors: [{ type: "suppressWeather", name: "Indoors", system: {} }],
    flags: { [MODULE_ID]: { cookbook: { indoors: true } } },
  }]);
  const quarter = { name: "Q", shapes: [], behaviors: [], flags: { [MODULE_ID]: { cookbook: { place: "zz1.q" } } } };
  const padded = sceneData({ id: "zz1.map", book: "zz1", name: "Map", extraction, src: "a.webp", level, walls: rows, pixelsPerPoint: 10, regions: [quarter], canvas: { width: 900, height: 700 } });
  check("the roof comes after the map's own regions and spans the padded canvas it is given",
    [padded.regions.length, padded.regions[0], padded.regions[1].shapes[0].width, padded.regions[1].shapes[0].height], [2, quarter, 900, 700]);
  const storeyed = sceneData({ id: "zz1.map", book: "zz1", name: "Map", extraction, src: "a.webp", level, walls: rows, pixelsPerPoint: 10, storeys: [{ src: "b.webp", name: "Storey 2" }] });
  check("on a plan of storeys the roof stands on every storey's level", storeyed.regions.at(-1).levels, ["levelAAAAAAAAAAA", "storey0000000001"]);
  ok("on a map of one storey it states no level, so core stands it on every one", !("levels" in walled.regions[0]));
  const again = sceneData({ id: "zz1.map", book: "zz1", name: "Map", extraction, src: "a.webp", level, walls: rows, pixelsPerPoint: 10 });
  again.environment.darknessLevel = 0;
  ok("each walled map gets its own copy of the sight fields", walled.environment.darknessLevel === 1);
  const bare = sceneData({ id: "zz1.map", book: "zz1", name: "Map", extraction, src: "a.webp", level, pixelsPerPoint: 10 });
  check("a map without walls is outdoors: sight off, no light, lock or weather stated, and no roof",
    [bare.tokenVision, bare.fog, bare.environment, bare.weather, bare.regions, bare.walls], [false, { mode: 0 }, undefined, undefined, [], []]);
  const roofed = withWorldIds({ regions: [quarter, walled.regions[0]] }, null, "zz1.adventure");
  const heldRoof = { _id: "heldSceneAAAAAAA", regions: [{ ...walled.regions[0], _id: "heldRoofAAAAAAAA", behaviors: [{ ...walled.regions[0].behaviors[0], _id: "heldRoofBhvAAAAA" }] }] };
  const rebuilt = withWorldIds({ regions: [quarter, walled.regions[0]] }, heldRoof, "zz1.adventure");
  check("a rebuilt map's roof keeps the world copy's id and its behaviour's, beside a quarter that takes a seeded one",
    [rebuilt.regions[1]._id, rebuilt.regions[1].behaviors[0]._id, rebuilt.regions[0]._id], ["heldRoofAAAAAAAA", "heldRoofBhvAAAAA", roofed.regions[0]._id]);

  const first = withWorldIds({ walls: [{ c: [0, 0, 100, 0], door: 0 }, { c: [0, 0, 100, 0], door: 0 }] }, null, "zz1.adventure");
  const ids = first.walls.map((w) => w._id);
  ok("each wall takes an id, two equal walls two ids", ids.every((id) => /^[A-Z0-9]{16}$/i.test(id)) && ids[0] !== ids[1]);
  check("the ids are the same on a rebuild", withWorldIds({ walls: [{ c: [0, 0, 100, 0], door: 0 }, { c: [0, 0, 100, 0], door: 0 }] }, null, "zz1.adventure").walls.map((w) => w._id), ids);
  const held = { _id: "heldSceneAAAAAAA", walls: [{ _id: "heldWallAAAAAAAA", c: [0, 0, 100, 0], door: 0 }] };
  check("a wall the world copy holds keeps that copy's id", withWorldIds({ walls: [{ c: [0, 0, 100, 0], door: 0 }] }, held, "zz1.adventure").walls[0]._id, "heldWallAAAAAAAA");
}

{
  // Two tinted rooms on blank paper parted by a thin wall, a letter on the floor and one drawn against a wall, and a third room apart that no place names.
  const P = TRACE_PITCH;
  const inked = canvas(255);
  for (const [x0, y0, x1, y1] of [[3, 3, 7, 7], [7.4, 3, 11, 7], [14, 9, 17, 12]]) {
    inked.rect(x0 * P - 4, y0 * P - 4, x1 * P + 4, y1 * P + 4, 40);
    inked.rect(x0 * P, y0 * P, x1 * P, y1 * P, 225);
  }
  inked.rect(4.5 * P, 4.5 * P, 5.1 * P, 5 * P, 40);
  inked.rect(9 * P, 3 * P, 9.6 * P, 3.6 * P, 40);
  const at = (x, y) => [crop.x + x * CELL, crop.y + y * CELL];
  const rec = { mode: "hatch", threshold: 110, paper: 248, built: "straight", floor: "places", corrections: [{ at: at(7.2, 5.5), is: "door" }, { paint: [...at(9.2, 3.35), ...at(9.4, 3.35)], as: "floor", wide: 0.8 }] };
  const read = traceWalls(inked, extractionOf(rec, { places: [{ id: "zz1.locA", at: at(6, 6) }, { id: "zz1.locB", at: at(10, 6) }] }), scale);
  const plain = read.walls.filter((s) => !s.door);
  const ends = read.walls.flatMap(({ c }) => [`${c[0]},${c[1]}`, `${c[2]},${c[3]}`]);
  check("paper: a door named by a point stands in the wall drawn there", [read.digest.doorsUnread, read.walls.filter((s) => s.door).map(({ c }) => Math.round((c[0] - crop.x) / CELL * 5) / 5)], [0, [7.2]]);
  ok("paper: a room no place names is not walled, and no lettering is", plain.every(({ c }) => c[0] < at(12, 0)[0] && [0, 2].every((k) => !(c[k + 1] > at(0, 3.3)[1] && c[k + 1] < at(0, 5.1)[1] && Math.abs(c[k] - at(7.2, 0)[0]) > CELL && c[k] > at(3.3, 0)[0] && c[k] < at(10.7, 0)[0]))), JSON.stringify(plain));
  ok("paper: every wall end meets another", ends.every((e) => ends.filter((o) => o === e).length > 1), JSON.stringify(read.walls));
  const boxed = traceWalls(inked, extractionOf({ ...rec, corrections: [{ line: [...at(6.8, 5.2), ...at(6.8, 5.8)], is: "door" }] }, { places: [{ id: "zz1.locA", at: at(6, 6) }] }), scale);
  ok("paper: the wall behind a door's box opens with the door", boxed.walls.every((s) => s.door || !(s.c[0] === s.c[2] && s.c[0] > at(6.9, 0)[0] && s.c[0] < at(7.5, 0)[0] && Math.min(s.c[1], s.c[3]) < at(0, 5.5)[1] && Math.max(s.c[1], s.c[3]) > at(0, 5.5)[1])) && boxed.walls.some((s) => s.c[0] > at(10, 0)[0]), JSON.stringify(boxed.walls));
  ok("a paint's width is at most three cells", wallsProblems({ ...rec, corrections: [{ ...rec.corrections[1], wide: 4 }] }, extractionOf(rec)).some((p) => p.includes(".wide must")));
}

{
  // A lower passage runs down under an upper room, its sides dashed across the room; a stub, a near miss and a door in pixels.
  const P = TRACE_PITCH;
  const inked = canvas(255);
  const pen = 4 / P;
  inked.rect((7 - pen) * P, (2 - pen) * P, (9 + pen) * P, (13 + pen) * P, 40);
  inked.rect((3 - pen) * P, (6 - pen) * P, (13 + pen) * P, (9 + pen) * P, 40);
  inked.rect(7 * P, 2 * P, 9 * P, 5.9 * P, 225);
  inked.rect(7 * P, 9.1 * P, 9 * P, 13 * P, 225);
  inked.rect(3 * P, 6 * P, 13 * P, 9 * P, 225);
  for (const x of [7, 9]) for (const y of [6.4, 7.3, 8.2]) inked.rect(x * P - 2, y * P, x * P + 2, (y + 0.4) * P, 40);
  /** @type {(x: number, y: number) => [number, number]} */
  const at = (x, y) => [crop.x + x * CELL, crop.y + y * CELL];
  /** @type {(y0: number) => object} */
  const over = (y0) => ({ paint: [...at(8, y0), ...at(8, y0 + 0.4)], as: "floor", wide: 1.4, storey: 0 });
  const rec = { mode: "hatch", threshold: 110, paper: 248, ink: 110, built: "straight", floor: "places", corrections: [over(5.7), over(8.8), { at: at(7, 7.5), is: "dashes", storey: 0 }, { at: at(9, 7.5), is: "dashes", storey: 0 }] };
  const twoStoreys = extractionOf(rec, { levels: [{ x: crop.x, y: crop.y }], places: [{ id: "zz1.locA", at: at(8, 3) }, { id: "zz1.locB", at: at(4, 8), storey: 1 }] });
  check("storeys on one drawing: the recipe stands", wallsProblems(rec, twoStoreys), []);
  const read = traceStoreys([inked, inked], twoStoreys, scale);
  const spans = [0, 1].map((n) => {
    const xs = read.walls.filter((s) => s.storey === n).flatMap(({ c }) => [c[0], c[2]]);
    return [Math.min(...xs), Math.max(...xs)].map((x) => Math.round((x - crop.x) / CELL));
  });
  check("storeys on one drawing: the passage keeps to its dashes and the room crosses it whole", [read.digest.dashesUnread, spans], [0, [[7, 9], [3, 13]]]);

  /** @type {(...c: number[]) => {c: number[], door: number}} */
  const row = (...c) => ({ c, door: 0 });
  const loose = [row(0, 0, 100, 0), row(100, 0, 100, 100), row(100, 100, 0, 100), row(0, 100, 0, 12), row(50, 0, 50, 20), row(100, 0, 130, 0)];
  const shut = tightWalls(loose, 70);
  check("a wall that stops short is carried to its corner, and a stub on a wall goes", [wallGaps(loose, 70).length > 0, wallGaps(shut, 70), shut.some(({ c }) => c[1] === 20 || c[3] === 20)], [true, [], false]);
  /** @type {(...c: number[]) => {c: number[], door: number}} */
  const hung = (...c) => ({ c, door: 1 });
  const crossed = [row(0, 0, 40, 0), hung(40, 0, 60, 0), row(40, 0, 60, 0), row(60, 0, 100, 0), row(40, 0, 45, 14), row(0, 0, 0, 100), row(100, 0, 100, 100), row(0, 100, 100, 100)];
  check("no wall stands under a door or runs from jamb to jamb", tightWalls(crossed, 70).filter(({ c, door: hinged }) => !hinged && c.every((v, n) => (n % 2 ? v < 100 : v >= 40 && v <= 60))), []);

  // Two rooms and the ground behind a way out, every door open.
  const frame = { x: -20, y: -20, w: 240, h: 140 };
  const twoRooms = [row(0, 0, 200, 0), row(200, 0, 200, 100), row(200, 100, 0, 100), row(0, 100, 0, 0), row(100, 0, 100, 40), hung(100, 40, 100, 60), row(100, 60, 100, 100)];
  /** @type {(x0: number, x1: number) => [number, number][][]} */
  const ring = (x0, x1) => [[[x0, 0], [x1, 0], [x1, 100], [x0, 100]]];
  const places = [{ id: "west", rings: ring(0, 100) }, { id: "east", rings: ring(100, 200) }];
  const wayIn = [{ x0: 10, y0: 40, x1: 30, y1: 60 }];
  /** @type {(rows: typeof twoRooms) => object} */
  const open = (rows) => {
    const { barred, stray, cut } = stillShut(rows, { crop: frame, cell: 20, places, past: () => false, ways: wayIn, outdoors: false });
    return [barred.length, stray.length, cut];
  };
  check("open, a door leads through, one with a wall behind it does not, and one in the rock is named", [open(twoRooms), open([...twoRooms, row(104, 0, 104, 100)]), open([...twoRooms, hung(-15, 40, -15, 60)])], [[0, 0, []], [1, 0, ["east"]], [0, 1, []]]);
  const west = places.slice(0, 1);
  const behind = [{ x0: 150, y0: 40, x1: 170, y1: 60 }];
  check("the ground behind a way out is known by its box and by no place's floor", [behindWays(twoRooms, frame, 20, west, behind)([200, 0, 200, 100]), behindWays(twoRooms, frame, 20, places, behind)([200, 0, 200, 100])], [true, false]);
}

if (failed) {
  console.error(`\nwall-trace: ${failed} failure(s)`);
  process.exit(1);
}
console.error("wall-trace: OK");
