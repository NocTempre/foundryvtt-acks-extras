#!/usr/bin/env node
// @ts-check
/**
 * Every map whose walls the importer traces is light tight. Each is rendered off the reference
 * copy and traced as an import does it. No wall may stop just short of another, no door's jamb may
 * stand on nothing, every keyed place must stand on floor, and where the floor is read by its places,
 * no keyed place may see off the map. Each dot of a map's `doors` names one clear door, and a map
 * that lists its doors lists every one but the secret, which may go without. With every door shut no
 * room's light may reach the rock behind its walls, the edge of the drawn map counting as a wall; a
 * secret door in a thick wall stands on both of its faces; each side of a room's `outline` where the
 * page draws a wall has one; and no wall stands where the page draws none, but round the ground behind
 * a way out. With every door open, the secret ones too, light still reaches no rock; no door stands
 * in the rock or has a wall right behind it, but for a way out at the map's edge; and every keyed
 * place is reached from the largest way or a way in. A map with no outlines is
 * named, since its light and sides are not judged. A plan joined of its sections' walls is judged on
 * its gaps and its light; what the page draws is judged on the sections.
 * `node tools/importer/check-map-walls.mjs [--pictures <file.json.gz>] [scene id ...]`: with stored
 * renders of the maps in place of the reference copy, only the maps they hold are judged.
 */
import fs from "node:fs";
import zlib from "node:zlib";
import { gridScale, sceneFrame, storeyLevelId, wallSources } from "../../scripts/importer/scene-binding.mjs";
import { TRACE_PITCH, traceStoreys, traceWalls } from "../../scripts/importer/wall-trace.mjs";
import { isJoined, joinWalls } from "../../scripts/importer/wall-join.mjs";
import { ontoPlan, withRooms } from "../../scripts/importer/room-join.mjs";
import { cropsOf } from "../../scripts/importer/wall-storeys.mjs";
import { readDots } from "../../scripts/importer/door-dots.mjs";
import { wallGaps } from "../../scripts/importer/wall-tight.mjs";
import { linkEndBox } from "../../scripts/importer/stair-link.mjs";
import { notRun } from "./book-checks.mjs";
import { isIndoors } from "../../scripts/lib/vocab.mjs";
import { mapWallsInputsMoved } from "./cookbook-inputs.mjs";
import { COMMUNITY_FILES, FILES, booksMissing, booksOn } from "./reference-lib.mjs";
import { TRACED_BESIDE, bareSides, behindWays, drawnThin, drawnWalls, lightLeaks, openNiches, pastTheEdge, renderGray, stillShut, strayWalls } from "./wall-key-lib.mjs";

const PDFS = { ...FILES, ...COMMUNITY_FILES };
const NAME = "map walls";
const AT_ONCE = 3;
const RAYS = 360;
const TURN = (2 * Math.PI) / RAYS;
/** @typedef {{id: string, at: [number, number], storey?: number, outline?: number[][]}} Place */
/** @typedef {{x: number, y: number, w: number, h: number}} Crop */
/** @typedef {{page: number, crop: Crop, levels?: {x: number, y: number}[], grid: {box: {w: number, h: number}}, travel?: string, windows?: boolean, places?: Place[], walls?: {floor?: string, mode?: string}, doors?: import("../../scripts/importer/door-dots.mjs").DoorEntry[]}} Scene */
/** @typedef {{x0: number, y0: number, x1: number, y1: number}} Box */
/** @typedef {{mode: string, ends: {scene: string, box: Box, level?: number}[]}} Link */
/** @typedef {{c: number[], door: number, sight?: number, levels?: string[]}} Row */
/** @typedef {import("../../scripts/importer/wall-join.mjs").Wall & {held?: {ds: number, state: object}}} Wall */
/** @typedef {{gray: Uint8Array, width: number, height: number}} Picture */
/** @typedef {{gridPixels: number, toScene: (x: number, y: number) => [number, number]}} Frame */
const args = process.argv.slice(2);
const stored = args[0] === "--pictures" ? String(args.splice(0, 2)[1]) : "";
const only = args;
/** @type {unknown} */
const kept = stored ? JSON.parse(zlib.gunzipSync(fs.readFileSync(stored)).toString()) : {};
const pictures = /** @type {Record<string, {images: {gray: string, width: number, height: number}[]}>} */ (kept);
/** The gray under which a page has ink at a point. */
const INK = 150;
/** The gray of blank paper. */
const BLANK = 255;
/** @type {(id: string) => Record<string, Scene & {scene?: Scene, link?: Link}>} */
const scenesOf = (id) => {
  /** @type {unknown} */
  const cookbook = JSON.parse(fs.readFileSync(new URL(`../../cookbook/${id}.json`, import.meta.url), "utf8"));
  return /** @type {{scenes: Record<string, Scene>}} */ (cookbook).scenes;
};
const books = booksOn(NAME, ["ax1", "ax2", "ax3", "ax5", "ax6", "oys"]);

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
 * What one storey's walls let through or make up, against what its page draws.
 * @param {string} id
 * @param {Scene} scene
 * @param {Row[]} here the storey's walls in scene pixels
 * @param {Frame} frame
 * @param {{picture: Picture|null, crop: Crop, first: Crop, scale: number, storey: number, ways: Box[]}} page its walls and places stand in the first storey's crop; with no `picture` what the page draws is not judged
 * @returns {string[]}
 */
