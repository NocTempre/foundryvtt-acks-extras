// @ts-check
/* global canvas, foundry, game, Hooks */
/**
 * A plain wall shows the colour of the faction whose ground it bounds, to the
 * Judge, on the Walls layer.
 *
 * Worked out when the wall is drawn and never written on it: the wall's ground
 * is the smallest Region beside it whose place has a faction in its socket, the
 * place itself or the nearest one it is inside of, or that a faction controls.
 * A wall between two factions' ground, a faction with no colour and ground
 * nobody holds keep core's colour.
 */
import { automationOn, unswitched } from "../lib/automations.mjs";
import { readableOnBlack } from "../lib/color.mjs";
import { setWallTint } from "../lib/patches/wall-tint.mjs";
import { ancestorUuids } from "../lib/place-logic.mjs";
import { placeIndex, resolvePlaceSync } from "../lib/place.mjs";
import { regionArea, regionRings } from "../lib/regions.mjs";
import { MODULE_ID, NOBODY } from "../factions/constants.mjs";
import { FACTION_TYPE } from "../lib/faction-kind.mjs";
import { factionsControlling, groundHolder, isNobodysGround } from "../factions/standing.mjs";
import { LOCATION_TYPE } from "../lib/place-kind.mjs";
import { locationOfRegion } from "../lib/scene-place.mjs";

/** @typedef {{uuid: string, system: {color?: {toString: () => string} | string | null}}} Faction */
/** @typedef {{uuid: string}} Place */
/** @typedef {{x: number, y: number}} Point */
/** @typedef {{faction: Faction | null, color: number | null, box: [number, number, number, number], area: number, holds: (point: Point) => boolean, onLevel: (level: string) => boolean}} Ground a Region some faction holds, or with none one that is nobody's, with the box around it */
/** @typedef {{c: number[], levels?: Iterable<string>, parent?: unknown}} WallLine a wall as its document holds it */
/** @typedef {{id: string, uuid: string, polygonTree?: Iterable<{isHole: boolean, points?: number[]}> & {testPoint: (point: Point) => boolean}, includedInLevel?: (level: string) => boolean, area?: number}} RegionDoc */

/** The switch, on the Automations form. */
const SWITCH = "colorFactionWalls";
/** How far to each side of a wall its ground is looked for, in grid cells: beside it, then across the gap a traced outline can leave. */
const STEP = { beside: 0.1, near: 0.4, far: 0.9 };
const REACH = [[STEP.beside, STEP.near], [STEP.far]];
/** Where along a wall it is looked for: the middle, then a quarter in from each end. */
const QUARTER = 0.25;
const ALONG = [2 * QUARTER, QUARTER, 1 - QUARTER];
const REDRAW_MS = 50;

/**
 * The ground of the drawn scene, smallest first; null until a wall asks, and after anything it is read from changes.
 * @type {Ground[] | null}
 */
let grounds = null;

/**
 * The faction whose ground a Region is, `NOBODY`, or null where nothing says.
 * @param {RegionDoc} region
 * @param {ReturnType<typeof placeIndex>} index
 * @returns {Faction | typeof NOBODY | null}
 */
function holderOf(region, index) {
  const place = /** @type {Place | null} */ (locationOfRegion(region));
  if (isNobodysGround(place)) return NOBODY;
  const own = groundHolder(place) ?? /** @type {Faction[]} */ (/** @type {unknown} */ (factionsControlling(region.uuid)))[0];
  if (own || !place) return own ?? null;
  for (const uuid of ancestorUuids(place.uuid, index)) {
    const around = /** @type {Place | null} */ (/** @type {unknown} */ (resolvePlaceSync(uuid)));
    if (isNobodysGround(around)) return NOBODY;
    const holder = /** @type {Faction | null} */ (groundHolder(around));
    if (holder) return holder;
  }
  return null;
}

/**
 * The box around a Region's outlines.
 * @param {RegionDoc} region
 * @returns {Ground["box"]}
 */
function boxOf(region) {
  /** @type {Ground["box"]} */
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const ring of regionRings(region)) {
    ring.forEach((n, i) => {
      if (i % 2) [box[1], box[3]] = [Math.min(box[1], n), Math.max(box[3], n)];
      else [box[0], box[2]] = [Math.min(box[0], n), Math.max(box[2], n)];
    });
  }
  return box;
}

