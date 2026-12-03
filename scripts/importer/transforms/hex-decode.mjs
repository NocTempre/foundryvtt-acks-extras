/**
 * Stage 2 transform: a region picture read into terrain. `hexFrame` lays the
 * output's cells over one picture, `decodeHexMap` reads a recipe's points off
 * the picture's ink inside that frame, and the answer is one key per cell
 * the picture decides, the cells the recipe states, and a report of what was
 * refused and what was left to the default. It opens no file, holds no Foundry
 * global and imports no tap: the picture arrives as a gray raster, and the
 * output, the picture's own scene block and the recipe as plain data.
 *
 * Coordinates and cells:
 * - A recipe's points, regions and outside points are in the OUTPUT's page
 *   points, so one recipe serves every picture laid on the output at any size.
 * - A cell is the output lattice's own (`latticeCell`'s `q`, `r`); lengths are
 *   in cells.
 * - **The image contract.** `image` is `{width, height, gray}`: the picture's
 *   `crop` cut and stood upright (the way `sceneFrame` frames it), one gray byte
 *   per pixel, 0 black to 255 paper, at any pixel size. Pixel `(x, y)` covers
 *   the crop's fraction `(x, y)` to `(x + 1, y + 1)` over the image size, so a
 *   picture file read whole has a crop that is the file.
 *
 * What it guards:
 * - **A frame is a fact of the registers.** `frameCells` needs the output, the
 *   picture's scene block (its `crop`, `turn`, `grid`, `anchor`, and its
 *   `window` where it has one) and nothing else: no pixel. The cells are those
 *   whose centre lies inside the placed crop and inside the placed window.
 * - **The ink level is the page's own.** Dark is the page's 3rd percentile and
 *   paper its 75th; ink is gray at or below a third of the way up. A page whose
 *   paper is under 80 above its dark has no contrast and every point refuses
 *   `no-contrast`.
 * - **A join is read before any other point and shapes the barrier only.** Its
 *   stroke is added to the closed ink floods, inward reads and masses stop at; a
 *   glyph still sees the page's own ink. A join weighs nothing and its length is
 *   reported.
 * - **A stamp names the decode's inputs, never a file's bytes.**
 */
import { hash36 } from "../printed-name.mjs";
import { inCropOf, inputPlacement, latticeCell, placedCrop } from "../scene-binding.mjs";
import { MIN_COVER, closeMask, drawStroke, floodPiece, glyphPiece, inwardField, inwardPiece, isKeyedValue, joinEnds, maskCover, massPiece, nearestPaper, regionCells, statedCells, voteCells } from "./hex-terrain.mjs";

export { closeMask };

/** The version of the decode's rules; a saved decode of another version is stale. */
export const HEX_DECODE_VERSION = 4;

/** The share of the page below which a pixel is the page's dark, the share below which it is paper, and the least gap between them that is contrast. */
const DARK_PERCENTILE = 0.03;
const PAPER_PERCENTILE = 0.75;
const LEAST_CONTRAST = 80;
/** How far up from dark toward paper a gray still counts as ink. */
const INK_REACH = 0.3;
/** How far the ink barrier is closed over gaps, in cells. */
const CLOSING = 0.05;

const SQ3 = Math.sqrt(3) / 2;
const CELL_KEY = 8192;
const CELL_ORIGIN = 4096;
const cellKey = (q, r) => (q + CELL_ORIGIN) * CELL_KEY + (r + CELL_ORIGIN);

/** The crop fraction a picture point stands at after `turn` counter-clockwise quarter turns, from the upright image fraction `(fx, fy)`. */
function cropFraction(turn, fx, fy) {
  if (turn === 1) return [1 - fy, fx];
  if (turn === 2) return [1 - fx, 1 - fy];
  if (turn === 3) return [fy, 1 - fx];
  return [fx, fy];
}

/**
 * The map from an image's continuous pixel coordinates (an edge at 0, so pixel
 * `(x, y)` is centred at `(x + 0.5, y + 0.5)`) to the output's page points, as
 * `{origin, dx, dy}`: a point is `origin + ex * dx + ey * dy`. Built by carrying
 * three image corners through the picture's placement, so the quarter turn and
 * the per-axis scale of `inputPlacement` are never restated.
 */