function lightFaults(id, scene, here, frame, { picture, crop, first, scale, storey, ways }) {
  const cell = scene.grid.box.w;
  const [x, y] = frame.toScene(first.x, first.y);
  const [ax = 0, ay = 0] = frame.toScene(first.x + 1, first.y).map((v, i) => v - (i ? y : x));
  const [dx = 0, dy = 0] = frame.toScene(first.x, first.y + 1).map((v, i) => v - (i ? y : x));
  const area = ax * dy - ay * dx;
  /** @type {(p: number[]) => [number, number]} a point of the scene on its page, which the scene may show turned */
  const back = ([u = 0, v = 0]) => [crop.x + ((u - x) * dy - (v - y) * dx) / area, crop.y + ((v - y) * ax - (u - x) * ay) / area];
  const walls = here.map((row) => ({ ...row, c: [...back(row.c.slice(0, 2)), ...back(row.c.slice(2))], invisible: row.sight === 0 }));
  /** @type {(u: number, v: number) => boolean} */
  const dark = (u, v) => {
    if (!picture) return false;
    const [i, j] = [Math.floor((u - crop.x) * scale), Math.floor((v - crop.y) * scale)];
    return i >= 0 && j >= 0 && i < picture.width && j < picture.height && (picture.gray[j * picture.width + i] ?? BLANK) < INK;
  };
  const rooms = (scene.places ?? []).filter((p) => (p.storey ?? 0) === storey && p.outline?.length).map((p) => ({
    id: p.id,
    rings: (p.outline ?? []).map((ring) => Array.from({ length: ring.length / 2 }, (_, i) => /** @type {[number, number]} */ ([(ring[2 * i] ?? 0) + crop.x - first.x, (ring[2 * i + 1] ?? 0) + crop.y - first.y]))),
  }));
  /** @type {(p: number[]) => string} */
  const spot = (p) => p.map(Math.round).join(", ");
  // A delve has no windows, so a wall there that lets light through is a crack; elsewhere, or on a plan that states it has windows, it is a window, and light is its business.
  const delve = isIndoors(scene.travel) && !scene.windows;
  const shut = delve ? walls : walls.map(({ c, door }) => ({ c, door }));
  /** @type {(page: {image: Picture, crop: Crop, scale: number}) => string[]} */
  const againstPage = (page) => {
    const beside = drawnWalls(page, walls, cell * TRACED_BESIDE[scene.walls?.mode === "grid" ? "grid" : "line"]);
    return [
      ...openNiches(walls, cell).filter(({ c }) => !closing(c)).map(({ c }) => `${id}: a secret door on one side of its wall at ${spot(c.slice(0, 2))}`),
      ...bareSides(walls, cell, rooms, drawnWalls(page, walls)).map(({ id: room, at: [from = [], to = []], long }) => `${id}: a side of ${room} has no wall for ${(long / cell).toFixed(1)} cells, ${spot(from)} to ${spot(to)}`),
      ...strayWalls(walls, cell, beside, drawnThin(page)).filter(({ at }) => !closing(at.flat())).map(({ at: [from = [], to = []], long }) => `${id}: a wall where the page draws none for ${(long / cell).toFixed(1)} cells, ${spot(from)} to ${spot(to)}`),
    ];
  };
  const past = picture ? pastTheEdge(crop, cell, dark) : () => false;
  const open = stillShut(shut, { crop, cell, places: rooms, past, ways, outdoors: !delve });
  const closing = behindWays(walls, crop, cell, rooms, ways);
  /** @type {(rows: typeof shut, when: string) => string[]} */
  const leaks = (rows, when) => lightLeaks(rows, crop, cell, rooms, past).map(({ id: room, share, at }) => `${id}: ${when}, light gets out of ${room ? `${room}, ${Math.round(share * 100)}% of its walls` : `a space without a number, ${at.length} steps of its walls`} lit from behind, as at ${spot(at[Math.floor(at.length / 2)] ?? [])}`);
  return [
    ...leaks(shut, "every door shut"),
    // Open ground lies round a building, so its open doors light it.
    ...(delve ? leaks(shut.filter((row) => !row.door), "every door open") : []),
    ...open.barred.map(({ c }) => `${id}: a wall right behind the door at ${spot(c)}`),
    ...open.stray.map(({ c }) => `${id}: a door in the rock at ${spot(c)}`),
    ...open.cut.map((room) => `${id}: with every door open nothing leads to ${room}`),
    ...(picture ? againstPage({ image: picture, crop, scale }) : []),
  ];
}