/**
 * Every Region of a scene that says whose it is, the smallest first.
 * @param {Iterable<RegionDoc>} regions
 * @returns {Ground[]}
 */
export function groundsOf(regions) {
  const index = placeIndex();
  /** @type {Ground[]} */
  const out = [];
  for (const region of regions) {
    const holder = holderOf(region, index);
    const tree = region.polygonTree;
    if (!holder || !tree) continue;
    const faction = holder === NOBODY ? null : holder;
    const color = faction?.system.color;
    const hex = color ? String(color) : "";
    out.push({
      faction, color: hex ? Number.parseInt(readableOnBlack(hex).slice(1), 16) : null, box: boxOf(region), area: regionArea(region),
      holds: (point) => tree.testPoint(point), onLevel: (level) => region.includedInLevel?.(level) ?? true,
    });
  }
  return out.sort((a, b) => a.area - b.area);
}

/**
 * The ground beside a wall, or null for none and for a wall two factions share.
 * @param {WallLine} wall
 * @param {Ground[]} held the scene's ground, smallest first
 * @param {number} cell the grid's size in pixels
 * @returns {Ground | null}
 */
export function groundBeside({ c, levels = [] }, held, cell) {
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = c;
  const length = Math.hypot(x2 - x1, y2 - y1);
  if (!length) return null;
  const on = [...levels];
  const here = on.length ? held.filter((g) => on.some((level) => g.onLevel(level))) : held;
  const at = (/** @type {number} */ along, /** @type {number} */ off) => {
    const point = { x: x1 + (x2 - x1) * along + ((y1 - y2) / length) * off * cell, y: y1 + (y2 - y1) * along + ((x2 - x1) / length) * off * cell };
    const under = here.find(({ box, holds }) => point.x >= box[0] && point.x <= box[2] && point.y >= box[1] && point.y <= box[3] && holds(point));
    return under?.faction ? { ...under, faction: under.faction } : null;
  };
  for (const steps of REACH) {
    const found = ALONG.flatMap((along) => [1, -1].map((side) => steps.map((step) => at(along, side * step)).find(Boolean))).filter((ground) => ground != null);
    if (new Set(found.map((ground) => ground.faction.uuid)).size > 1) return null;
    if (found[0]) return found[0];
  }
  return null;
}

/** @type {import("../lib/patches/wall-tint.mjs").WallTint} */
function tintOf(wall) {
  const { scene } = canvas;
  if (!game.user.isGM || !scene || wall.parent !== scene || !automationOn(SWITCH)) return null;
  grounds ??= groundsOf(/** @type {Iterable<RegionDoc>} */ (/** @type {unknown} */ (scene.regions)));
  return grounds.length ? groundBeside(wall, grounds, scene.grid.size)?.color ?? null : null;
}

/** Colour walls by their faction, and draw them again when a faction, a place, a Region or the switch changes. At `init`. */
export function installFactionWalls() {
  setWallTint(tintOf);
  const redraw = foundry.utils.debounce(() => {
    canvas.walls.setAllRenderFlags({ refreshLine: true });
  }, REDRAW_MS);
  const forget = () => {
    grounds = null;
    if (game.user.isGM && canvas.ready) redraw();
  };
  const ofActor = (/** @type {{type: string}} */ actor) => {
    if (actor.type === FACTION_TYPE || actor.type === LOCATION_TYPE) forget();
  };
  const ofSetting = (/** @type {{key: string}} */ setting) => {
    if (setting.key === `${MODULE_ID}.${SWITCH}`) forget();
  };
  for (const hook of /** @type {const} */ (["createActor", "updateActor", "deleteActor"])) Hooks.on(hook, unswitched(ofActor));
  for (const hook of /** @type {const} */ (["createRegion", "updateRegion", "deleteRegion", "canvasReady"])) Hooks.on(hook, unswitched(forget));
  for (const hook of /** @type {const} */ (["createSetting", "updateSetting"])) Hooks.on(hook, unswitched(ofSetting));
}
