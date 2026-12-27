/* global game, ui, foundry, CONST, Hooks */
/**
 * Water: a river or a coast the Judge drew, on any grid — a Wall that
 * restricts nothing, flagged as water, drawn with core's wall tool the way a
 * road is (roads.mjs). A party is on it by how near its token stands to the
 * line. `move`/`sight`/`sound`/`light` are all NONE and it is not a door. The
 * hex topology takes no links from water.
 *
 * See docs/battlemap/DECISIONS.md, "A river or a coast is a line".
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { pointSegmentDistance } from "../lib/wall-geometry.mjs";
import {
  armWallPreset,
  blocksMovement,
  controlledWalls,
  currentWallPreset,
  hasWallLayer,
  installWallLayerRow,
  layerWalls,
  openWallData,
  wallLayer,
  wallsFlagged,
} from "../lib/wall-layers.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { wallGraph } from "./wall-graph.mjs";

const loc = makeLoc(LANG_PREFIX);

/** Flag holding a wall's water layer. Absent means "not water". */
export const WATER_FLAG = "water";

/** The kinds of water a line can be drawn as. */
export const WATER_KINDS = Object.freeze(["river", "coast"]);

/**
 * Whether a line of this kind is navigable when nobody has said: a river is,
 * a coast is not. The wall's own row overrides it per line.
 */
const navigableByDefault = (kind) => kind === "river";

/** A kind the module knows, or the first one. */
const kindOf = (kind) => (WATER_KINDS.includes(kind) ? kind : WATER_KINDS[0]);

/** The speeds a river's current is given in (RR 330), the slowest first. */
export const CURRENTS = Object.freeze(["placid", "gentle", "slow", "moderate", "swift", "rapid"]);
/** @type {(sheet: unknown) => {c?: number[]} | undefined} the wall a wall's own window is over */
const wallOf = (sheet) => /** @type {{document?: {c?: number[]}}} */ (sheet).document;
/** Which way a current runs on its line: from the end drawn first to the other, or back. */
export const FLOWS = Object.freeze(["along", "against"]);

/** @type {(depth: unknown) => number | null} a line's depth in feet, null where none is known */
const depthOf = (depth) => {
  const feet = typeof depth === "string" ? Number.parseFloat(depth) : Number(depth ?? Number.NaN);
  return Number.isNaN(feet) || feet < 0 ? null : feet;
};
/** @type {(list: ReadonlyArray<string>, word: unknown) => string} the word where it is one of a list, "" where it is not */
const oneOf = (list, word) => list.find((one) => one === word) ?? "";

/** A wall's water layer, resolved, or null when it carries none. */
export function wallWater(wall) {
  const f = wallLayer(wall, WATER_FLAG);
  if (!f) return null;
  const kind = kindOf(f.kind);
  return {
    kind,
    navigable: typeof f.navigable === "boolean" ? f.navigable : navigableByDefault(kind),
    name: f.name ?? "",
    depth: depthOf(f.depth ?? null),
    current: oneOf(CURRENTS, f.current),
    flow: oneOf(FLOWS, f.flow),
  };
}

/** Is this wall water? */
export const isWaterWall = (wall) => hasWallLayer(wall, WATER_FLAG);

/** Every water wall on a scene. */
export function waterWallsOf(scene) {
  return wallsFlagged(scene, WATER_FLAG);
}

/** The water a boat can follow on a scene, as a graph, the roads' twin. */
export const waterGraph = wallGraph((scene) =>
  waterWallsOf(scene)
    .filter((wall) => wallWater(wall).navigable && !blocksMovement(wall))
    .map((wall) => ({ c: wall.c, water: wallWater(wall) })));

/**
 * The whole shape of a fresh water line: a wall that obstructs nothing,
 * carrying a water layer. Serves the preset and any wall made by hand; `door`
 * is stated because the preset persists across draws.
 */
