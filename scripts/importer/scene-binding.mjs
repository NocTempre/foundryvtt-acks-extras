/**
 * Scenes in a settlement book — the Foundry-free half of standing a printed
 * map up as a play surface.
 *
 * A scene extraction is GEOMETRY over one page, in page points with a top-left
 * origin: the crop that becomes the picture, the quarter turns that stand it
 * upright, how many feet one point is worth, each quarter's outline, and where
 * each keyed place stands. It names every place, quarter and table by cookbook
 * id and carries no printed word, so what it draws pays out only over the
 * Judge's own copy of the page.
 *
 * An extraction may also carry a `grid`: one drawn cell's lattice, box and centre,
 * measured off the page like the rest, and what one cell spans. Such a map is
 * built on a Foundry grid whose cells are the drawn ones. A square grid's
 * extraction may carry `walls`, which name how to trace the plan's walls off the
 * Judge's page at import (`wall-trace.mjs`); the walls themselves never ship.
 * A zone row
 * (`kind.sceneZone`) lays one book's rule over another book's extraction as an
 * outline on the target page, and a link row (`kind.sceneLink`) joins boxes on
 * two or more extractions, any book's, as Regions that move a token between them.
 *
 * Everything here is arithmetic and data shapes. The importer supplies the
 * documents (the world's places, the imported tables, the uploaded picture)
 * and does the writing; the compiler and the tests read the same frame and the
 * same checks, so an extraction that drifted from its page fails before a Judge
 * meets it.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { LAIR_KEY, lairForCopy } from "../lib/lair-logic.mjs";
import { sourceStamp } from "../lib/source-stamp.mjs";
import { SCENE_LINK_FLAG, SCENE_PART_FLAG } from "../lib/place-kind.mjs";
import { isKeyedPlace, isMapPlace, isPoiEntry, isRegionSite, keySpacesOf, poiGroupOf } from "./poi-binding.mjs";
import { hash36 } from "./printed-name.mjs";
import { gridTypeFor } from "../battlemap/constants.mjs";
import { coverProblems } from "../battlemap/map-cover-logic.mjs";
import { DOOR_FLAG } from "../formation/constants.mjs";
import { DISTANCE_UNITS } from "../lib/distance-units.mjs";
import { isIndoors } from "../lib/vocab.mjs";
import { wallsProblems } from "./wall-trace.mjs";
import { tightWalls } from "./wall-tight.mjs";
import { pointInRing, storeyProblems } from "./wall-storeys.mjs";
import { polygonArea } from "../formation/zone-layers.mjs";
import { regionColors } from "./region-colors.mjs";
import { LIGHT_KIND_KEYS, lightLook, lightTones } from "../lib/light-kinds.mjs";

export { pointInRing, storeyCrops } from "./wall-storeys.mjs";

/** The register kind a scene extraction is filed under. */
export const SCENE_KIND = "kind.scene";

/** The register kind a zone laid over a scene extraction is filed under. */
export const SCENE_ZONE_KIND = "kind.sceneZone";

/** The register kind a way between two scene extractions is filed under. */
export const SCENE_LINK_KIND = "kind.sceneLink";

/**
 * The Foundry cell size of a gridless scene, in pixels, and of a grid extraction's
 * cell by default. A gridless scene is one cell to a hundred feet unless its
 * extraction declares a `cell`.
 */
const GRID_PIXELS = 100;

/** The lattices an extraction's `grid` may name, as the map stands upright. */
export const EXTRACTION_GRID_FAMILIES = Object.freeze(["hexCols", "hexRows", "square"]);

/** The smallest Foundry cell, in pixels, an extraction's `grid.pixels` may ask for. */
const MIN_GRID_PIXELS = 50;

/** How far apart a probe's two axes may put the scale, as a fraction of the larger, before the fit is refused. */
const SCALE_AGREEMENT = 0.02;

/** The values an encounter zone's `journeyCadence` takes; blank inherits. */
export const ZONE_CADENCES = Object.freeze(["", "entry", "periods"]);

/** Core's `REGION_VISIBILITY.GAMEMASTER`, spelled out because this file loads without Foundry. */
const REGION_VISIBILITY_GAMEMASTER = 1;
/** Core's `REGION_VISIBILITY.LAYER`, spelled out for the same reason: drawn only while the Regions layer is active. */
export const REGION_VISIBILITY_LAYER = 0;

/** The Region behaviour type formation registers as its encounter zone (`encounter-zone.mjs`). */
const ZONE_BEHAVIOR_TYPE = `${MODULE_ID}.encounterZone`;

/** What a map as a whole says of lairs: a plan its page calls a lair is one, and whoever a dungeon's rooms hold throws their own chance (JJ 237). */
function planSays(/** @type {{lair?: boolean}} */ { lair }, /** @type {unknown} */ mapSystem) {
  if (lair) return "in";
  return isIndoors(mapSystem) ? "roll" : "";
}

/** Whether a row states a lair as anything but `true`, or without the shape that carries it. */
function lairMisstated(/** @type {unknown} */ given, /** @type {string} */ shape) {
  const row = /** @type {Record<string, unknown> | undefined} */ (given);
  return row?.["lair"] !== undefined && (row["lair"] !== true || !row[shape]);
}

/** An encounter zone that states whether its ground is a lair, and nothing else. */
const lairZone = (/** @type {string} */ name, /** @type {string} */ lair) => ({ type: ZONE_BEHAVIOR_TYPE, name, system: { lair } });

/** How far a seat's image placement may sit from the extraction's, in points, and still be the same page. */
export const PLACEMENT_TOLERANCE = 1.5;

/** How wide a place's token is drawn, in grid cells. Half a cell reads as a pin, not a building. */
export const PLACE_TOKEN_SIZE = 0.5;

/** Core's `DOCUMENT_OWNERSHIP_LEVELS.NONE`, spelled out because this file loads without Foundry. */
const OWNERSHIP_NONE = 0;

/** Core's `FOG_EXPLORATION_MODES`, DISABLED and INDIVIDUAL, spelled out for the same reason. */
const FOG_DISABLED = 0;
const FOG_INDIVIDUAL = 1;

/**
 * What a walled map's scene states about sight: token vision, each user's own
 * explored fog, and full darkness with no global light, locked, and no weather.
 * A walled map is indoors: core drops a darkness change from any update that
 * does not also name the lock, and its `indoorRegionData` keeps out any
 * weather drawn over it. See docs/importer/DECISIONS.md, "A walled map is dark, and its tokens see by their own light".
 */
const WALLED_SIGHT = Object.freeze({
  tokenVision: true,
  fog: { mode: FOG_INDIVIDUAL },
  environment: { darknessLevel: 1, darknessLock: true, globalLight: { enabled: false } },
  weather: "",
});

/** Core's Region behaviour that draws no weather inside its Region. */
const SUPPRESS_WEATHER_TYPE = "suppressWeather";

/** Whether a cookbook scene row carries an extraction a seat can build. */
export const isSceneExtraction = (row) => row?.kind === SCENE_KIND && Boolean(row?.scene?.crop);

/** Whether a cookbook scene row is a zone laid over an extraction rather than an extraction. */
export const isZoneRow = (row) => row?.kind === SCENE_ZONE_KIND && typeof row?.zone?.scene === "string" && Boolean(row.zone.scene);

/** Whether a cookbook scene row is a link between extractions: a mode and two or more ends. */
export const isLinkRow = (row) => row?.kind === SCENE_LINK_KIND && typeof row?.link?.mode === "string" && Array.isArray(row?.link?.ends) && row.link.ends.length >= 2;

/** The Foundry cell size an extraction is built on, in pixels: its grid's `pixels`, else the gridless default. */
const cellPixels = (extraction) => (Number.isInteger(extraction?.grid?.pixels) && extraction.grid.pixels > 0 ? extraction.grid.pixels : GRID_PIXELS);

/**
 * One drawn cell's size across its flats, in points — the extent Foundry's
 * `grid.size` spans: the box's height for flat-topped `hexCols`, its width for
 * pointy-topped `hexRows` and for `square`.
 */
const acrossFlats = (grid) => Number(grid?.family === "hexCols" ? grid?.box?.h : grid?.box?.w);

/**
 * How many feet one page point is worth: the extraction's `feetPerPoint` when it
 * states one, else what its grid implies (the cell's distance in feet over
 * its across-flats size in points). NaN when neither says.
 */
export function extractionFeetPerPoint(extraction) {
  if (extraction?.feetPerPoint !== undefined || !extraction?.grid) return Number(extraction?.feetPerPoint);
  const feet = Number(extraction.grid.distance) * (DISTANCE_UNITS[extraction.grid.units]?.feet ?? NaN);
  const flats = acrossFlats(extraction.grid);
  return feet > 0 && flats > 0 ? feet / flats : NaN;
}

/**
 * Pixels per page point of a gridless extraction that declares its `cell`
 * (`{distance, units}`: what one hundred-pixel cell of the scene is worth), or
 * null when the extraction has none, has a grid, or cannot say how far a page point
 * reaches. The picture is rendered at `GRID_PIXELS` pixels per cell, so a point
 * is `feetPerPoint` over the cell's feet of them.
 */
export function cellScale(extraction) {
  const { cell } = extraction ?? {};
  const cellFeet = Number(cell?.distance) * (DISTANCE_UNITS[cell?.units]?.feet ?? NaN);
  const feetPerPoint = extraction?.grid ? NaN : extractionFeetPerPoint(extraction);
  return cellFeet > 0 && feetPerPoint > 0 ? (GRID_PIXELS * feetPerPoint) / cellFeet : null;
}

/**
 * Pixels per page point that make one drawn cell one Foundry cell of the
 * extraction's `grid.pixels`, or null when the extraction has no usable grid.
 *
 * Both answers are one ratio, Foundry's cell extent over the drawn cell's:
 * - with a live `probe` (`hexProbe`'s `{refW, refH, refSize}`) the extents are
 *   measured, `pixels * refW / refSize` over `box.w` and `pixels * refH /
 *   refSize` over `box.h`; the across-flats axis is returned, and the fit is
 *   refused (null) when the two axes disagree by more than 2%;
 * - with no probe (offline, a square lattice, or a test) Foundry's `size` IS
 *   the across-flats extent, so the ratio is `pixels` over the drawn cell's
 *   across-flats size — the probe's across-flats axis exactly.
 *
 * @param {object} extraction a compiled scene extraction
 * @param {{refW: number, refH: number, refSize: number}|null} [probe]
 * @returns {number|null}
 */
export function gridScale(extraction, probe = null) {
  const grid = extraction?.grid;
  const w = Number(grid?.box?.w);
  const h = Number(grid?.box?.h);
  if (!grid || !EXTRACTION_GRID_FAMILIES.includes(grid.family) || !(w > 0) || !(h > 0)) return null;
  const pixels = cellPixels(extraction);
  if (probe && grid.family !== "square") {
    const x = (pixels * (probe.refW / probe.refSize)) / w;
    const y = (pixels * (probe.refH / probe.refSize)) / h;
    if (!(x > 0) || !(y > 0) || Math.abs(x - y) > SCALE_AGREEMENT * Math.max(x, y)) return null;
    return grid.family === "hexCols" ? y : x;
  }
  return pixels / acrossFlats(grid);
}

/**
 * The frame an extraction is drawn in: the picture's size in pixels and the map
 * from a page point to a scene pixel.
 *
 * `pixelsPerPoint`, when given, IS the scale (`gridScale` for a grid extraction).
 * Otherwise a gridless extraction that declares its `cell` is drawn at `cellScale`.
 * Otherwise one point is `extractionFeetPerPoint` feet and one pixel is
 * `1 / pixelsPerFoot` feet, so the picture is rendered at their product in
 * pixels to the point. The crop is cut first and turned second; the rounded
 * pixel sizes are the ones the renderer cuts to, so a point lands on the same
 * pixel here as in the picture. `gridPixels` is the Foundry cell size the
 * extraction is built on.
 *
 * @param {object} extraction a compiled scene extraction
 * @returns {{scale: number, cut: {w: number, h: number}, width: number,
 *   height: number, turn: number, gridPixels: number,
 *   toScene: (x: number, y: number) => [number, number]}}
 */