function imageMap(output, picture, width, height) {
  const { toRef } = inputPlacement(picture, output);
  const turn = (((Number(picture.turn) || 0) % 4) + 4) % 4;
  const { crop } = picture;
  const at = (ex, ey) => {
    const [a, b] = cropFraction(turn, ex / width, ey / height);
    return toRef([crop.x + a * crop.w, crop.y + b * crop.h]);
  };
  const o = at(0, 0);
  const px = at(1, 0);
  const py = at(0, 1);
  return { origin: o, dx: [px[0] - o[0], px[1] - o[1]], dy: [py[0] - o[0], py[1] - o[1]] };
}

/**
 * The cells a picture frames on an output: those whose centre lies inside the
 * picture's placed `crop` and, where its scene block has a `window` (a box in the
 * picture's page points, shaped like `crop`), inside the placed window too.
 * Each is `{q, r, x, y}` with `(x, y)` its centre in output page points.
 * @param {{output: object, picture: object}} args the output's scene block and the picture's (an input's scene block, or a raster entry with its `crop` set to the file)
 * @returns {{q: number, r: number, x: number, y: number}[]} cells in column then row order
 */
export function frameCells({ output, picture }) {
  const box = placedCrop(picture, output);
  const inBox = inCropOf(box);
  const inWindow = picture.window ? inCropOf(placedCrop({ ...picture, crop: picture.window }, output)) : () => true;
  const step = 0.4 * Math.min(output.grid.box.w, output.grid.box.h);
  const seen = new Map();
  for (let y = box.y - step; y <= box.y + box.h + step; y += step) {
    for (let x = box.x - step; x <= box.x + box.w + step; x += step) {
      const c = latticeCell(output.grid, output.turn, [x, y]);
      const key = cellKey(c.q, c.r);
      if (!seen.has(key) && inBox(c.centre[0], c.centre[1]) && inWindow(c.centre[0], c.centre[1])) seen.set(key, { q: c.q, r: c.r, x: c.centre[0], y: c.centre[1] });
    }
  }
  return [...seen.values()].sort((a, b) => a.q - b.q || a.r - b.r);
}

/**
 * A picture's frame on an output: its cells (`frameCells`), `indexOf(q, r)` (-1
 * for a cell the frame does not hold), and, when an `image` is given, the pixel
 * half `raster`: the image size, `cell` (the lattice cell's length in pixels,
 * the mean of the three neighbour distances), `area` (a cell's pixels), `cellOf`
 * (each pixel's frame cell, -1 for none), `pix` (each cell's pixel count) and
 * `toImage` (an output page point to image pixel coordinates, pixel `(x, y)`
 * centred at `(x, y)`).
 * @param {{output: object, picture: object, image?: {width: number, height: number}}} args
 */
export function hexFrame({ output, picture, image = null }) {
  const cells = frameCells({ output, picture });
  const index = new Map(cells.map((c, i) => [cellKey(c.q, c.r), i]));
  const frame = { cells, n: cells.length, indexOf: (q, r) => index.get(cellKey(q, r)) ?? -1, raster: null };
  if (!image) return frame;
  const { width, height } = image;
  const { origin, dx, dy } = imageMap(output, picture, width, height);
  const det = dx[0] * dy[1] - dx[1] * dy[0];
  const toImage = (p) => {
    const ox = p[0] - origin[0];
    const oy = p[1] - origin[1];
    return [(ox * dy[1] - oy * dy[0]) / det - 0.5, (dx[0] * oy - dx[1] * ox) / det - 0.5];
  };
  const perPixel = Math.sqrt(Math.abs(det));
  const { w, h } = output.grid.box;
  const across = output.grid.family === "hexCols" ? [h, Math.hypot(0.75 * w, h / 2)] : [w, Math.hypot(0.75 * h, w / 2)];
  const cell = (across[0] + 2 * across[1]) / 3 / perPixel;
  const cellOf = new Int32Array(width * height).fill(-1);
  const pix = new Int32Array(cells.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ex = x + 0.5;
      const ey = y + 0.5;
      const c = latticeCell(output.grid, output.turn, [origin[0] + ex * dx[0] + ey * dy[0], origin[1] + ex * dx[1] + ey * dy[1]]);
      const i = index.get(cellKey(c.q, c.r));
      if (i !== undefined) { cellOf[y * width + x] = i; pix[i]++; }
    }
  }
  frame.raster = { width, height, cell, area: SQ3 * cell * cell, cellOf, pix, n: cells.length, toImage };
  return frame;
}