/**
 * Where a book's links leave or enter one storey of a map.
 * @type {(id: string, links: Link[], storey: number) => Box[]}
 */
const waysOf = (id, links, storey) => links.flatMap(({ ends }) => ends.filter((end) => end.scene === id && (end.level ?? 0) === storey).flatMap((end) => linkEndBox(end) ?? []));

/** @type {(scene: Scene) => Frame} */
const frameOf = (scene) => /** @type {(scene: unknown, scale: {pixelsPerPoint: number|null}) => Frame} */ (sceneFrame)(scene, { pixelsPerPoint: gridScale({ grid: scene.grid }) });

/**
 * One map's walls traced off its page's pictures, or stored ones.
 * @type {(book: string, id: string, scene: Scene) => Promise<{images: Picture[], walls: Wall[], digest: unknown}|null>}
 */
async function tracedOf(book, id, scene) {
  const crops = cropsOf(scene);
  const scale = TRACE_PITCH / scene.grid.box.w;
  /** @type {{images: Picture[]}} */
  const { images } = stored ? { images: (pictures[id]?.images ?? []).map((image) => ({ ...image, gray: new Uint8Array(Buffer.from(image.gray, "base64")) })) }
    : await renderGray({ pdf: PDFS[/** @type {keyof typeof PDFS} */ (book)], book, page: scene.page, crops, scale });
  const [first, ...rest] = images;
  if (!first) return null;
  return { images, .../** @type {{walls: never[], digest: unknown}} */ (rest.length ? traceStoreys([first, ...rest], scene, scale) : traceWalls(first, scene, scale)) };
}

/**
 * The gaps in a plan joined of its sections' walls, and the light those let through; what their pages draw is judged on the sections themselves.
 * @type {(book: string, id: string, plan: Scene, joined: import("../../scripts/importer/wall-join.mjs").Joined, links: Link[]) => Promise<string[]>}
 */
async function joinedFaults(book, id, plan, joined, links) {
  const scenes = /** @type {Record<string, {scene: Scene & {turn?: number}}>} */ (scenesOf(book));
  const own = new Map(await Promise.all(joined.parts.map(async ({ scene }) => /** @type {const} */ ([scene, scenes[scene] && await tracedOf(book, scene, scenes[scene].scene)]))));
  const lost = joined.parts.filter(({ scene }) => !own.get(scene)?.walls.length).map(({ scene }) => `${id}: ${scene} gives no walls`);
  if (lost.length) return lost;
  const walls = /** @type {Wall[]} */ (joinWalls(joined, ({ scene, on }) => ({ walls: own.get(scene)?.walls ?? [], toPlan: ontoPlan(scenes[scene]?.scene, on, plan) })));
  return planFaults(id, withRooms(plan, (scene) => scenes[scene]?.scene), walls, links);
}