export function sceneFrame(extraction, { pixelsPerFoot = 1, pixelsPerPoint } = {}) {
  const { crop } = extraction;
  const scale = pixelsPerPoint > 0 ? Number(pixelsPerPoint) : (cellScale(extraction) ?? extractionFeetPerPoint(extraction) * pixelsPerFoot);
  const turn = (((Number(extraction.turn) || 0) % 4) + 4) % 4;
  const w = Math.round(crop.w * scale);
  const h = Math.round(crop.h * scale);
  const sideways = turn % 2 === 1;
  const toScene = (x, y) => {
    const u = (x - crop.x) * scale;
    const v = (y - crop.y) * scale;
    // Counter-clockwise quarter turns, as seen on screen.
    if (turn === 1) return [v, w - u];
    if (turn === 2) return [w - u, h - v];
    if (turn === 3) return [h - v, u];
    return [u, v];
  };
  return { scale, cut: { w, h }, width: sideways ? h : w, height: sideways ? w : h, turn, gridPixels: cellPixels(extraction), toScene };
}

/**
 * The canvas transform that turns the cut picture the way `toScene` turns a
 * point, as `setTransform`'s six numbers. The renderer draws the cut through
 * it, so the picture and everything set down over it are turned by one rule.
 * @returns {[number, number, number, number, number, number]}
 */
export function turnMatrix(frame) {
  const { w, h } = frame.cut;
  if (frame.turn === 1) return [0, -1, 1, 0, 0, w];
  if (frame.turn === 2) return [-1, 0, 0, -1, w, h];
  if (frame.turn === 3) return [0, 1, -1, 0, h, 0];
  return [1, 0, 0, 1, 0, 0];
}

/** Where on a page a retailer stamps the buyer's name and order number: left of and below these, in page points. */
const STAMP_CORNER = { right: 120, top: 780 };

/**
 * Whether a crop shows that corner.
 * @param {unknown} crop
 */
function reachesStamp(crop) {
  const { x, y, h } = /** @type {{x: number, y: number, h: number}} */ (crop);
  return x < STAMP_CORNER.right && y + h > STAMP_CORNER.top;
}

/**
 * A short key for the PICTURE an extraction draws — its page, crop, turn and scale,
 * and for a grid extraction every grid field the scale and lattice are read from,
 * and nothing else. It names the uploaded file, so an extraction whose picture
 * changed is rendered again. An extraction with neither a grid nor a `cell` keys on
 * its page, crop, turn and scale alone.
 */
export function pictureKey(extraction) {
  const c = extraction?.crop ?? {};
  const parts = [extraction?.page, c.x, c.y, c.w, c.h, (((Number(extraction?.turn) || 0) % 4) + 4) % 4, extraction?.feetPerPoint];
  const g = extraction?.grid;
  if (g) parts.push(g.family, Boolean(g.even), g.box?.w, g.box?.h, g.centre?.[0], g.centre?.[1], g.pixels);
  if (extraction?.cell) parts.push(extraction.cell.distance, extraction.cell.units);
  // A crop that reaches the corner a retailer stamps was once drawn with the buyer's name; its picture is made again.
  if (reachesStamp(c)) parts.push("unstamped");
  return hash36(JSON.stringify(parts));
}

/** A flat `[x, y, x, y, …]` ring carried through a frame, rounded to whole pixels. */
export function ringToScene(ring, frame) {
  const out = [];
  for (let i = 0; i + 1 < ring.length; i += 2) {
    const [x, y] = frame.toScene(ring[i], ring[i + 1]);
    out.push(Math.round(x), Math.round(y));
  }
  return out;
}

/** @type {(ring: unknown, at: unknown) => boolean} Whether a row's ring, where it states one, holds a point. */
const ringHolds = (ring, at) => Array.isArray(ring) && Array.isArray(at) && pointInRing(Number(at[0]), Number(at[1]), ring.map(Number));

/**
 * The grid offsets whose cell centre lies inside a ring — how a zone's outline
 * is snapped to whole cells. Ring and centres are both in scene pixels; the
 * centres are the live grid's, supplied by the caller.
 * @param {number[]} ring flat `[x, y, …]`
 * @param {{i: number, j: number, x: number, y: number}[]} cells
 * @returns {{i: number, j: number}[]}
 */
export function offsetsInside(ring, cells) {
  return (cells ?? []).filter((c) => pointInRing(c.x, c.y, ring)).map(({ i, j }) => ({ i, j }));
}

/**
 * The die ranges a row's section names (`r5`, `r01-04`, `r2,7,12`), in its own
 * order; a face printed "00" is the top of percentile dice.
 * @param {unknown} section
 * @returns {{from: number, to: number}[]} empty where the section names no range
 */
export function rangesOfSection(section) {
  const list = /^r(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)$/.exec(typeof section === "string" ? section : "");
  if (!list) return [];
  return list[1].split(",").map((part) => {
    const [from, to = from] = part.split("-").map((face) => (face === "00" ? 100 : Number(face)));
    return { from, to };
  });
}

/**
 * The stretch of a city's list that defers to the quarter, read off the row
 * section that names it (`r89-100`), or null when the pointer names no range.
 * @param {unknown} section
 * @returns {{from: number, to: number}|null}
 */
export function bandOfSection(section) {
  const [band, ...more] = rangesOfSection(section);
  return band && !more.length && band.from >= 1 && band.to >= band.from ? band : null;
}

/** The most a plain dice formula can total (`1d100`, `2d6+1`), or null for anything else. */
export function formulaMax(formula) {
  const m = /^\s*(\d*)d(\d+)\s*(?:([+-])\s*(\d+)\s*)?$/i.exec(String(formula ?? ""));
  if (!m) return null;
  const dice = (Number(m[1]) || 1) * Number(m[2]);
  return dice + (m[3] ? (m[3] === "-" ? -1 : 1) * Number(m[4]) : 0);
}

/**
 * How far past a printed bound a widened result's range reaches. The import
 * widens a row its die leaves open to this reach, and the sheet shows it as the
 * open end.
 */
export const OPEN_REACH = 999;

/**
 * What a list adds once it is dark, read from its own shape: a list whose rows
 * run past what its die can throw can only reach them by an addition, and that
 * addition is how far past they run. Zero for a list its die covers, or whose
 * formula is not a plain throw. A row widened to `OPEN_REACH` above counts as
 * its low, since the reach is the import's open end and no printed bound.
 * @param {number[][]} ranges each row's `[low, high]`
 */
export function afterDarkShift(ranges, formula) {
  const top = formulaMax(formula);
  if (top == null) return 0;
  const printedTop = (r) => {
    const hi = Number(r?.[1]) || 0;
    return hi >= OPEN_REACH ? Number(r?.[0]) || 0 : hi;
  };
  const highest = Math.max(0, ...(ranges ?? []).map(printedTop));
  return Math.max(0, highest - top);
}

/** Whether one of a page's image placements is the extraction's own, within tolerance. */
export function placementMatches(placements, anchor, tolerance = PLACEMENT_TOLERANCE) {
  if (!anchor) return false;
  return (placements ?? []).some((p) => ["x", "y", "w", "h"].every((k) => Math.abs(Number(p?.[k]) - Number(anchor[k])) <= tolerance));
}

/**
 * The image a crop is cut from: the smallest placement on the page that holds
 * the whole crop, or null when none does. Twin placements of one box (a picture
 * and its mask) are one answer.
 * @returns {{x: number, y: number, w: number, h: number}|null}
 */
export function placementHolding(placements, crop, slack = 0.5) {
  const holds = (p) =>
    p.x - slack <= crop.x && p.y - slack <= crop.y && p.x + p.w + slack >= crop.x + crop.w && p.y + p.h + slack >= crop.y + crop.h;
  const found = (placements ?? []).filter(holds).sort((a, b) => a.w * a.h - b.w * b.h)[0];
  if (!found) return null;
  const round = (n) => Math.round(n * 100) / 100;
  return { x: round(found.x), y: round(found.y), w: round(found.w), h: round(found.h) };
}

/**
 * What the extraction checks read of a book's compiled entries: each one's kind and
 * group, and for a list the row sections it carries. The compiler, the lint and
 * the verifier all build the view here, so they cannot disagree about it.
 * @param {Record<string, object>} entries a cookbook's `entries`
 */
