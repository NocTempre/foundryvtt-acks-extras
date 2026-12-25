#!/usr/bin/env node
// @ts-check
/**
 * Every map whose walls the importer traces is light tight. Each is rendered off the reference
 * copy and traced as an import does it. No wall may stop just short of another, no door's jamb may
 * stand on nothing, every keyed place must stand on floor, and where the floor is read by its places,
 * no keyed place may see off the map. Each dot of a map's `doors` names one clear door, and a map
 * that lists its doors lists every one but the secret, which may go without. `node tools/importer/check-map-walls.mjs [scene id ...]`.
 */
import fs from "node:fs";
import { gridScale, sceneFrame, storeyLevelId, wallSources } from "../../scripts/importer/scene-binding.mjs";
import { TRACE_PITCH, traceStoreys, traceWalls } from "../../scripts/importer/wall-trace.mjs";
import { cropsOf } from "../../scripts/importer/wall-storeys.mjs";
import { readDots } from "../../scripts/importer/door-dots.mjs";
import { wallGaps } from "../../scripts/importer/wall-tight.mjs";
import { notRun } from "./book-checks.mjs";
import { mapWallsInputsMoved } from "./cookbook-inputs.mjs";
import { COMMUNITY_FILES, FILES, booksMissing } from "./reference-lib.mjs";
import { renderGray } from "./wall-key-lib.mjs";

const PDFS = { ...FILES, ...COMMUNITY_FILES };
const NAME = "map walls";
const AT_ONCE = 3;
const RAYS = 360;
const TURN = (2 * Math.PI) / RAYS;
/** @typedef {{id: string, at: [number, number], storey?: number}} Place */
/** @typedef {{x: number, y: number, w: number, h: number}} Crop */
/** @typedef {{page: number, crop: Crop, levels?: {x: number, y: number}[], grid: {box: {w: number}}, places: Place[], walls?: {floor?: string}, doors?: import("../../scripts/importer/door-dots.mjs").DoorEntry[]}} Scene */
/** @typedef {{c: number[], door: number, levels?: string[]}} Row */
/** @typedef {{gridPixels: number, toScene: (x: number, y: number) => [number, number]}} Frame */
const only = process.argv.slice(2);
/** @type {(id: string) => Record<string, Scene & {scene?: Scene}>} */
const scenesOf = (id) => {
  /** @type {unknown} */
  const cookbook = JSON.parse(fs.readFileSync(new URL(`../../cookbook/${id}.json`, import.meta.url), "utf8"));
  return /** @type {{scenes: Record<string, Scene>}} */ (cookbook).scenes;
};
const books = ["ax1", "ax2", "ax3", "ax5", "ax6", "oys"];

/**
 * Whether a ray from a point meets no wall.
 * @type {(rows: {c: number[]}[], from: number[], angle: number) => boolean}
 */
const seesOut = (rows, [x = 0, y = 0], angle) => {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  return !rows.some(({ c: [x0 = 0, y0 = 0, x1 = 0, y1 = 0] }) => {
    const [u, v] = [x1 - x0, y1 - y0];
    const den = dx * v - dy * u;
    const t = ((x0 - x) * v - (y0 - y) * u) / den;
    const s = ((x0 - x) * dy - (y0 - y) * dx) / den;
    return den !== 0 && t > 0 && s >= 0 && s <= 1;
  });
};

/**
 * The dots of a map that name no one door, and the ordinary doors of such a map nothing names.
 * @param {string} id
 * @param {unknown} walls
 * @param {Scene} scene
 */
function doorFaults(id, walls, scene) {
  if (!scene.doors) return [];
  const { unclear, bare } = readDots(/** @type {import("../../scripts/importer/door-dots.mjs").Traced[]} */ (walls), scene);
  return [...unclear.map((i) => `${id}: doors[${i}] has no clear nearest door`), ...bare.filter(({ door }) => door === 1).map(({ c }) => `${id}: nothing names the door at ${c.map(Math.round).join(", ")}`)];
}

/**
 * What is wrong with one map's walls.
 * @type {(book: string, id: string, scene: Scene) => Promise<string[]>}
 */
async function faultsOf(book, id, scene) {
  const crops = cropsOf(scene);
  const scale = TRACE_PITCH / scene.grid.box.w;
  const { images: [first, ...rest] } = await renderGray({ pdf: PDFS[/** @type {keyof typeof PDFS} */ (book)], book, page: scene.page, crops, scale });
  if (!first) return [`${id}: no picture`];
  const { walls, digest } = rest.length ? traceStoreys([first, ...rest], scene, scale) : traceWalls(first, scene, scale);
  const { fillsUnplaced: lost = 0 } = /** @type {{fillsUnplaced?: number}} */ (digest);
  const frame = /** @type {(scene: unknown, scale: {pixelsPerPoint: number|null}) => Frame} */ (sceneFrame)(scene, { pixelsPerPoint: gridScale({ grid: scene.grid }) });
  const levels = crops.map((_, i) => storeyLevelId(i));
  const rows = /** @type {Row[]} */ (wallSources(walls, frame, rest.length ? levels : null));
  return levels.flatMap((level, i) => {
    const here = rest.length ? rows.filter((row) => row.levels?.includes(level)) : rows;
    const gaps = wallGaps(here, frame.gridPixels).map((at) => `${id}: a gap at scene ${at.join(", ")} on storey ${i}`);
    const places = scene.walls?.floor === "places" ? scene.places.filter((p) => (p.storey ?? 0) === i) : [];
    const out = places.filter((p) => Array.from({ length: RAYS }, (_, a) => a * TURN).some((a) => seesOut(here, frame.toScene(...p.at), a)));
    return [...gaps, ...out.map((p) => `${id}: ${p.id} sees off the map`)];
  }).concat(lost ? [`${id}: ${lost} keyed place(s) stand on no floor`] : [], doorFaults(id, walls, scene));
}

const decision = mapWallsInputsMoved();
if (!only.length && decision.skip) console.log(`${NAME}: skipped: nothing it reads differs from ${decision.base}`);
else if (!booksMissing(NAME, books)) {
  const jobs = books.flatMap((book) => Object.entries(scenesOf(book)).map(([id, row]) => ({ book, id, scene: row.scene ?? row })))
    .filter(({ id, scene }) => scene.walls && (!only.length || only.includes(id)));
  const count = jobs.length;
  /** @type {string[]} */
  const faults = [];
  const work = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) faults.push(...await faultsOf(job.book, job.id, job.scene));
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    for (const fault of faults) console.error(`FAIL ${fault}`);
    console.log(`${NAME}: ${count} traced map(s), ${faults.length} fault(s)`);
    if (faults.length) process.exitCode = 1;
  } catch (error) {
    if (!String(error).includes("browserType.launch")) throw error;
    notRun(NAME, "no browser to render the pages in");
  }
}