/** @type {(id: string, plan: Scene, walls: Wall[], links: Link[]) => string[]} */
function planFaults(id, plan, walls, links) {
  const frame = frameOf(plan);
  const levels = cropsOf(plan).map((_, i) => storeyLevelId(i));
  const rows = /** @type {Row[]} */ (wallSources(walls, frame, levels));
  const { crop } = plan;
  return levels.flatMap((level, i) => {
    const here = rows.filter((row) => row.levels?.includes(level));
    const light = lightFaults(id, plan, here, frame, { picture: null, crop, first: crop, scale: TRACE_PITCH / plan.grid.box.w, storey: i, ways: waysOf(id, links, i) }).map((fault) => `${fault} on storey ${i}`);
    return [...wallGaps(here, frame.gridPixels).map((at) => `${id}: a gap at scene ${at.join(", ")} on storey ${i}`), ...light];
  });
}

/**
 * What is wrong with one map's walls.
 * @type {(book: string, id: string, scene: Scene, links: Link[]) => Promise<string[]>}
 */
async function faultsOf(book, id, scene, links) {
  const { walls: recipe } = scene;
  if (isJoined(recipe)) return joinedFaults(book, id, scene, recipe, links);
  const crops = cropsOf(scene);
  const scale = TRACE_PITCH / scene.grid.box.w;
  const traced = await tracedOf(book, id, scene);
  if (!traced) return [`${id}: no picture`];
  const { images, walls, digest } = traced;
  const rest = images.slice(1);
  const { fillsUnplaced: lost = 0 } = /** @type {{fillsUnplaced?: number}} */ (digest);
  const frame = frameOf(scene);
  const levels = crops.map((_, i) => storeyLevelId(i));
  const rows = /** @type {Row[]} */ (wallSources(walls, frame, rest.length ? levels : null));
  return levels.flatMap((level, i) => {
    const here = rest.length ? rows.filter((row) => row.levels?.includes(level)) : rows;
    const gaps = wallGaps(here, frame.gridPixels).map((at) => `${id}: a gap at scene ${at.join(", ")} on storey ${i}`);
    const places = scene.walls?.floor === "places" ? (scene.places ?? []).filter((p) => (p.storey ?? 0) === i) : [];
    const out = places.filter((p) => Array.from({ length: RAYS }, (_, a) => a * TURN).some((a) => seesOut(here, frame.toScene(...p.at), a)));
    const [picture, crop] = [images[i], crops[i]];
    const light = picture && crop ? lightFaults(id, scene, here, frame, { picture, crop, first: crops[0] ?? crop, scale, storey: i, ways: waysOf(id, links, i) }) : [];
    return [...gaps, ...out.map((p) => `${id}: ${p.id} sees off the map`), ...light];
  }).concat(lost ? [`${id}: ${lost} keyed place(s) stand on no floor`] : [], doorFaults(id, walls, scene));
}

const decision = mapWallsInputsMoved();
if (!only.length && !stored && decision.skip) console.log(`${NAME}: skipped: nothing it reads differs from ${decision.base}`);
else if (stored || !booksMissing(NAME, books)) {
  const jobs = books.flatMap((book) => {
    const rows = Object.entries(scenesOf(book));
    const links = rows.flatMap(([, { link }]) => link ?? []);
    return rows.map(([id, row]) => ({ book, id, scene: row.scene ?? row, links }));
  })
    .filter(({ id, scene }) => scene.walls && (!only.length || only.includes(id)) && (!stored || (isJoined(scene.walls) ? scene.walls.parts.every((part) => pictures[part.scene]) : pictures[id])));
  const count = jobs.length;
  const blind = jobs.filter(({ scene }) => !isJoined(scene.walls) && !scene.places?.some((p) => p.outline?.length)).map(({ id }) => id);
  /** @type {string[]} */
  const faults = [];
  const work = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) faults.push(...await faultsOf(job.book, job.id, job.scene, job.links));
  };
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, work));
    for (const fault of faults) console.error(`FAIL ${fault}`);
    for (const id of blind) console.log(`${NAME}: ${id} states no room's outline, so its light and sides are not judged`);
    console.log(`${NAME}: ${count} traced map(s)${stored ? " from stored pictures" : ""}, ${faults.length} fault(s)`);
    if (faults.length) process.exitCode = 1;
  } catch (error) {
    if (!String(error).includes("browserType.launch")) throw error;
    notRun(NAME, "no browser to render the pages in");
  }
}