export function waterWallData({ kind = WATER_KINDS[0], navigable = null, name = "", depth = null, current = "", flow = "" } = {}) {
  const k = kindOf(kind);
  return {
    ...openWallData(),
    // Water is no door: core's `WALL_DOOR_TYPES.NONE`.
    door: CONST.WALL_DOOR_TYPES?.NONE ?? 0,
    flags: {
      [MODULE_ID]: {
        [WATER_FLAG]: {
          kind: k,
          navigable: typeof navigable === "boolean" ? navigable : navigableByDefault(k),
          name: String(name ?? ""),
          depth: depthOf(depth),
          // Null for none, as the line's own sheet stores it.
          current: oneOf(CURRENTS, current) || null,
          flow: oneOf(FLOWS, flow) || null,
        },
      },
    },
  };
}

/**
 * The water line under a point, or null: the nearest within `reach`, which
 * defaults to half a grid cell — a token in the hex a river crosses is on it,
 * one a hex away is not. `navigable` considers only the lines a boat can
 * follow, so a coast nearer the point does not hide a river beside it.
 *
 * @returns {({wall: object} & NonNullable<ReturnType<typeof wallWater>>)|null}
 */
export function waterUnder(scene, point, reach = null, { navigable = false } = {}) {
  const limit = reach ?? (scene?.grid?.size ?? 100) / 2;
  const x = point?.x ?? 0;
  const y = point?.y ?? 0;
  let best = null;
  for (const wall of waterWallsOf(scene)) {
    const water = wallWater(wall);
    if (navigable && !water.navigable) continue;
    const dist = pointSegmentDistance(x, y, wall.c);
    if (dist <= limit && (!best || dist < best.dist)) best = { dist, wall, water };
  }
  return best ? { wall: best.wall, ...best.water } : null;
}

/** A kind's label. */
export function waterKindLabel(kind) {
  return loc(`water.${kindOf(kind)}`);
}

/** A current's label. */
export const currentLabel = (current) => loc(`water.current.${current}`);

/** The compass points a line's end can lie toward, from east by the clock. */
const COMPASS = Object.freeze(["east", "southEast", "south", "southWest", "west", "northWest", "north", "northEast"]);

/**
 * Which way each flow of a line runs, as the map shows it.
 * @param {{c?: number[]} | null | undefined} wall
 * @param {string} flow
 * @returns {string}
 */
export function flowLabel(wall, flow) {
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = wall?.c ?? [];
  const turn = flow === "against" ? COMPASS.length / 2 : 0;
  const eighth = Math.round((Math.atan2(y2 - y1, x2 - x1) * COMPASS.length) / (2 * Math.PI)) + turn;
  return loc(`water.flow.${COMPASS[(eighth + COMPASS.length) % COMPASS.length]}`);
}

/* -------------------------------------------- */
/*  Drawing one                                 */
/* -------------------------------------------- */

/**
 * Make a water line of this kind the shape the wall tool draws, and hand the
 * Judge that tool. Shares core's one preset slot with the roads and the trap
 * line, so the notification names what is now armed.
 */
export async function armWaterPreset({ kind = WATER_KINDS[0], navigable = null, name = "" } = {}) {
  const armed = await armWallPreset(waterWallData({ kind, navigable, name }));
  if (armed) ui.notifications?.info(loc("water.presetArmed", { water: waterKindLabel(kind) }));
  else notifyGuidance("warn", loc("water.presetUnavailable"));
  return armed;
}

/**
 * The kind of water the wall tool is set to draw, as `waterFromSelection`'s
 * arguments. Any other preset (a road, a trap line) or none gives `{}`, which
 * leaves the first kind to the caller.
 */
export function armedWater() {
  const water = wallWater({ flags: currentWallPreset()?.flags });
  return water ? { kind: water.kind } : {};
}