/**
 * Where a frame cell's centre falls on the image, in pixel coordinates.
 * @param {{cells: {x: number, y: number}[], raster: {toImage: Function}}} frame a frame built with an image
 * @param {number} i frame cell index
 * @returns {number[]} `[x, y]`
 */
export const cellCentre = (frame, i) => frame.raster.toImage([frame.cells[i].x, frame.cells[i].y]);

/**
 * The ink of a gray image, taken from the page itself: dark is the 3rd
 * percentile, paper the 75th, and ink is gray at or below `dark + 0.3 * (paper -
 * dark)`. A page whose paper is under 80 above its dark has no contrast (`ok`
 * false, no ink).
 * @param {{width: number, height: number, gray: Uint8Array}} image
 * @returns {{ink: Uint8Array, T: number, dark: number, paper: number, ok: boolean}}
 */
export function inkLevel(image) {
  const hist = new Float64Array(256);
  for (const v of image.gray) hist[v]++;
  const n = image.gray.length;
  const percentile = (share) => {
    let sum = 0;
    for (let v = 0; v < 256; v++) { sum += hist[v]; if (sum >= share * n) return v; }
    return 255;
  };
  const dark = percentile(DARK_PERCENTILE);
  const paper = percentile(PAPER_PERCENTILE);
  const ok = paper - dark >= LEAST_CONTRAST;
  const T = dark + INK_REACH * (paper - dark);
  const ink = new Uint8Array(n);
  if (ok) for (let i = 0; i < n; i++) ink[i] = image.gray[i] <= T ? 1 : 0;
  return { ink, T, dark, paper, ok };
}

/**
 * A short key for what a decode was made from: the version, the picture's
 * placement and window, the recipe and the image size. Equal inputs give equal
 * stamps; the key never reads a file's bytes.
 * @param {object} input the picture's scene block (`crop`, `turn`, `grid`, `anchor`, `window`)
 * @param {object} recipe the `country` item read
 * @param {{width: number, height: number}} size the image's pixel size
 * @returns {string}
 */
export function decodeStamp(input, recipe, size) {
  const { crop, turn, grid, anchor, window } = input ?? {};
  return hash36(JSON.stringify([HEX_DECODE_VERSION, crop, turn ?? 0, grid, anchor, window ?? null, recipe, size?.width, size?.height]));
}

/**
 * Read a picture with a recipe. A `join` point is read first and its stroke closes
 * the barrier for every point after it. Then every other point is read in order:
 * a `cell` or a stated `region` states its cells, an exclusion region leaves its
 * cells unread, a point with a `reach` is a glyph, an `at` with a `mode` is read
 * inward or as a mass, and any other `at` is a flood (`floodPiece`, `glyphPiece`,
 * `inwardPiece`, `massPiece`). `recipe.outside` lists page points that lie outside
 * every outline; each moves to the nearest paper within 0.15 cell or is reported
 * `outside-on-nothing` and not used. A refused point with an `else` polygon states
 * that polygon's cells instead. Each refusal is reported with the point's index
 * (`p<index>`), never thrown.
 *
 * A region or cell point with `keyFrom` states its cells with no key yet: each is
 * `{q, r, key: null, by: "keyed", point}` (`point` the point's index in `recipe.points`)
 * for `applyKeys` to resolve from the Judge's copy before any Region is written; a
 * decode never reads a hint, so its stamp and its saved answer hold no key.
 * `cells` holds the cells the read decides, each `{q, r, key, by}` with `key` the
 * terrain of the point that decided it (a ground or an encounter terrain on one)
 * and `by` the kind of point (`stated`, `else`, `flood`, `inward`, `mass`,
 * `glyph`), or `pair` where the recipe's `fine` pairing composed the cell from two
 * grounds' marks (`voteCells`; `report.fine` counts them and lists the cells two
 * pairings claim, which keep their coarse key). The default `ground` is the recipe's, reported apart: the cells nothing
 * paints are listed in `report.defaulted`, the exclusions in `report.excluded`, and
 * neither is in `cells`. `report.joins` lists each join that closed a gap, with the
 * gap's length in cells.
 * @param {{width: number, height: number, gray: Uint8Array}} image see the image contract above
 * @param {object} frame `hexFrame` built with this image's size
 * @param {{points: object[], outside?: number[][], ground?: string, fine?: object[]}} recipe a `scene.country` item
 * @returns {{version: number, cells: object[], ground: string|null, routes: object[], report: object}}
 */