export function extractionContext(entries) {
  return Object.fromEntries(
    Object.entries(entries ?? {}).map(([id, e]) => [
      id,
      { kind: e?.kind, meta: e?.meta, sections: e?.kind === "kind.rolltable" ? (e.fields?.rows?.paras ?? []).map((para) => para.section) : undefined },
    ]),
  );
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * Whether a page point lies inside a crop, edges included. A far edge is a sum
 * (`x + w`) a float can land a hair short of, so a point within a millionth of
 * a page point of an edge is on it.
 */
export const inCropOf = (crop) => {
  const e = 1e-6;
  return (x, y) => x >= crop.x - e && x <= crop.x + crop.w + e && y >= crop.y - e && y <= crop.y + crop.h + e;
};

/**
 * Everything wrong with an extraction's `grid` block, as sentences; empty when it
 * holds together. The centre is checked against the crop only when a crop is
 * given, so the lint can ask before the crop itself is known to be sound.
 * @param {object} grid the extraction's `grid`
 * @param {{x: number, y: number, w: number, h: number}|null} [crop]
 */
export function gridProblems(grid, crop = null) {
  if (!grid || typeof grid !== "object" || Array.isArray(grid)) return ["grid must be an object"];
  const out = [];
  if (!EXTRACTION_GRID_FAMILIES.includes(grid.family)) out.push(`grid.family must be ${EXTRACTION_GRID_FAMILIES.join(", ")}`);
  if (grid.even !== undefined && typeof grid.even !== "boolean") out.push("grid.even must be true or false when given");
  if (!isNum(grid.box?.w) || !isNum(grid.box?.h) || !(grid.box.w > 0) || !(grid.box.h > 0)) out.push("grid.box needs positive w and h");
  const c = grid.centre;
  if (!Array.isArray(c) || c.length !== 2 || !c.every(isNum)) out.push("grid.centre must be [x, y]");
  else if (crop && !inCropOf(crop)(c[0], c[1])) out.push(`grid.centre (${c[0]}, ${c[1]}) lies outside the crop`);
  if (!isNum(grid.distance) || !(grid.distance > 0)) out.push("grid.distance must be a positive number");
  if (!Object.hasOwn(DISTANCE_UNITS, String(grid.units))) out.push(`grid.units must be one of ${Object.keys(DISTANCE_UNITS).join(", ")}`);
  if (grid.pixels !== undefined && !(Number.isInteger(grid.pixels) && grid.pixels >= MIN_GRID_PIXELS)) out.push(`grid.pixels must be a whole number of at least ${MIN_GRID_PIXELS} when given`);
  return out;
}

/**
 * Everything wrong with an extraction's `cell`, as sentences. A cell says what one
 * hundred-pixel cell of a GRIDLESS scene is worth, so an extraction with a `grid`
 * has none, and `feetPerPoint` is what ties it to the page.
 * @param {object} cell the extraction's `cell`
 * @param {object} extraction the extraction it is part of
 */
export function cellProblems(cell, extraction) {
  if (!cell || typeof cell !== "object" || Array.isArray(cell)) return ["cell must be an object"];
  const out = [];
  if (extraction?.grid !== undefined) out.push("cell belongs to a gridless extraction; a grid says its own distance");
  for (const k of Object.keys(cell)) if (k !== "distance" && k !== "units") out.push(`cell has an unknown key "${k}"`);
  if (!isNum(cell.distance) || !(cell.distance > 0)) out.push("cell.distance must be a positive number");
  if (!Object.hasOwn(DISTANCE_UNITS, String(cell.units))) out.push(`cell.units must be one of ${Object.keys(DISTANCE_UNITS).join(", ")}`);
  return out;
}

/** How far off a whole cell a storey's corner may sit, as a share of the cell. */
const STOREY_SLACK = 0.02;

/** The scene level id of storey `n` above the first: core's sixteen characters. */
export const storeyLevelId = (n) => `storey${String(n).padStart(10, "0")}`;

/**
 * Everything wrong with an extraction's `levels`, as sentences. Each corner lies a
 * whole number of cells from the crop's, so the one grid lies on every
 * storey's drawing; none at all is a storey read off the first one's drawing.
 */
function levelsProblems(extraction) {
  if (!Array.isArray(extraction.levels) || !extraction.levels.length) return ["levels must list at least one storey above the first"];
  if (extraction.grid?.family !== "square") return ["levels stand only on a square grid"];
  const out = [];
  const { w, h } = extraction.grid.box;
  extraction.levels.forEach((l, i) => {
    if (!isNum(l?.x) || !isNum(l?.y)) return void out.push(`levels[${i}] needs numeric x and y`);
    const dx = (l.x - extraction.crop.x) / w;
    const dy = (l.y - extraction.crop.y) / h;
    if (Math.abs(dx - Math.round(dx)) > STOREY_SLACK || Math.abs(dy - Math.round(dy)) > STOREY_SLACK) {
      out.push(`levels[${i}] is not a whole number of cells from the crop, so the grid would not lie on its drawing`);
    }
  });
  return out;
}

/**
 * The kinds of light a scene extraction's `lights` may place: every kind of
 * lib's light table (`LIGHT_KIND_TABLE`, light-kinds.mjs), which says how
 * each looks and whose reach a drawn kind borrows. Only the kind is stated
 * here; how far a light reaches is the Judge's own import.
 */
export const SCENE_LIGHT_KINDS = LIGHT_KIND_KEYS;

/** The keys one entry of an extraction's `lights` may carry. */
const LIGHT_KEYS = Object.freeze(["at", "light", "lit", "storey", "tone"]);

/**
 * Everything wrong with an extraction's `lights` block, as sentences prefixed
 * `lights`; empty when it holds together. Each entry is `{at, light, lit?,
 * storey?, tone?}`: a page point inside the crop of its storey (the first
 * storey's crop, or the corner `levels` gives), one of `SCENE_LIGHT_KINDS`,
 * `lit: false` for a light the map draws unlit, a `storey` ordinal only on a
 * map of storeys, and a `tone` only of a kind that has tones (`lightTones`).
 * No other key is allowed, a note included.
 * @param {object} lights the extraction's `lights`
 * @param {object} extraction the extraction it is part of
 */
export function lightsProblems(lights, extraction) {
  if (!Array.isArray(lights) || !lights.length) return ["lights must list at least one light"];
  const out = [];
  const storeys = Array.isArray(extraction?.levels) ? extraction.levels.length : 0;
  lights.forEach((l, i) => {
    const where = `lights[${i}]`;
    if (!l || typeof l !== "object" || Array.isArray(l)) return void out.push(`${where} must be an object`);
    for (const k of Object.keys(l)) if (!LIGHT_KEYS.includes(k)) out.push(`${where} has an unknown key "${k}"`);
    if (!SCENE_LIGHT_KINDS.includes(l.light)) out.push(`${where}.light must be ${SCENE_LIGHT_KINDS.join(", ")}`);
    if (l.lit !== undefined && typeof l.lit !== "boolean") out.push(`${where}.lit must be true or false when given`);
    if (l.tone !== undefined) {
      const tones = lightTones(l.light);
      if (!tones.length) out.push(`${where}.tone needs a kind that has tones`);
      else if (!tones.includes(l.tone)) out.push(`${where}.tone must be ${tones.join(", ")}`);
    }
    let level = 0;
    if (l.storey !== undefined) {
      if (!storeys) out.push(`${where}.storey needs a map of storeys (levels)`);
      else if (!Number.isInteger(l.storey) || l.storey < 0 || l.storey > storeys) out.push(`${where}.storey must be a whole number from 0 to ${storeys}`);
      else level = l.storey;
    }
    if (!Array.isArray(l.at) || l.at.length !== 2 || !l.at.every(isNum)) return void out.push(`${where}.at must be [x, y]`);
    const corner = storeyCorner(extraction, level);
    const crop = extraction?.crop;
    if (corner && isNum(corner.x) && isNum(corner.y) && crop && !inCropOf({ ...crop, x: corner.x, y: corner.y })(l.at[0], l.at[1])) {
      out.push(`${where}.at (${l.at[0]}, ${l.at[1]}) lies outside its storey's crop`);
    }
  });
  return out;
}

/**
 * Whether an extraction is a grid map that names no place and has no quarters: the
 * shape a region's map takes. A plan names the place it draws, and a dungeon's
 * plan is drawn on a grid too, so a book's lone map of this shape is its region
 * map and a second one is a plan missing its `place` (the register lint's
 * `regionMapProblems`). A map that is the input of a region output
 * (`isRegionInput`), or the output itself (`isRegionOutput`), is held to
 * `regionInputProblems` instead, and a region may have several.
 */
export const isRegionExtraction = (extraction) => Boolean(extraction?.grid) && !extraction.districts?.length && !extraction.place;

/** The audiences a region picture may be shown to: the players' copy or the Judge's. */
export const REGION_AUDIENCES = Object.freeze(["players", "judge"]);

/** A row id of some book: `ax1.fort9a`. */
const ROW_ID = /^[a-z][a-z0-9]{1,3}\.[A-Za-z0-9-]+$/;

/**
 * Whether a scene block is a region's output: the one scene several pictures
 * of a region are laid on. It carries a `frame` (the bounding box, in page
 * points, of every picture's placed crop) and a `show` list in place of a crop.
 */
export const isRegionOutput = (scene) => Boolean(scene?.frame) && typeof scene.frame === "object" && Array.isArray(scene?.show);

/** Whether a scene block is an input of a region output: it names one in `inputOf`. */
export const isRegionInput = (scene) => typeof scene?.inputOf === "string" && Boolean(scene.inputOf);

/**
 * The region output a scene row belongs to: the row's own id when it is an
 * output, its `scene.inputOf` when it is an input whose target is an output,
 * else null.
 * @param {string} id a scene row's id
 * @param {(id: string) => object|undefined} rowOf looks a register or cookbook row up by id
 * @returns {string|null}
 */
export function outputOf(id, rowOf) {
  const row = rowOf(id);
  if (row?.kind !== SCENE_KIND) return null;
  if (isRegionOutput(row.scene)) return id;
  if (!isRegionInput(row.scene)) return null;
  const target = rowOf(row.scene.inputOf);
  return target?.kind === SCENE_KIND && isRegionOutput(target.scene) ? row.scene.inputOf : null;
}

/**
 * The books that carry a picture of a region output: each book whose scene rows
 * include an input naming `outputId` in `inputOf` and whose output row is a
 * region output. The output's own book counts only through an input row of its own.
 * @param {Iterable<[string, Record<string, object>|undefined]>} books `[bookId, scenes]` pairs: a loaded cookbook file's `scenes`
 * @param {string} outputId a region output's row id
 * @returns {string[]} book ids, in the order `books` lists them
 */
export function regionCarriers(books, outputId) {
  const rows = [...books];
  const isOutput = rows.some(([, scenes]) => isRegionOutput(scenes?.[outputId]?.scene));
  if (!isOutput) return [];
  return rows
    .filter(([, scenes]) => Object.values(scenes ?? {}).some((row) => row?.kind === SCENE_KIND && isRegionInput(row.scene) && row.scene.inputOf === outputId))
    .map(([bookId]) => bookId);
}

/**
 * The region outputs a set of books' scene rows hold, each with the picture
 * sources (`scene.rasters[].source`) it is laid from.
 * @param {Iterable<[string, Record<string, object>|undefined]>} books `[bookId, scenes]` pairs
 * @returns {{id: string, sources: string[]}[]}
 */
export function regionOutputs(books) {
  const out = [];
  for (const [, scenes] of books) {
    for (const [id, row] of Object.entries(scenes ?? {})) {
      if (row?.kind === SCENE_KIND && isRegionOutput(row.scene)) out.push({ id, sources: (row.scene.rasters ?? []).map((r) => r?.source).filter(Boolean) });
    }
  }
  return out;
}

/**
 * The register's raster entry of one picture file: the first region output, in
 * the books given, whose `rasters` names this `source` and `file`. It carries
 * the hex box (`grid.box`) and the anchor the register measures that file's
 * placement by, which seed, prior and check an alignment and are never a held
 * file's own placement.
 * @param {Iterable<[string, {scenes?: Record<string, object>}|undefined]>} books `[bookId, cookbook]` pairs, as `data.books`
 * @param {string} source a registered source of picture files
 * @param {string} file one of its files
 * @returns {{key: string, source: string, file: string, grid: {box: {w: number, h: number}}, anchor: {at: number[], on: number[]}, audience?: string}|null}
 */
export function regionRasterEntry(books, source, file) {
  for (const [, cb] of books) {
    for (const row of Object.values(cb?.scenes ?? {})) {
      if (row?.kind !== SCENE_KIND || !isRegionOutput(row.scene)) continue;
      const found = (row.scene.rasters ?? []).find((r) => r?.source === source && r?.file === file);
      if (found) return found;
    }
  }
  return null;
}

/** A quarter-turn count folded to 0-3. */
const quarterTurns = (turn) => (((Math.trunc(Number(turn)) || 0) % 4) + 4) % 4;

/**
 * An offset in page points carried to the map as it stands upright after
 * `turn` counter-clockwise quarter turns: the rotation `sceneFrame`'s
 * `toScene` applies to a point, less its translation.
 * @returns {[number, number]}
 */
const uprightOffset = (turn, dx, dy) => {
  if (turn === 1) return [dy, -dx];
  if (turn === 2) return [-dx, -dy];
  if (turn === 3) return [-dy, dx];
  return [dx, dy];
};

/** The inverse of `uprightOffset`: an upright offset carried back to page points. */
const pageOffset = (turn, x, y) => {
  if (turn === 1) return [-y, x];
  if (turn === 2) return [-x, -y];
  if (turn === 3) return [y, -x];
  return [x, y];
};

/**
 * The cell of a grid's lattice nearest a page point, measured on the map as it
 * stands upright (`turn` quarter turns): its column `q` and row `r`, its centre
 * in page points, and `off`, how far the point is from that centre in cells
 * (distance over the cell's across-flats size). A hex lattice staggers its odd
 * columns (`hexCols`) or rows (`hexRows`) half a cell, counted from the
 * column or row the grid's `centre` is in, so `even` is not read.
 * @param {{family: string, box: {w: number, h: number}, centre: number[]}} grid
 * @param {number} turn quarter turns that stand the picture upright
 * @param {number[]} point `[x, y]` in page points
 * @returns {{q: number, r: number, centre: [number, number], off: number}}
 */
export function latticeCell(grid, turn, point) {
  const t = quarterTurns(turn);
  const [X, Y] = uprightOffset(t, point[0] - grid.centre[0], point[1] - grid.centre[1]);
  const { w, h } = grid.box;
  const odd = (n) => (n & 1) === 1;
  let best = null;
  const consider = (q, r, cx, cy) => {
    const d = Math.hypot(X - cx, Y - cy);
    if (!best || d < best.d) best = { q, r, cx, cy, d };
  };
  if (grid.family === "hexCols") {
    const pitch = 0.75 * w;
    for (const q of new Set([Math.floor(X / pitch), Math.ceil(X / pitch)])) {
      const half = odd(q) ? 0.5 : 0;
      const r = Math.round(Y / h - half);
      consider(q, r, q * pitch, (r + half) * h);
    }
  } else if (grid.family === "hexRows") {
    const pitch = 0.75 * h;
    for (const r of new Set([Math.floor(Y / pitch), Math.ceil(Y / pitch)])) {
      const half = odd(r) ? 0.5 : 0;
      const q = Math.round(X / w - half);
      consider(q, r, (q + half) * w, r * pitch);
    }
  } else {
    const q = Math.round(X / w);
    const r = Math.round(Y / h);
    consider(q, r, q * w, r * h);
  }
  const [dx, dy] = pageOffset(t, best.cx, best.cy);
  return { q: best.q, r: best.r, centre: [grid.centre[0] + dx, grid.centre[1] + dy], off: best.d / acrossFlats(grid) };
}

/**
 * How one input picture lies on a region output: scaled per axis by the ratio
 * of the two drawn cells' boxes (the pictures' hexes differ a little in shape),
 * turned by the difference of their quarter turns, and set so the input's
 * `anchor.at` falls on `anchor.on` in the output's page points. A picture
 * carrying no `turn` (a raster entry) stands upright.
 *
 * @param {{grid: {box: {w: number, h: number}}, turn?: number, anchor: {at: number[], on: number[]}}} input
 *   a picture's scene block, or a raster entry
 * @param {{grid: {box: {w: number, h: number}}, turn?: number}} output the output's scene block
 * @returns {{sx: number, sy: number, quarter: number, toRef: (p: number[]) => [number, number]}}
 *   `toRef` carries a point of the input's own coordinates to the output's page points
 */
export function inputPlacement(input, output) {
  const sx = output.grid.box.w / input.grid.box.w;
  const sy = output.grid.box.h / input.grid.box.h;
  const from = quarterTurns(input.turn);
  const to = quarterTurns(output.turn);
  const { at, on } = input.anchor;
  const toRef = (p) => {
    const [ux, uy] = uprightOffset(from, p[0] - at[0], p[1] - at[1]);
    const [dx, dy] = pageOffset(to, ux * sx, uy * sy);
    return [on[0] + dx, on[1] + dy];
  };
  return { sx, sy, quarter: (((from - to) % 4) + 4) % 4, toRef };
}

/**
 * The box an input's crop covers on the output, in the output's page points:
 * the bounding box of its four crop corners carried through `inputPlacement`.
 * @param {object} input as `inputPlacement`, with a `crop` `{x, y, w, h}`
 * @param {object} output
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function placedCrop(input, output) {
  const { toRef } = inputPlacement(input, output);
  const { x, y, w, h } = input.crop;
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(toRef);
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/**
 * A region output as the extraction `sceneFrame` frames: its `frame` as the
 * crop, with its turn and grid.
 * @param {object} scene an output's scene block
 */
export const outputExtraction = (scene) => ({ crop: { ...scene.frame }, turn: scene.turn ?? 0, grid: scene.grid });

/**
 * Which of a region output's pictures are on the shelf, in the order the output
 * ranks them. `shown` is the first held of `show`, `base` the first held of
 * `decode` that is held and decodable (the picture terrain is read from), `listed`
 * every held picture of `show`, for a toggle between them. A held picture that
 * is not decodable (a file not aligned, a picture no recipe serves) is shown and
 * listed but never the base; `decodable` is the held pictures when not given.
 * @param {{show: string[], decode?: string[]}} output an output's scene block
 * @param {Iterable<string>|((id: string) => boolean)} held the held pictures' ids, or a test of one
 * @param {Iterable<string>|((id: string) => boolean)} [decodable] the pictures terrain may be read from, or a test of one
 * @returns {{shown: string|null, base: string|null, listed: string[]}}
 */
export function pictureOrder(output, held, decodable = held) {
  const test = (set) => (typeof set === "function" ? set : ((ids) => (id) => ids.has(id))(new Set(set)));
  const has = test(held);
  const can = decodable === held ? has : test(decodable);
  const listed = (output?.show ?? []).filter(has);
  return { shown: listed[0] ?? null, base: (output?.decode ?? []).find((id) => has(id) && can(id)) ?? null, listed };
}

/** The keys a region output may not carry: they belong to its pictures, or are drawn from them. */
const OUTPUT_REFUSED = Object.freeze(["crop", "places", "place", "districts", "walls", "levels", "lights"]);

/** Whether a value is `[x, y]`, two finite numbers. */
const isPoint = (v) => Array.isArray(v) && v.length === 2 && v.every(isNum);

/** The problems of an `anchor` block, as sentences prefixed with `at`. */
function anchorProblems(anchor, at) {
  if (!anchor || typeof anchor !== "object" || Array.isArray(anchor)) return [`${at} needs {at: [x, y], on: [x, y]}`];
  const out = [];
  if (!isPoint(anchor.at)) out.push(`${at}.at must be [x, y]`);
  if (!isPoint(anchor.on)) out.push(`${at}.on must be [x, y]`);
  return out;
}

/**
 * Everything wrong with a region output's scene block, as sentences; empty when
 * it holds together. The `frame` is a numeric box, `turn` is 0-3, `grid` is
 * the drawn lattice (`gridProblems`, its centre inside the frame), `show` lists
 * at least one picture once each and `decode` lists a subset of them once each.
 * Each entry of `show` and `decode` is a row id or the `key` of one of the
 * output's `rasters`. A raster entry names a `source` of the raster registry
 * and one of its `files`, is keyed `<source>.<file>`, and carries a positive
 * `grid.box`, an `anchor` and an `audience`. The output carries none of
 * `OUTPUT_REFUSED`.
 *
 * @param {object} scene the row's `scene` block
 * @param {Record<string, {files: Record<string, object>}>} [rasters] the raster registry
 */
export function outputProblems(scene, rasters = {}) {
  const out = [];
  const f = scene?.frame;
  const frameOk = Boolean(f) && typeof f === "object" && ["x", "y", "w", "h"].every((k) => isNum(f[k])) && f.w > 0 && f.h > 0;
  if (!frameOk) out.push("frame needs numeric x, y and positive w, h");
  if (scene?.turn !== undefined && ![0, 1, 2, 3].includes(scene.turn)) out.push("turn must be 0, 1, 2 or 3 quarter turns");
  out.push(...gridProblems(scene?.grid, frameOk ? f : null));
  const listProblems = (name) => {
    const list = scene?.[name];
    if (!Array.isArray(list) || list.some((id) => typeof id !== "string" || !id)) return void out.push(`${name} must list picture ids`);
    if (new Set(list).size !== list.length) out.push(`${name} lists a picture twice`);
    return list;
  };
  const show = scene?.show === undefined ? void out.push("show must list at least one picture") : listProblems("show");
  if (Array.isArray(show) && !show.length) out.push("show must list at least one picture");
  if (scene?.decode !== undefined) {
    const decode = listProblems("decode");
    if (Array.isArray(decode) && Array.isArray(show)) for (const id of decode) if (!show.includes(id)) out.push(`decode names ${id}, which show does not list`);
  }
  for (const k of OUTPUT_REFUSED) if (scene?.[k] !== undefined) out.push(`${k} belongs to the pictures an output is laid from, not to the output`);
  if (scene?.rasters !== undefined) {
    if (!Array.isArray(scene.rasters)) out.push("rasters must be a list");
    else {
      const seen = new Set();
      scene.rasters.forEach((r, i) => {
        const at = `rasters[${i}]`;
        if (!r || typeof r !== "object" || Array.isArray(r)) return void out.push(`${at} must be an object`);
        const source = Object.hasOwn(rasters ?? {}, r.source) ? rasters[r.source] : null;
        if (!source) out.push(`${at}.source "${r.source}" is no raster source`);
        else if (!Object.hasOwn(source.files ?? {}, r.file)) out.push(`${at}.file "${r.file}" is no file of ${r.source}`);
        if (r.key !== `${r.source}.${r.file}`) out.push(`${at}.key must be "${r.source}.${r.file}"`);
        if (seen.has(r.key)) out.push(`${at}.key "${r.key}" repeats`);
        seen.add(r.key);
        if (!isNum(r.grid?.box?.w) || !isNum(r.grid?.box?.h) || !(r.grid.box.w > 0) || !(r.grid.box.h > 0)) out.push(`${at}.grid.box needs positive w and h`);
        out.push(...anchorProblems(r.anchor, `${at}.anchor`));
        if (!REGION_AUDIENCES.includes(r.audience)) out.push(`${at}.audience must be ${REGION_AUDIENCES.join(", ")}`);
      });
    }
  }
  return out;
}

/**
 * Everything wrong with the fields a picture's scene block carries as an input
 * of a region output, as sentences; empty for a block with none of them.
 * `inputOf` is a row id, `anchor` pairs a point of the picture (`at`) with the
 * output's page point it stands on (`on`), `audience` is one of
 * `REGION_AUDIENCES`, and the block carries the `crop` and `grid` the placement
 * is read from. Which output the id names, and how the picture fits it, is
 * `regionInputProblems`, over every row. A picture may carry a `window`, a box
 * `{x, y, w, h}` in its own page points that bounds the cells counted as its map
 * (the lattice's extent, short of margins and a header); `regionInputProblems`
 * holds it inside the picture's placed crop.
 * @param {object} scene the row's `scene` block
 */
export function inputProblems(scene) {
  if (scene?.inputOf === undefined && scene?.anchor === undefined && scene?.audience === undefined && scene?.window === undefined) return [];
  const out = [];
  if (typeof scene.inputOf !== "string" || !ROW_ID.test(scene.inputOf)) out.push("inputOf must be the row id of a region output");
  out.push(...anchorProblems(scene.anchor, "anchor"));
  if (!REGION_AUDIENCES.includes(scene.audience)) out.push(`audience must be ${REGION_AUDIENCES.join(", ")}`);
  const c = scene.crop;
  if (!c || ["x", "y", "w", "h"].some((k) => !isNum(c[k])) || !(c.w > 0) || !(c.h > 0)) out.push("an input needs a crop with numeric x, y and positive w, h");
  if (!scene.grid || typeof scene.grid !== "object") out.push("an input needs a grid");
  const win = scene.window;
  if (win !== undefined && (!win || ["x", "y", "w", "h"].some((k) => !isNum(win[k])) || !(win.w > 0) || !(win.h > 0))) out.push("window needs numeric x, y and positive w, h");
  return out;
}

/**
 * What is wrong with one ring of page points, as sentences: three points or
 * more, every one inside the crop.
 * @param {unknown} ring
 * @param {string} where
 * @param {(x: number, y: number) => boolean} inCrop
 * @returns {string[]}
 */
function ringProblems(ring, where, inCrop) {
  if (!Array.isArray(ring) || ring.length < 6 || ring.length % 2 || !ring.every(isNum)) return [`${where} needs at least three numeric points`];
  for (let k = 0; k < ring.length; k += 2) {
    if (!inCrop(ring[k], ring[k + 1])) return [`${where} leaves the crop at (${ring[k]}, ${ring[k + 1]})`];
  }
  return [];
}

/**
 * What is wrong with a place row's rooms (`outline`, a list of rings, and the
 * `holes` cut from them), as sentences; a row may state none.
 * @param {{outline?: unknown, holes?: unknown}} spot
 * @param {string} where
 * @param {(x: number, y: number) => boolean} inCrop
 * @returns {string[]}
 */
function roomProblems({ outline, holes }, where, inCrop) {
  if (outline === undefined) return holes === undefined ? [] : [`${where}.holes needs an outline to cut`];
  const rings = (/** @type {unknown} */ list, /** @type {string} */ key) =>
    Array.isArray(list) && list.length ? list.flatMap((r, i) => ringProblems(r, `${where}.${key}[${i}]`, inCrop)) : [`${where}.${key} must be a list of rings`];
  return [...rings(outline, "outline"), ...(holes === undefined ? [] : rings(holes, "holes"))];
}

/**
 * Everything wrong with what a map states for players' eyes: its covers, and
 * the rings round the drawn map.
 * @param {{covers?: unknown, edge?: unknown}} extraction
 * @param {(x: number, y: number) => boolean} inCrop
 * @returns {string[]}
 */
function playerProblems({ covers, edge }, inCrop) {
  const out = covers === undefined ? [] : coverProblems(covers, inCrop);
  if (edge === undefined) return out;
  if (!Array.isArray(edge) || !edge.length) return [...out, "edge must be a list of rings round the drawn map"];
  return [...out, ...edge.flatMap((/** @type {unknown} */ ring, i) => /** @type {string[]} */ (ringProblems(ring, `edge[${i}]`, inCrop)))];
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** @type {(row: unknown) => string | number | undefined} What a part is told apart by: its printed letter, stated as its place in the alphabet since a scene block holds no words, else its number. */
export const partMark = (row) => {
  const { part, letter } = /** @type {{ part?: number, letter?: number }} */ (row);
  return letter ? ALPHABET.charAt(letter - 1) : part;
};
/** @type {(row: { part?: number, letter?: number }) => string[]} */
const letterProblems = ({ part, letter }) => (letter === undefined || (part && ALPHABET.charAt(letter - 1) && Number.isInteger(letter)) ? [] : [`letter must be a whole number from 1 to ${ALPHABET.length}, on a part`]);

/**
 * Everything wrong with an extraction, as sentences; empty when it holds together.
 *
 * Asked by the compiler, the lint and the verifier over `extractionContext` of a
 * book's compiled entries — `{id: {kind, meta, sections?}}` is all the checks
 * read. On a map with quarters a place must stand inside the quarter its own
 * group names; a map with no quarters has none to check. A place is a keyed
 * point of interest, a region site, or a key space's keyed area; a map that
 * names the place it is (`place`) holds only areas inside that place. A key
 * space itself stands only on a map that names no place. `feetPerPoint` is
 * required only of an extraction with no `grid`. A `walls` block is held to
 * `wallsProblems`, the corrections cap included, `levels` to whole cells
 * on a square grid, `lights` to `lightsProblems` and `covers` to `coverProblems`;
 * `edge` is rings round the drawn map, what the covers leave to be seen, and
 * `letter` is the place in the alphabet of the one the book prints for a `part`,
 * which its scene is named by.
 *
 * @param {object} extraction the row's `scene` block
 * @param {Record<string, {kind?: string, meta?: object, sections?: string[]}>} entries
 */
export function extractionProblems(extraction, entries = {}) {
  const out = [];
  const num = isNum;
  const crop = extraction?.crop ?? {};
  const cropOk = ["x", "y", "w", "h"].every((k) => num(crop[k])) && crop.w > 0 && crop.h > 0;
  if (!cropOk) out.push("crop needs numeric x, y and positive w, h");
  if ((extraction?.grid === undefined || extraction?.feetPerPoint !== undefined) && !(extraction?.feetPerPoint > 0)) out.push("feetPerPoint must be a positive number");
  if (extraction?.grid !== undefined) out.push(...gridProblems(extraction.grid, cropOk ? crop : null));
  if (extraction?.cell !== undefined) out.push(...cellProblems(extraction.cell, extraction));
  if (extraction?.part !== undefined) {
    if (!(Number.isInteger(extraction.part) && extraction.part >= 1)) out.push("part must be a whole number from 1");
    if (typeof extraction.place !== "string" || !extraction.place) out.push("part needs a place: it is one of several maps of that place");
  }
  out.push(...letterProblems({ ...extraction }));
  if (extraction?.turn !== undefined && ![0, 1, 2, 3].includes(extraction.turn)) out.push("turn must be 0, 1, 2 or 3 quarter turns");
  if (lairMisstated(extraction, "walls")) out.push("lair must be true when given, on a plan with walls");
  if (extraction?.blockFeet !== undefined && !(extraction.blockFeet > 0)) out.push("blockFeet must be a positive number when given");
  if (out.length) return out;
  if (extraction.walls !== undefined) out.push(...wallsProblems(extraction.walls, extraction));
  if (extraction.levels !== undefined) out.push(...levelsProblems(extraction));
  if (extraction.lights !== undefined) out.push(...lightsProblems(extraction.lights, extraction));

  const inCrop = inCropOf(crop);
  out.push(...playerProblems(extraction, inCrop));
  const quarterOf = (id) => poiGroupOf(entries[id]?.meta?.group)?.district ?? null;

  const table = extraction.incidents?.table;
  if (table !== undefined) {
    if (entries[table]?.kind !== "kind.rolltable") out.push(`incidents.table "${table}" is not a roll table of this book`);
    const band = extraction.incidents?.band;
    if (band !== undefined) {
      if (!bandOfSection(band)) out.push(`incidents.band "${band}" names no range`);
      else if (entries[table]?.sections && !entries[table].sections.includes(band)) out.push(`incidents.band "${band}" is not a row of ${table}`);
    }
  }

  const districts = Array.isArray(extraction.districts) ? extraction.districts : [];
  const seenQuarters = new Set();
  districts.forEach((d, i) => {
    const where = `districts[${i}]`;
    const quarter = quarterOf(d?.place);
    if (!quarter || poiGroupOf(entries[d.place]?.meta?.group)?.kind !== "overview") out.push(`${where}.place "${d?.place}" is not a quarter's overview entry`);
    else if (seenQuarters.has(quarter)) out.push(`${where}.place "${d.place}" repeats a quarter`);
    else seenQuarters.add(quarter);
    if (d?.special !== undefined && entries[d.special]?.kind !== "kind.rolltable") out.push(`${where}.special "${d.special}" is not a roll table of this book`);
    if (d?.color !== undefined && !/^#[0-9a-f]{6}$/i.test(d.color)) out.push(`${where}.color must be a #rrggbb colour`);
    out.push(...ringProblems(d?.outline, `${where}.outline`, inCrop));
  });

  const spaces = keySpacesOf(entries);
  const place = entries[extraction.place]?.kind === "kind.location" ? extraction.place : undefined;
  if (extraction.place !== undefined && !place) out.push(`place "${extraction.place}" is not a place of this book`);
  // A keyed area's chain of parents, nearest first; a cycle stops it.
  const above = (id) => {
    const chain = [];
    for (let at = entries[id]?.meta?.parent ?? entries[id]?.meta?.space; at && at !== id && !chain.includes(at);) {
      chain.push(at);
      at = entries[at]?.meta?.parent ?? entries[at]?.meta?.space;
    }
    return chain;
  };

  const seenPlaces = new Set();
  (Array.isArray(extraction.places) ? extraction.places : []).forEach((p, i) => {
    const where = `places[${i}]`;
    const entry = entries[p?.id];
    const area = isKeyedPlace(entry, p?.id, spaces) && (!spaces.has(p?.id) || place === undefined);
    const keyed = Boolean(entry) && ((isPoiEntry(entry) && poiGroupOf(entry.meta.group).kind !== "overview") || isRegionSite(entry) || isMapPlace(entry) || area);
    if (!keyed) return void out.push(`${where}.id "${p?.id}" is not a keyed place of this book`);
    if (seenPlaces.has(p.id)) return void out.push(`${where}.id "${p.id}" is placed twice`);
    seenPlaces.add(p.id);
    if (area && place !== undefined && !above(p.id).includes(place)) return void out.push(`${where} "${p.id}" is not inside ${place}`);
    if (!Array.isArray(p.at) || p.at.length !== 2 || !p.at.every(num)) return void out.push(`${where}.at must be [x, y]`);
    out.push(...storeyProblems(p, extraction, where));
    if (!inCrop(p.at[0], p.at[1])) return void out.push(`${where} "${p.id}" stands outside the crop`);
    if (lairMisstated(p, "outline")) out.push(`${where}.lair must be true when given, on a room with an outline`);
    out.push(...roomProblems(p, where, inCrop));
    if (!districts.length) return;
    const own = quarterOf(p.id);
    const under = districts.filter((d) => ringHolds(d?.outline, p.at)).map((d) => quarterOf(d.place));
    if (under.length !== 1 || under[0] !== own) {
      out.push(`${where} "${p.id}" belongs to ${own} and stands in ${under.length ? under.join(" and ") : "no quarter"}`);
    }
  });
  if (!out.length) out.push(...regionColors(extraction).clashes);
  return out;
}

/**
 * The padding a grid map is made with. Core rounds any padding up to whole
 * cells (whole strides on a hex grid), so the smallest step it accepts leaves a
 * cell of canvas round the picture; a value under half that step is rounded to
 * none. See docs/importer/DECISIONS.md, "A grid map carries a cell of canvas round its picture".
 */
export const GRID_SCENE_PADDING = 0.05;

/**
 * Scene data for an extraction — the WHOLE map, as one create. Without a `grid` the
 * scene is gridless at one cell to a hundred feet, so a pixel is a foot and
 * every measure on the map reads in the book's own unit, and it is set up for
 * settlement travel; a gridless extraction that declares a `cell` is one
 * hundred-pixel cell to that distance instead (`cellScale` sets the picture's
 * size to match). With one, the scene carries Foundry's lattice of that
 * family at the grid's cell size, distance and units, the shift that lays it
 * over the drawn cells and `GRID_SCENE_PADDING` round it, and is set up for
 * journey travel; the picture is scaled by `pixelsPerPoint` (`gridScale` of
 * the grid unless the caller measured one live). Sight and fog are off,
 * except on a map with walls, which is an indoor place with `WALLED_SIGHT` and
 * carries, after the caller's regions, one over its whole canvas
 * (`indoorRegionData`). A map without walls is outdoors and states nothing of
 * its sky. The scene is kept out of the navigation bar.
 *
 * An extraction that is a `part` of its place carries `SCENE_PART_FLAG` beside the
 * place's link, so the place's own map stays the one it opens.
 *
 * A plate of storeys is one scene with a level per storey, each its own picture
 * under the one grid, and opens on the first.
 *
 * Three things here are forced by how core creates a scene. The picture goes
 * in as the scene's first LEVEL, spelled out: core strips a top-level
 * `background` from creation data before its own carry-over reads it.
 * `active` is stated, because core activates a scene that does not say when
 * the world has none active, and an activated scene is drawn at once. The
 * quarters, places and walls ride in the same create, already linked, so there
 * is no second write for a draw to race.
 *
 * @param {object} p
 * @param {string} p.id cookbook id of the extraction
 * @param {string} p.book
 * @param {string} p.name what the scene is called in this world
 * @param {object} p.extraction the compiled extraction
 * @param {string} p.src path of the uploaded picture
 * @param {{tableUuid: string, afterDark: number, band: {from: number, to: number}|null}|null} [p.incidents]
 * @param {string} [p.locationUuid] the world place this map IS
 * @param {{id: string, name: string}} [p.level] core's id and name for a scene's first level
 * @param {object[]} [p.regions] `districtRegionData` rows
 * @param {object[]} [p.tokens] token sources, already placed
 * @param {object|null} [p.grid] the extraction's `grid`, unless the caller passes another
 * @param {number|null} [p.pixelsPerPoint] a grid extraction's scale, measured live
 * @param {number} [p.shiftX] the lattice shift, a grid extraction only
 * @param {number} [p.shiftY]
 * @param {string|null} [p.mapSystem] the travel system the map declares;
 *   `journey` for a grid extraction and `settlement` otherwise when not given
 * @param {object[]} [p.walls] `wallSources` rows, already in scene pixels
 * @param {{src: string, name: string}[]} [p.storeys] the storeys above the
 *   first, bottom up, each a level over the last at core's own default height
 *   of four cells' distance
 * @param {string} [p.indoorName] what a walled map's indoor Region is called
 * @param {{width: number, height: number}|null} [p.canvas] the padded canvas a
 *   grid extraction is laid on (`gridScenePlan`); the picture's own size otherwise
 * @param {{fit: string, anchorX: number, anchorY: number, scaleX: number, scaleY: number, offsetX: number, offsetY: number}|null} [p.textures]
 *   where the first level's picture sits inside the scene rectangle (core's level
 *   `textures` placement, in scene pixels, its offsets whole numbers); the picture
 *   fills the rectangle when none is given
 * @param {object[]} [p.routes] a region output's route rows (roads, rivers), in
 *   the shape of `walls`, appended to the scene's walls after the indoor test, so
 *   a route never makes a map indoors or turns on walled sight
 */
export function sceneData({
  id, book, name, extraction, src, incidents = null, folderId = null, locationUuid = "", level = { id: "defaultLevel0000", name: "Level" },
  regions = [], tokens = [], grid = extraction?.grid ?? null, pixelsPerPoint = null, shiftX = 0, shiftY = 0, mapSystem = null, walls = [],
  storeys = [], indoorName = "", canvas = null, textures = null, routes = [],
}) {
  const frame = grid ? sceneFrame({ ...extraction, grid }, { pixelsPerPoint: pixelsPerPoint ?? gridScale({ grid }) }) : sceneFrame(extraction);
  const cell = !grid && cellScale(extraction) ? extraction.cell : null;
  const storey = Number(grid?.distance) * 4;
  const above = grid ? storeys : [];
  const levels = [
    {
      _id: level.id, name: level.name, background: { src, color: "#ffffff" }, ...(above.length ? { elevation: { bottom: 0, top: storey } } : {}),
      ...(textures ? { textures: { ...textures } } : {}),
    },
    ...above.map((s, i) => ({
      _id: storeyLevelId(i + 1), name: s.name, background: { src: s.src, color: "#ffffff" },
      elevation: { bottom: (i + 1) * storey, top: (i + 2) * storey },
    })),
  ];
  // A map opens on the storey most of its places stand on, the lowest of equals.
  const held = levels.map((_, i) => tokens.filter((t) => (t.storey ?? 0) === i).length);
  const opens = levels[held.indexOf(Math.max(...held))] ?? levels[0];
  /** @type {(n: unknown) => {level: string, elevation?: number}} */
  const standing = (n) => (Number(n) > 0 ? { level: String(levels[Number(n)]?._id), elevation: Number(n) * storey } : { level: level.id });
  const indoors = walls.length
    ? [indoorRegionData({
        name: indoorName,
        rect: { x: 0, y: 0, width: canvas?.width ?? frame.width, height: canvas?.height ?? frame.height },
        levels: above.length ? levels.map((l) => l._id) : [],
        lair: planSays(extraction, mapSystem),
      })]
    : [];
  return {
    name,
    folder: folderId,
    active: false,
    navigation: false,
    width: frame.width,
    height: frame.height,
    padding: 0,
    levels,
    initialLevel: opens._id,
    ...(grid
      ? {
          grid: {
            type: gridTypeFor(grid.family, Boolean(grid.even)),
            size: frame.gridPixels,
            distance: Number(grid.distance),
            units: DISTANCE_UNITS[grid.units]?.abbr ?? grid.units,
          },
          padding: GRID_SCENE_PADDING,
          shiftX: Number(shiftX) || 0,
          shiftY: Number(shiftY) || 0,
        }
      : {
          grid: {
            type: 0,
            size: GRID_PIXELS,
            distance: cell ? Number(cell.distance) : GRID_PIXELS,
            units: cell ? (DISTANCE_UNITS[cell.units]?.abbr ?? cell.units) : "ft",
          },
        }),
    ...(walls.length ? structuredClone(WALLED_SIGHT) : { tokenVision: false, fog: { mode: FOG_DISABLED } }),
    regions: [...regions, ...indoors],
    tokens: tokens.map(({ storey: n = 0, ...token }) => ({ ...token, ...standing(n) })),
    walls: routes.length ? [...walls, ...routes] : walls,
    flags: {
      [MODULE_ID]: {
        cookbook: sourceStamp({ id, book, kind: SCENE_KIND }, { require: ["id", "book", "kind"] }),
        ...(locationUuid ? { [SCENE_LINK_FLAG]: locationUuid } : {}),
        ...(extraction.part ? { [SCENE_PART_FLAG]: extraction.part } : {}),
        battlemap: {
          calibrated: true,
          distance: grid ? Number(grid.distance) : cell ? Number(cell.distance) : GRID_PIXELS,
          autoScale: false,
          mapSystem: mapSystem ?? (grid ? "journey" : "settlement"),
          blockFeet: extraction.blockFeet > 0 ? extraction.blockFeet : null,
          ...(incidents?.tableUuid
            ? {
                incidents: {
                  tableUuid: incidents.tableUuid,
                  afterDark: incidents.afterDark || null,
                  bandFrom: incidents.band?.from ?? null,
                  bandTo: incidents.band?.to ?? null,
                },
              }
            : {}),
        },
      },
    },
  };
}

/**
 * Region data for one quarter: its outline carried into the frame, shown to
 * everyone in its own colour and locked against a stray drag, carrying the
 * District behaviour with the quarter's own list when the world holds it, and
 * linked to the quarter's place when the world holds that.
 *
 * @param {object} district one row of the extraction's `districts`
 * @param {object} frame `sceneFrame(extraction)`
 * @param {object} p
 * @param {string} p.name the quarter's name in this world
 * @param {string} p.districtType the District behaviour's sub-type id
 * @param {string} [p.specialTableUuid]
 * @param {number} [p.specialAfterDark] what the special list adds after dark
 *   (`afterDarkShift` of its own rows); written as stated, zero included, so
 *   the behaviour never shows a blank the map step would fill again
 * @param {string} [p.locationUuid] the world place this quarter IS
 */
export function districtRegionData(district, frame, {
  name, districtType, specialTableUuid = "", specialAfterDark = 0, locationUuid = "", visibility = 2,
}) {
  return {
    name,
    ...(district.color ? { color: district.color } : {}),
    visibility,
    locked: true,
    shapes: [{ type: "polygon", points: ringToScene(district.outline, frame), hole: false }],
    behaviors: [{
      type: districtType,
      name,
      system: specialTableUuid ? { specialTableUuid, specialAfterDark: Number(specialAfterDark) || 0 } : {},
    }],
    flags: { [MODULE_ID]: { cookbook: { place: district.place }, ...(locationUuid ? { [SCENE_LINK_FLAG]: locationUuid } : {}) } },
  };
}

/**
 * Region data for one keyed place's rooms: its outlines carried into the
 * frame as one Region, its `holes` cut out, linked to the place and carrying no
 * behaviour of its own. Drawn only while the Regions layer is active, so no
 * player reads the plan off it.
 * @param {{id: string, outline: number[][], holes?: number[][], storey?: number, lair?: boolean}} spot one row of the extraction's `places`; `lair`: the page calls the room somebody's lair
 * @param {{toScene: (x: number, y: number) => number[]}} frame `sceneFrame(extraction)`
 * @param {{name: string, locationUuid: string, levels?: string[], color?: string|null}} p `levels`: the scene levels it stands on, none for all; `color`: its colour from `regionColors`, none for core's own
 * @returns {object} the Region's source
 */
export function placeRegionData(spot, frame, { name, locationUuid, levels = [], color = null }) {
  const shape = (/** @type {number[]} */ ring, /** @type {boolean} */ hole) => ({ type: "polygon", points: ringToScene(ring, frame), hole });
  return {
    name,
    ...(color && { color }),
    visibility: REGION_VISIBILITY_LAYER,
    locked: true,
    shapes: [...spot.outline.map((r) => shape(r, false)), ...(spot.holes ?? []).map((r) => shape(r, true))],
    ...(levels.length ? { levels: [...levels] } : {}),
    behaviors: spot.lair ? [lairZone(name, "in")] : [],
    flags: { [MODULE_ID]: { cookbook: { place: spot.id }, [SCENE_LINK_FLAG]: locationUuid } },
  };
}

/**
 * Region data for an indoor map's roof: the rectangle `rect` over the whole
 * canvas, drawn only while the Regions layer is active and locked, on the
 * levels named (none: every level of a one-level scene), carrying core's
 * `suppressWeather`, so no weather a scene is given is drawn under it. Flagged
 * `cookbook.indoors`, which tells it from the map's other Regions.
 *
 * @param {object} p
 * @param {string} p.name
 * @param {{x: number, y: number, width: number, height: number}} p.rect
 * @param {string[]} [p.levels] the scene level ids it stands on
 * @param {string} [p.lair] what the map as a whole says of lairs (`lib/lair-ground.mjs`)
 */
export function indoorRegionData({ name, rect, levels = [], lair = "" }) {
  return {
    name,
    visibility: REGION_VISIBILITY_LAYER,
    locked: true,
    shapes: [{ type: "rectangle", x: rect.x, y: rect.y, width: rect.width, height: rect.height, rotation: 0, hole: false }],
    ...(levels.length ? { levels: [...levels] } : {}),
    behaviors: [{ type: SUPPRESS_WEATHER_TYPE, name, system: {} }, ...(lair ? [lairZone(name, lair)] : [])],
    flags: { [MODULE_ID]: { cookbook: { indoors: true } } },
  };
}

/**
 * The senses a terrain wall carries: core's Terrain wall tool, light, sight
 * and sound LIMITED and movement NORMAL from `CONST.EDGE_SENSE_TYPES`, spelled
 * as numbers because the data is built where Foundry is not loaded.
 */
const TERRAIN_SENSES = Object.freeze({ light: 10, sight: 10, sound: 10, move: 20 });

/**
 * The senses an invisible wall carries: core's Invisible wall tool, light,
 * sight and sound NONE and movement NORMAL, spelled as numbers for the same
 * reason.
 */
const INVISIBLE_SENSES = Object.freeze({ light: 0, sight: 0, sound: 0, move: 20 });

/**
 * What a typed door's wall carries: its record, and core's state where it is not simply shut.
 * @param {{ds: number, state: object}} held
 */
const heldDoor = ({ ds, state }) => ({ ...(ds && { ds }), flags: { [MODULE_ID]: { [DOOR_FLAG]: state } } });

/**
 * Wall data for traced walls: each segment's page points carried through the
 * frame and rounded to whole pixels, as core's wall coordinates must be. A
 * segment the rounding collapses to a point is dropped. A plain wall takes
 * core's defaults, so it blocks all four senses; a `terrain` segment takes
 * `TERRAIN_SENSES`, so it blocks movement and only the second wall a sense
 * crosses; an `invisible` segment takes `INVISIBLE_SENSES`, so it blocks
 * movement alone. The door type is the trace's.
 *
 * On a plan of storeys each segment stands on its own storey's level: a
 * segment tagged `storey` (`traceStoreys`) takes `levels` of the one id
 * `levelIds` holds at that ordinal. Core puts a wall whose `levels` is empty
 * on every level, so a map of one storey states none.
 *
 * @param {{c: number[], door: number, storey?: number, terrain?: boolean, invisible?: boolean, held?: {ds: number, state: object}}[]} walls
 *   `traceWalls` or `traceStoreys` output, in page points, its doors typed or not (`door-dots.mjs`)
 * @param {{gridPixels: number, toScene: (x: number, y: number) => [number, number]}} frame the frame the map's picture is placed by
 * @param {string[]|null} [levelIds] the scene's level id of each storey, the first first
 * @returns {{c: number[], door: number, levels?: string[]}[]}
 */
export function wallSources(walls, frame, levelIds = null) {
  /** @type {import("./wall-tight.mjs").WallRow[]} */
  const out = [];
  for (const { c, door, storey, terrain, invisible, held } of walls ?? []) {
    const [x0, y0] = frame.toScene(c[0], c[1]);
    const [x1, y1] = frame.toScene(c[2], c[3]);
    const seg = [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)];
    if (seg[0] === seg[2] && seg[1] === seg[3]) continue;
    const row = terrain ? { c: seg, door: 0, ...TERRAIN_SENSES } : invisible ? { c: seg, door: 0, ...INVISIBLE_SENSES } : { c: seg, door: Number(door) || 0, ...(held && heldDoor(held)) };
    const level = levelIds && Number.isInteger(storey) ? levelIds[storey] : undefined;
    out.push(level ? { ...row, levels: [level] } : row);
  }
  return tightWalls(out, frame.gridPixels);
}

/**
 * Ambient light sources for an extraction's `lights`: each point carried
 * through the placed frame and rounded to whole pixels, as core's light
 * coordinates must be. A light is named for its kind (`name`), stands unlit
 * (`hidden`) when the row says `lit: false`, and carries the kind and its index
 * in the row's `lights` in `flags[MODULE_ID].cookbook` (`light`, `n`), which is
 * what a rebuild twins a world light by. Its radii are `radius(kind)`'s
 * `{bright, dim}` in the scene's own distance units, rounded to a hundredth; a
 * null reach, or a kind with no figure, is written as 0, which core treats as
 * a light that shines nowhere. Its colour, alpha and animation are its kind's
 * look in lib's light table (`lightLook`), in the row's `tone` where it states one.
 *
 * On a plan of storeys a light stands on its storey's level (`levelIds` at that
 * ordinal, 0 when the row states none) at that level's bottom (`levelBottoms`),
 * and its point is in that storey's own page points, carried to the first
 * storey's the way a link end's box is (`linkBoxOnFirstStorey`).
 *
 * @param {{at: number[], light: string, lit?: boolean, storey?: number, tone?: string}[]} lights the extraction's `lights`
 * @param {object} frame the frame the map's picture is placed by
 * @param {object} p
 * @param {object} p.extraction the extraction the lights belong to
 * @param {(kind: string) => {bright: number|null, dim: number|null}} p.radius
 *   a kind's reach in scene units, null where nothing was imported
 * @param {(kind: string) => string} p.name what a light of this kind is called
 * @param {string[]|null} [p.levelIds] the scene's level id of each storey, the first first
 * @param {number[]|null} [p.levelBottoms] each level's bottom elevation, in the same order
 * @returns {object[]} AmbientLight sources, without ids
 */
export function lightSources(lights, frame, { extraction, radius, name, levelIds = null, levelBottoms = null }) {
  const kindLook = (kind, tone) => {
    const { color, alpha, animation } = lightLook(kind, tone);
    return { color, alpha, animation: { ...animation } };
  };
  const reach = (feet) => (isNum(feet) ? Math.round(feet * 100) / 100 : 0);
  return (lights ?? []).map((l, n) => {
    const storey = levelIds ? Number(l.storey) || 0 : 0;
    const box = linkBoxOnFirstStorey({ x0: l.at[0], x1: l.at[0], y0: l.at[1], y1: l.at[1] }, extraction, storey);
    const [x, y] = frame.toScene(box?.x0 ?? l.at[0], box?.y0 ?? l.at[1]);
    const { bright, dim } = radius(l.light) ?? {};
    return {
      name: name(l.light),
      x: Math.round(x),
      y: Math.round(y),
      ...(levelIds ? { levels: [levelIds[storey]], elevation: levelBottoms?.[storey] ?? 0 } : {}),
      config: { bright: reach(bright), dim: reach(dim), ...kindLook(l.light, l.tone) },
      ...(l.lit === false ? { hidden: true } : {}),
      flags: { [MODULE_ID]: { cookbook: { light: l.light, n } } },
    };
  });
}

/**
 * Where a place's token goes: its top-left corner, so that the token's middle
 * is the extraction's point. `size` is in cells of `gridPixels`, the frame's own
 * cell size unless given, so a pin is half a cell on any extraction's grid.
 * @returns {{x: number, y: number, width: number, height: number}}
 */
export function placeTokenAt(at, frame, { size = PLACE_TOKEN_SIZE, gridPixels = frame.gridPixels ?? GRID_PIXELS } = {}) {
  const [cx, cy] = frame.toScene(at[0], at[1]);
  const half = (size * gridPixels) / 2;
  return { x: Math.round(cx - half), y: Math.round(cy - half), width: size, height: size };
}

/**
 * The boxes a zone row may lay over its printed figures, and the field and
 * pattern each compiles to. The target has two: `targetAt` over a throw
 * printed "<n>+", `chanceAt` over one printed in words; a row gives one.
 * `targetNightAt` reads the target a page prints for the hours after dark,
 * beside a day figure. `surelyAt` stands for a target too, over a phrase that rolls the list every
 * turn with no throw: a target of 1, which every die makes. `everyAt` reads by `countWord`, or by `perUnit` where its box holds a unit
 * with no count before it (the compiler chooses). `travelAt` reads the
 * multiplier the page states for the day's miles inside the zone.
 */
export const ZONE_FIGURES = Object.freeze([
  Object.freeze({ at: "targetAt", field: "target", pattern: "throw" }),
  Object.freeze({ at: "chanceAt", field: "target", pattern: "rollTarget" }),
  Object.freeze({ at: "surelyAt", field: "target", pattern: "perUnit" }),
  Object.freeze({ at: "targetNightAt", field: "targetNight", pattern: "throw" }),
  Object.freeze({ at: "everyAt", field: "every", pattern: "countWord" }),
  Object.freeze({ at: "levelAt", field: "dungeonLevel", pattern: "int" }),
  Object.freeze({ at: "dayAt", field: "dayThrows", pattern: "countWord" }),
  Object.freeze({ at: "nightAt", field: "nightThrows", pattern: "countWord" }),
  Object.freeze({ at: "travelAt", field: "travel", pattern: "factor" }),
]);

/**
 * Everything wrong with a zone row's `zone` block, as sentences; empty when it
 * holds together. `entries` is `extractionContext` of the ZONE'S OWN book: its
 * table must be one of that book's lists and its place one of that book's
 * places, while the scene it lies over may be any book's and is resolved where every cookbook is in view.
 * @param {object} zone the row's `zone` block
 * @param {Record<string, {kind?: string}>} [entries]
 */
export function zoneProblems(zone, entries = {}) {
  const out = [];
  if (typeof zone?.scene !== "string" || !zone.scene) out.push("scene must name a scene extraction by id");
  if (zone?.table !== undefined && entries[zone.table]?.kind !== "kind.rolltable") out.push(`table "${zone?.table}" is not a roll table of this book`);
  if (zone?.place !== undefined && entries[zone.place]?.kind !== "kind.location") out.push(`place "${zone?.place}" is not a place of this book`);
  const ring = zone?.outline;
  if (!Array.isArray(ring) || ring.length < 6 || ring.length % 2 || !ring.every(isNum)) out.push("outline needs at least three numeric points");
  if (zone?.cadence !== undefined && !ZONE_CADENCES.includes(zone.cadence)) out.push(`cadence must be one of ${ZONE_CADENCES.map((c) => JSON.stringify(c)).join(", ")}`);
  if (["targetAt", "chanceAt", "surelyAt"].filter((at) => zone?.[at] !== undefined).length > 1) out.push("targetAt, chanceAt and surelyAt all read the target; give one");
  if (zone?.targetNightAt !== undefined && zone?.targetAt === undefined && zone?.chanceAt === undefined) out.push("targetNightAt needs the day figure beside it (targetAt or chanceAt)");
  for (const { at } of ZONE_FIGURES) {
    const b = zone?.[at];
    if (b === undefined) continue;
    const edges = ["x0", "x1", "y0", "y1"].every((k) => isNum(b?.[k]));
    if (!Number.isInteger(b?.page) || b.page < 1 || !edges || !(b.x0 < b.x1) || !(b.y0 < b.y1)) out.push(`${at} needs a page and a box with x0 < x1 and y0 < y1`);
  }
  return out;
}

/**
 * Whether a zone's outline covers its extraction's whole crop. An outline lies
 * inside the crop (`test-cookbook-coherence`), so it covers the crop when its
 * area is the crop's.
 */
export function coversCrop(outline, crop) {
  const area = Number(crop?.w) * Number(crop?.h);
  return area > 0 && polygonArea(outline) >= area * (1 - 1e-6);
}

/** An offset list as core's grid shape stores it: whole `{i, j}` pairs, any other entry dropped. */
const gridOffsets = (hexes) => (hexes ?? [])
  .map((h) => ({ i: Number(h?.i), j: Number(h?.j) }))
  .filter((h) => Number.isInteger(h.i) && Number.isInteger(h.j));

/**
 * Region data for one zone: visible to the Judge only and locked against a
 * stray drag, carrying the encounter-zone behaviour with the zone's list and
 * figures, and flagged with the zone it answers to. A zone over its map's
 * whole picture (`whole`) is drawn on the Regions layer alone.
 *
 * Its shape is core's own `grid` shape over the snapped cells when `hexes` are
 * given — the offsets `offsetsInside` kept — so the cells are the Region's and
 * a Judge adds or removes one with the Regions layer's grid tool; else the
 * outline carried through the frame.
 *
 * @param {object} zone the compiled row's `zone` block
 * @param {object} frame `sceneFrame` of the extraction it lies over
 * @param {object} p
 * @param {string} p.name the zone's name in this world
 * @param {string} [p.tableUuid] the imported list, when the world holds it
 * @param {number} [p.target] the encounter target read off the page
 * @param {number} [p.targetNight] the target after dark read off the page; 0 keeps the day's
 * @param {string} [p.placeUuid] the place a hit names, when the world or the Adventure holds it
 * @param {number} [p.every] the delve's throw interval in turns, read off the page; 0 inherits
 * @param {number} [p.dungeonLevel] the floor's dungeon level, read off the page; 0 does not scale
 * @param {string} [p.cadence] defaults to the row's own
 * @param {number} [p.dayThrows] read off the page; 0 inherits
 * @param {number} [p.nightThrows]
 * @param {number} [p.travel] the multiplier on the day's miles read off the page; 0 states none
 * @param {string} [p.cite] the page the zone's row cites, kept on the Region for the tooltips that name its figures
 * @param {{i: number, j: number}[]} [p.hexes] the live grid's offsets the zone covers
 * @param {boolean} [p.whole] the zone is drawn on the Regions layer alone: its outline covers the extraction's crop (`coversCrop`), or the map is a delve
 * @param {string} p.book the zone's book
 * @param {string} p.id the zone's cookbook id
 */
export function zoneRegionData(zone, frame, {
  name, tableUuid = "", placeUuid = "", target = 0, targetNight = 0, every = 0, dungeonLevel = 0, cadence = zone?.cadence ?? "", dayThrows = 0, nightThrows = 0, travel = 0, cite = "", hexes = [], whole = false, book, id,
}) {
  const offsets = gridOffsets(hexes);
  const shapes = offsets.length
    ? [{ type: "grid", offsets, origin: null, hole: false }]
    : [{ type: "polygon", points: ringToScene(zone.outline, frame), hole: false }];
  return {
    name,
    visibility: whole ? REGION_VISIBILITY_LAYER : REGION_VISIBILITY_GAMEMASTER,
    locked: true,
    shapes,
    behaviors: [{
      type: ZONE_BEHAVIOR_TYPE,
      name,
      system: {
        tableUuid: tableUuid || null,
        placeUuid: placeUuid || null,
        encounterTarget: Number(target) || 0,
        encounterTargetNight: Number(targetNight) || 0,
        encounterEvery: Number(every) || 0,
        dungeonLevel: Number(dungeonLevel) || 0,
        journeyCadence: ZONE_CADENCES.includes(cadence) ? cadence : "",
        dayThrows: Number(dayThrows) || 0,
        nightThrows: Number(nightThrows) || 0,
        travelFactor: Number(travel) || 0,
      },
    }],
    flags: { [MODULE_ID]: { cookbook: { zone: id, book, ...(cite ? { cite } : {}) } } },
  };
}

/**
 * A zone's region source carried onto a map whose picture's corner sits at
 * another point of the canvas: every shape moved by `by`, the new corner less
 * the old. A `grid` shape's cells are read again, each cell's centre on the
 * old lattice (`centreOf`) moved by `by` and looked up on the new one
 * (`offsetOf`), since a hex lattice's offsets do not move by whole rows;
 * without both lattices its cells are kept. The source is returned as it is
 * when the corner has not moved.
 *
 * @param {object} zone a region's source (`toObject()`)
 * @param {{x: number, y: number}} by
 * @param {object} [lattices]
 * @param {((p: {x: number, y: number}) => {i: number, j: number})|null} [lattices.offsetOf] the new canvas's
 * @param {((o: {i: number, j: number}) => {x: number, y: number})|null} [lattices.centreOf] the old canvas's
 * @returns {object}
 */
export function zoneMovedBy(zone, by, { offsetOf = null, centreOf = null } = {}) {
  const dx = Number(by?.x) || 0;
  const dy = Number(by?.y) || 0;
  if (!dx && !dy) return zone;
  const shapes = (zone.shapes ?? []).map((shape) => {
    const moved = { ...shape };
    if (Array.isArray(shape.points)) moved.points = shape.points.map((v, k) => v + (k % 2 ? dy : dx));
    if (Number.isFinite(shape.x)) moved.x = shape.x + dx;
    if (Number.isFinite(shape.y)) moved.y = shape.y + dy;
    if (Number.isFinite(shape.origin?.x) && Number.isFinite(shape.origin?.y)) moved.origin = { x: shape.origin.x + dx, y: shape.origin.y + dy };
    if (shape.type === "grid" && offsetOf && centreOf) {
      moved.offsets = gridOffsets((shape.offsets ?? []).map((o) => {
        const c = centreOf(o);
        const { i, j } = offsetOf({ x: c.x + dx, y: c.y + dy });
        return { i, j };
      }));
    }
    return moved;
  });
  return { ...zone, shapes };
}

/** The page corner of storey `level` of an extraction: its crop's for 0, else that corner of `levels`. */
const storeyCorner = (extraction, level) => (level > 0 ? extraction?.levels?.[level - 1] : extraction?.crop) ?? null;

/**
 * A link end's box carried to the storey its extraction's frame is drawn from:
 * the box less its own storey's corner, plus the crop's. Null when the extraction
 * has no such storey.
 * @returns {{x0: number, x1: number, y0: number, y1: number}|null}
 */
export function linkBoxOnFirstStorey(box, extraction, level = 0) {
  const from = storeyCorner(extraction, Number(level) || 0);
  const to = extraction?.crop;
  if (!from || !to || !isNum(from.x) || !isNum(from.y)) return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return { x0: box.x0 + dx, x1: box.x1 + dx, y0: box.y0 + dy, y1: box.y1 + dy };
}

/** The canvas rectangle a box in page points covers through a frame, at least one cell of `frame.gridPixels` each way. */
export function linkRect(box, frame) {
  const corners = [[box.x0, box.y0], [box.x1, box.y1]].map(([x, y]) => frame.toScene(x, y));
  const cell = frame.gridPixels ?? GRID_PIXELS;
  const span = (a, b) => {
    const size = Math.max(Math.abs(b - a), cell);
    return [Math.round((a + b) / 2 - size / 2), Math.round(size)];
  };
  const [x, width] = span(corners[0][0], corners[1][0]);
  const [y, height] = span(corners[0][1], corners[1][1]);
  return { x, y, width, height };
}

/** The nine words of `compassOf`, from the top-left by rows. */
export const COMPASS = Object.freeze(["nw", "n", "ne", "w", "c", "e", "sw", "s", "se"]);

/** Where a rectangle's middle sits on an area, by thirds of it: one of `COMPASS`. */
export function compassOf(rect, area) {
  const third = (at, from, size) => (size > 0 ? Math.min(2, Math.max(0, Math.floor(((at - from) / size) * 3))) : 1);
  const col = third(rect.x + rect.width / 2, area.x, area.width);
  const row = third(rect.y + rect.height / 2, area.y, area.height);
  return COMPASS[row * 3 + col];
}

/** The rectangle a set of rectangles spans together; null for none. */
export function spanOf(rects) {
  if (!rects.length) return null;
  const x = Math.min(...rects.map((r) => r.x));
  const y = Math.min(...rects.map((r) => r.y));
  return { x, y, width: Math.max(...rects.map((r) => r.x + r.width)) - x, height: Math.max(...rects.map((r) => r.y + r.height)) - y };
}

/**
 * A link end's identity: its scene, storey and box carried to the first
 * storey (`linkBoxOnFirstStorey`), so that two rows naming one spot share it.
 * A level link's one region is keyed by its scene and that box alone, and a
 * landing says it is one, since the way back may start from the same box.
 */
export function linkEndKey(scene, box, level = null, mode = "") {
  const r = (v) => Math.round(Number(v) * 100) / 100;
  return `${scene}|${level === null ? "levels" : Number(level) || 0}|${[box.x0, box.y0, box.x1, box.y1].map(r).join(",")}${mode === "landing" ? "|landing" : ""}`;
}

/** The lang keys a link's teleport asks with: one way on, or a choice between several. */
export const LINK_ASK = Object.freeze({ one: `${LANG_PREFIX}.ui.sceneLinkAsk`, several: `${LANG_PREFIX}.ui.sceneLinkAskWhich` });

/**
 * What a teleport asks once it leads to `n` ends: it asks where it leads to
 * several or already asked, in the module's words for one way or a choice; a
 * question the Judge wrote is kept.
 * @param {object} system the `teleportToken` behaviour's system data
 * @returns {{choice: boolean, revealed: string|null}}
 */
export function linkQuestion(system, n) {
  const choice = Boolean(system?.choice) || n > 1;
  const ask = n > 1 ? LINK_ASK.several : LINK_ASK.one;
  const said = system?.dialog?.revealed ?? null;
  const theirs = said !== null && !Object.values(LINK_ASK).includes(said);
  return { choice, revealed: choice && !theirs ? ask : said };
}

/**
 * Region data for one end of a scene link: the rectangle (`linkRect`), seen
 * only by the GM and locked, on the levels named (none: every level of a
 * one-level scene), carrying one behaviour.
 *
 * A `teleport` end carries core's `teleportToken` toward `destinations`, the
 * other ends' region uuids, placed at random in the arrival box; it asks first
 * when `choice` is set, through a lang key core localizes as it shows the
 * dialog. A `level` end carries core's `changeLevel`, which offers every other
 * level the region stands on and keeps the token's spot. A `stair` end is a
 * `teleport` that never asks: it stands on its `band` alone and sets the token
 * down on the same spot of the other level, off the grid's centers, since the
 * nearest one may lie on the way back; a `landing` is that spot's outline and
 * carries no behaviour. A `secret` end's
 * behaviour is made switched off, for the Judge to switch on once it is found.
 *
 * @param {object} p
 * @param {string} p.name
 * @param {{x: number, y: number, width: number, height: number}} p.rect
 * @param {string[]} [p.levels] the scene level ids it stands on
 * @param {"teleport"|"level"|"stair"|"landing"} p.mode
 * @param {number[]|null} [p.band] a stair's outline in scene pixels, in place of `rect`
 * @param {{bottom: number, top: number}|null} [p.elevation] the span a stair's end stands in (`stairRegion`)
 * @param {string[]} [p.destinations]
 * @param {boolean} [p.choice]
 * @param {boolean} [p.secret]
 * @param {string} p.end its `linkEndKey`
 * @param {string[]} p.links the link rows it serves
 * @param {string} p.book the book of the first of them
 */
export function linkRegionData({ name, rect, levels = [], mode, band = null, elevation = null, destinations = [], choice = false, secret = false, end, links, book }) {
  const behavior = mode === "level"
    ? { type: "changeLevel", name, system: { movementActions: [] } }
    : {
        type: "teleportToken",
        name,
        system: {
          destinations: [...destinations],
          placement: mode === "stair" ? "relative" : "random",
          snap: mode !== "stair",
          choice: Boolean(choice),
          revealed: true,
          dialog: { revealed: choice ? (destinations.length > 1 ? LINK_ASK.several : LINK_ASK.one) : null, unrevealed: null },
        },
      };
  return {
    name,
    visibility: REGION_VISIBILITY_GAMEMASTER,
    locked: true,
    shapes: [band
      ? { type: "polygon", points: [...band], hole: false }
      : { type: "rectangle", x: rect.x, y: rect.y, width: rect.width, height: rect.height, rotation: 0, hole: false }],
    ...(levels.length ? { levels: [...levels] } : {}),
    ...(elevation ? { elevation: { bottom: elevation.bottom, top: elevation.top } } : {}),
    behaviors: mode === "landing" ? [] : [secret ? { ...behavior, disabled: true } : behavior],
    flags: { [MODULE_ID]: { cookbook: { link: end, links: [...links], book } } },
  };
}

/**
 * A compendium actor's source, made ready to be created again in the world.
 *
 * Every reference to a document that is in the world, or on its way there, is
 * rewritten to the world's form; a reference to anything staying behind (a
 * person on a roster) is left pointing at the library. The `worldCopy` flag
 * tells a copy from a document the Judge made, and `compendiumSource` says what
 * it is a copy of.
 *
 * A copy states `ownership.default` NONE, and the caller must keep it
 * (`fromCompendium`'s `clearOwnership: false`). See docs/importer/DECISIONS.md,
 * "A map and what stands on it are world documents, owned by nobody (2026-09-17)".
 *
 * A lair copy keeps the monster it is the lair of and nothing its library
 * place rolled (`lairForCopy`): no group, no note, and no roster row for the
 * group, so the copy rolls its own.
 *
 * @param {object} source the document's `toObject()`; not changed
 * @param {Map<string, string>} worldIds library id to world id, for every
 *   document that is in the world or on its way there — the same id when the
 *   copy keeps it, another when the world already held its own
 * @param {object} [p]
 * @param {string|null} [p.folderId] the world folder the copy is filed in
 * @param {string} [p.sourceUuid] the library document's uuid
 */
export function worldCopySource(source, worldIds, { folderId = null, sourceUuid = "" } = {}) {
  const remap = (uuid) => {
    const m = /^Compendium\.[^.]+\.[^.]+\.Actor\.([A-Za-z0-9]{16})$/.exec(String(uuid ?? ""));
    const to = m ? worldIds.get(m[1]) : null;
    return to ? `Actor.${to}` : (uuid ?? "");
  };
  const copy = JSON.parse(JSON.stringify(source ?? {}));
  copy.folder = folderId;
  copy.ownership = { default: OWNERSHIP_NONE };
  copy.flags = { ...copy.flags, [MODULE_ID]: { ...copy.flags?.[MODULE_ID], worldCopy: true } };
  // A copy holds goods only once a GM says so: a library place's storage flag
  // stays behind unless something stored on it comes along.
  if ((copy.items ?? []).every((item) => !item?.flags?.[MODULE_ID]?.storage)) delete copy.flags[MODULE_ID].storage;
  // A group is a world document: a copy of a lair that had rolled makes its own.
  const lair = copy.flags[MODULE_ID][LAIR_KEY];
  if (lair) {
    const held = lair.group;
    copy.flags[MODULE_ID][LAIR_KEY] = lairForCopy(lair) ?? lair;
    if (held && Array.isArray(copy.system?.roster)) copy.system.roster = copy.system.roster.filter((row) => row?.uuid !== held);
  }
  if (sourceUuid) copy._stats = { ...copy._stats, compendiumSource: sourceUuid };
  const sys = copy.system ?? {};
  for (const key of ["parentUuid", "seatUuid"]) {
    if (typeof sys[key] === "string" && sys[key]) sys[key] = remap(sys[key]);
  }
  for (const key of ["holdings", "relations"]) {
    if (Array.isArray(sys[key])) sys[key] = sys[key].map((row) => ({ ...row, uuid: remap(row?.uuid) }));
  }
  return copy;
}