/**
 * Mark the selected walls as water — or, with nothing selected, arm the
 * preset. A wall's own properties are never altered (water is a layer); a
 * line that still restricts movement is counted, so the notification can say
 * the party cannot cross it. A name already on a line is kept, and so is its
 * say on boats while it keeps its kind; a line changing kind takes the new
 * kind's default.
 *
 * @returns {Promise<{added: number, updated: number, blocking: number, armed: boolean}>}
 */
export async function waterFromSelection({ kind = WATER_KINDS[0] } = {}) {
  const walls = controlledWalls();
  if (!walls.length) {
    await armWaterPreset({ kind });
    return { added: 0, updated: 0, blocking: 0, armed: true };
  }
  const k = kindOf(kind);
  const { added, updated, blocking } = await layerWalls(walls, WATER_FLAG, (wall) => {
    const had = wallWater(wall);
    return { kind: k, navigable: had?.kind === k ? had.navigable : navigableByDefault(k) };
  });
  ui.notifications?.info(loc("water.marked", { added, updated }));
  if (blocking) notifyGuidance("warn", loc("water.blocking", { count: blocking }));
  return { added, updated, blocking, armed: false };
}

/* -------------------------------------------- */
/*  The wall's own row                          */
/* -------------------------------------------- */

/** Tell the wall sheet a water line is what it is editing. */
export function registerWaterHooks() {
  Hooks.on("renderApplicationV2", (app, element) => installWaterRow(app, element));
}

/**
 * The water row on a wall's configuration sheet: which kind, whether a boat
 * can follow it, what it is called, how deep it is and how it runs. Built by the lib's wall-layer row, the
 * road row's twin (roads.mjs).
 */
function installWaterRow(app, element) {
  installWallLayerRow(app, element, {
    flag: WATER_FLAG,
    rowClass: "acks-extras-water-row",
    resolve: wallWater,
    spec: () => ({
      label: loc("water.wallLabel"),
      hint: loc("water.wallHint"),
      blockingHint: loc("water.wallBlocks"),
      fields: [
        {
          key: "kind", cls: "acks-extras-water-kind", type: "select", label: loc("water.wallLabel"),
          blank: loc("water.notWater"),
          options: WATER_KINDS.map((k) => [k, waterKindLabel(k)]),
        },
        { key: "navigable", cls: "acks-extras-water-navigable", type: "checkbox", label: loc("water.navigable") },
        { key: "name", cls: "acks-extras-water-name", type: "text", label: loc("water.namePlaceholder") },
        { key: "depth", cls: "acks-extras-water-depth", type: "number", label: loc("water.depth") },
        { key: "current", cls: "acks-extras-water-current", type: "select", label: loc("water.currentLabel"), blank: loc("water.currentUnset"), options: CURRENTS.map((c) => [c, currentLabel(c)]) },
        { key: "flow", cls: "acks-extras-water-flow", type: "select", label: loc("water.flowLabel"), blank: loc("water.flowUnset"), options: FLOWS.map((f) => [f, flowLabel(wallOf(app), f)]) },
      ],
    }),
  });
}

/* -------------------------------------------- */
/*  Scene controls                              */
/* -------------------------------------------- */

/**
 * One tool on the Walls layer: make the selected walls water. It lives beside
 * the road tool for the road tool's reason — leaving the Walls layer releases
 * the selection it acts on (roads.mjs, `installRoadControls`).
 */
export function installWaterControls() {
  Hooks.on("getSceneControlButtons", (controls) => {
    const walls = controls.walls;
    if (!walls) return;
    const tool = {
      name: "acksWaterFromSelection",
      title: loc("water.toolMark"),
      icon: "fa-solid fa-water",
      order: 23,
      button: true,
      visible: game.user.isGM,
      createData: waterWallData(),
      // ONE handler: a `button: true` tool given both `onChange` and `onClick`
      // has both called for a single press.
      // The tool marks the water preset in hand: its kind.
      onChange: () => waterFromSelection(armedWater()),
    };
    walls.tools[tool.name] = tool;
  });
}