export function decodeHexMap(image, frame, recipe) {
  const { raster } = frame;
  const ink = inkLevel(image);
  const refusals = [];
  const joins = [];
  let strokes = null;
  recipe.points.forEach((p, k) => {
    if (!Array.isArray(p.join)) return;
    const id = `p${k}`;
    const read = joinEnds(raster, ink, raster.toImage(p.join), p.reach);
    if (read.refusal) { refusals.push({ id, kind: "join", at: p.join, refusal: read.refusal, detail: read.detail }); return; }
    strokes ??= new Uint8Array(raster.width * raster.height);
    drawStroke(strokes, raster, read.from, read.to);
    joins.push({ id, at: p.join, cells: read.length });
  });
  if (ink.ok) {
    const shut = strokes ? ink.ink.map((v, i) => v | strokes[i]) : ink.ink;
    ink.bar = closeMask(shut, raster.width, raster.height, Math.round(CLOSING * raster.cell));
  }
  let outside = null;
  if (ink.ok) {
    for (const p of recipe.outside ?? []) {
      const [x, y] = raster.toImage(p);
      const found = nearestPaper(raster, ink.bar, x, y);
      if (!found) { refusals.push({ id: "outside", kind: "outside", at: p, refusal: "outside-on-nothing" }); continue; }
      outside ??= new Uint8Array(raster.width * raster.height);
      outside[found[1] * raster.width + found[0]] = 1;
    }
  }
  const stated = statedCells(frame, recipe);
  const excluded = new Set();
  for (const p of recipe.points) if (p.exclude && Array.isArray(p.region)) for (const i of regionCells(frame, p.region)) excluded.add(i);
  for (const p of recipe.points) {
    if (Array.isArray(p.cell) && frame.indexOf(p.cell[0], p.cell[1]) < 0) refusals.push({ id: `p${recipe.points.indexOf(p)}`, kind: "cell", terrain: p.terrain, at: p.cell, refusal: "cell-outside-frame" });
  }
  const pieces = [];
  const fallback = new Map();
  let field = null;
  recipe.points.forEach((p, k) => {
    if (!Array.isArray(p.at)) return;
    const id = `p${k}`;
    const at = raster.toImage(p.at);
    const glyph = typeof p.reach === "number";
    const kind = glyph ? "glyph" : (p.mode ?? "flood");
    let read;
    if (glyph) read = glyphPiece(raster, ink, at, p.reach);
    else if (p.mode === "inward") {
      if (ink.ok && outside) field ??= inwardField(raster, ink, outside);
      read = inwardPiece(raster, ink, at, { max: p.max, outside, field });
    } else if (p.mode === "mass") read = massPiece(raster, ink, at, { max: p.max, outside });
    else read = floodPiece(raster, ink, at, { max: p.max, outside });
    if (read.refusal) {
      const refused = { id, kind, terrain: p.terrain, at: p.at, refusal: read.refusal, detail: read.detail };
      if (Array.isArray(p.else)) {
        const cells = regionCells(frame, p.else);
        for (const i of cells) fallback.set(i, p.terrain);
        refused.else = cells.length;
      }
      refusals.push(refused);
      return;
    }
    pieces.push({ id, kind, terrain: p.terrain, at: p.at, mask: read.mask, cover: maskCover(raster, read.mask), instances: read.instances });
  });
  const vote = voteCells(frame, { pieces, stated, fallback, excluded, fine: recipe.fine ?? [] });
  return {
    version: HEX_DECODE_VERSION,
    cells: vote.cells,
    ground: recipe.ground ?? null,
    routes: [],
    report: {
      refusals,
      joins,
      pieces: pieces.map((p) => ({ id: p.id, kind: p.kind, terrain: p.terrain, instances: p.instances, cells: frame.cells.filter((c, i) => p.cover[i] >= MIN_COVER).map((c) => [c.q, c.r]) })),
      ink: { ok: ink.ok, level: ink.T },
      stated: [...stated.values()].filter((v) => !isKeyedValue(v)).length,
      defaulted: { ground: recipe.ground ?? null, count: vote.defaulted.length, cells: vote.defaulted },
      excluded: { count: vote.excluded.length, cells: vote.excluded },
      ...(vote.cells.some((c) => c.by === "keyed") ? { keyed: { cells: vote.cells.filter((c) => c.by === "keyed").length } } : {}),
      ...(recipe.fine ? { fine: { composed: vote.cells.filter((c) => c.by === "pair").length, conflicts: vote.conflicts } } : {}),
    },
  };
}
