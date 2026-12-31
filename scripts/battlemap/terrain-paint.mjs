/* global game, CONST, Hooks */
/**
 * The country of a hex map, said by scene REGIONS: a Region whose module flag
 * names a terrain, a territory or a domain answers for every hex whose centre
 * lies inside it, whatever its shape, holes left out. A Judge draws, reshapes
 * and deletes it with core's own Region tools and says what it is in the
 * Region's window (region-country.mjs), and it is fitted to the hexes it holds
 * (region-fit.mjs). Where two Regions of one layer hold a hex, the one made
 * last answers. Hex grids only.
 *
 * Terrain is one LAYER of a registry (`registerPaintLayer`): territory is said
 * the same way under a flag of its own, and a feature adds a layer of its own
 * by registering it. A layer may DERIVE a country key — a hex in a domain takes
 * the domain's class as its territory — which a territory stated on the hex
 * overrides. The climate is no layer: it is the map's, never a hex's. Each
 * layer-aware form takes a trailing `layer`, "terrain" by default.
 *
 * See docs/battlemap/DECISIONS.md, "A Region says its country in its own window."
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { TRAVEL_DOC } from "../vehicles/vehicle-speed.mjs";
import { TERRAIN } from "../lib/vehicle-terrain.mjs";
import { optTable, peeking } from "../lib/tables.mjs";
import { ENCOUNTER_TERRAINS } from "../lib/encounter-terrains.mjs";
import { TERRITORY_KEYS } from "../lib/country-keys.mjs";
import { CLIMATES } from "../lib/climates.mjs";
import { lighten } from "../lib/color.mjs";
import { gridCellsOf } from "../lib/regions.mjs";
import { keyedLanes } from "../lib/lanes.mjs";

/** The region flag naming the terrain kind a terrain region paints. */
export const TERRAIN_FLAG = "terrain";

/**
 * Every registered layer's entry, by key, in registration order. A layer is a
 * region flag (the value a Region says) and the functions that say what values
 * it may name. A hex holds one value per layer: a terrain and a territory
 * answer different questions about the same hex, and one Region may say both.
 */
const layers = new Map();

/** The entry of a registered layer, or null. */
const layerSpec = (layer) => layers.get(layer) ?? null;

/**
 * The country keys a layer may derive (`registerPaintLayer`'s `derives`): the
 * keys a reader asks a derived answer for. `countryAt` reads a derived
 * territory beneath a painted one.
 */
export const DERIVED_KEYS = Object.freeze(["territory"]);

/** The layer deriving a country key, or null. */
const derivingLayer = (key) => [...layers.values()].find((l) => l.derives?.key === key) ?? null;

/**
 * The hook a feature calls (through `paintLayerChanged`) when what a layer's
 * values MEAN has changed with no region written — a domain renamed, given
 * another liege or another class. The map modes redraw on it.
 */
export const PAINT_LAYER_CHANGED_HOOK = "acksExtrasPaintLayerChanged";

/** Tell the map modes that a layer's labels, colours or derived values have changed. */
export function paintLayerChanged(layer) {
  Hooks.callAll(PAINT_LAYER_CHANGED_HOOK, layer);
}

/**
 * The registered layers' region flags, `{flag}` by layer key: a live read-only
 * view of the registry, so a layer registered later appears in it. It answers
 * `Object.keys`, `Object.hasOwn` and a key read as a plain map of the entries
 * would; every write is refused, since a layer joins only through
 * `registerPaintLayer`.
 */
export const PAINT_LAYERS = new Proxy({}, {
  get: (_target, key) => layers.get(key)?.pair,
  has: (_target, key) => layers.has(key),
  ownKeys: () => [...layers.keys()],
  getOwnPropertyDescriptor: (_target, key) => (layers.has(key)
    ? { value: layers.get(key).pair, writable: false, enumerable: true, configurable: true }
    : undefined),
  set: () => false,
  defineProperty: () => false,
  deleteProperty: () => false,
  setPrototypeOf: () => false,
  preventExtensions: () => false,
});

/**
 * Register a layer. The key and the flag are the
 * layer's alone: a key or a flag another layer holds is refused with a throw,
 * since two layers on one flag would read each other's regions.
 * @param {object} layer
 * @param {string} layer.key          the layer's name
 * @param {string} layer.flag         the module flag a region carries to name its value
 * @param {() => string[]} layer.values  every value a Region may name now; a layer with none is left out of the Region's window
 * @param {(value: string) => string} layer.label  a value's name
 * @param {(value: string) => string} layer.color  a value's colour
 * @param {boolean} [layer.visible]  whether its regions are drawn for players; the Judge's alone by default
 * @param {boolean} [layer.regionsOnly]  whether its regions are drawn only on the Regions control, for a
 *   layer a map mode draws instead (map-modes.mjs); never with `visible`
 * @param {string} [layer.title]  the i18n key of its field in the Region's window, `<LANG_PREFIX>.terrain.layer.<key>` by default
 * @param {(write: (uuid: string) => unknown) => import("../lib/document-socket.mjs").Socket} [layer.socket]
 *   the socket its field is, for a layer whose values are documents; a drop-down without it
 * @param {{key: string, of: (value: string) => string|null}} [layer.derives]
 *   a country key a hex painted on this layer answers (`DERIVED_KEYS`), and the
 *   key's value for a value of this layer, or null where it implies none; one
 *   layer derives a key
 * @returns {() => void} removes the layer again
 */
export function registerPaintLayer({
  key, flag, values, label, color, visible = false, regionsOnly = false, title = null, socket = null,
  derives = null,
} = {}) {
  const refuse = (why) => {
    throw new Error(`${MODULE_ID} | paint layer "${key}" refused: ${why}`);
  };
  for (const [name, text] of Object.entries({ key, flag })) {
    if (typeof text !== "string" || !text) refuse(`${name} must be a non-empty string`);
  }
  for (const [name, fn] of Object.entries({ values, label, color })) {
    if (typeof fn !== "function") refuse(`${name} must be a function`);
  }
  if (socket && typeof socket !== "function") refuse("socket must be a function");
  if (derives) {
    if (!DERIVED_KEYS.includes(derives.key)) refuse(`derives names no key a reader asks (${DERIVED_KEYS.join(", ")})`);
    if (typeof derives.of !== "function") refuse("derives needs an `of` function");
    const other = derivingLayer(derives.key);
    if (other) refuse(`"${other.key}" already derives ${derives.key}, one layer to a key`);
  }
  if (layers.has(key)) refuse("registered twice, one layer to a key");
  if (visible && regionsOnly) refuse("visible and regionsOnly cannot both hold");
  if ([...layers.values()].some((l) => l.flag === flag)) refuse("a flag is shared with another layer");
  const entry = Object.freeze({
    key, flag, values, label, color, visible: Boolean(visible), regionsOnly: Boolean(regionsOnly), title: title ?? `${LANG_PREFIX}.terrain.layer.${key}`, socket,
    derives: derives ? Object.freeze({ key: derives.key, of: derives.of }) : null,
    pair: Object.freeze({ flag }),
  });
  layers.set(key, entry);
  return () => {
    if (layers.get(key) === entry) layers.delete(key);
  };
}

/**
 * Terrain kinds no Region is offered even though they are valid terrain: mud
 * and snow describe what the weather has left, and the footing state
 * machine already derives them daily. See docs/battlemap/DECISIONS.md,
 * "Mud and snow leave the brush."
 */
export const UNPAINTABLE = Object.freeze(["mud", "snow"]);

/**
 * The palette — a fixed UI colour per terrain key. Presentation, not rules:
 * the keys are the structural terrain vocabularies, the encounter terrains
 * (tinted by family) and the bare grounds a map painted before the module
 * took the book's grain still carries; the colours are ours.
 *
 * An imported kind the module has never heard of gets a derived hue instead
 * (`colorFor`), so the vocabulary can grow without the palette blocking it.
 */
export const TERRAIN_COLORS = Object.freeze({
  barrensRocky: "#b09067",
  barrensTundra: "#c6b8a4",
  desertRocky: "#cfae5c",
  desertSandy: "#e0c060",
  forestDeciduous: "#2e6b34",
  forestTaiga: "#205a4c",
  grassland: "#7cb45b",
  grasslandSavanna: "#b1b85c",
  grasslandSteppe: "#9db27c",
  hillsForested: "#6d7f47",
  hillsRocky: "#8f7b4f",
  jungle: "#1e5c2e",
  mountainsForested: "#5c6c58",
  mountainsRocky: "#7d7d85",
  mountainsSnowy: "#b8c2cb",
  mountainsVolcanic: "#6d4f4f",
  riverLand: "#3f7fb5",
  riverDesert: "#5fa8a0",
  riverDesertJungle: "#3f9fb0",
  scrublandSparse: "#a8a84f",
  scrublandDense: "#8b8f3f",
  swampMarshy: "#4f6b52",
  swampScrubby: "#5f7a4b",
  swampForested: "#3f5f46",
  scrubland: "#a8a84f",
  barrens: "#b09067",
  desert: "#e0c060",
  hills: "#8f7b4f",
  forest: "#2e6b34",
  mountains: "#7d7d85",
  swamp: "#4f6b52",
  mud: "#6e5a3e",
  snow: "#dfe8ee",
});

/**
 * Every terrain a Region may name: the encounter terrains — the book's
 * own grain, each standing on a travel ground — plus any key the imported
 * multiplier table carries that no encounter terrain covers, minus the ones
 * weather owns. A bare ground an encounter terrain covers is never a brush:
 * its kinds are. A kind that stands on no ground (a river) is not a hex's at
 * all: water is drawn as a line (water.mjs), and a hex that holds one still
 * reads as painted. See docs/battlemap/DECISIONS.md, "The brush
 * paints at the book's grain", "The terrain vocabulary opens to imported
 * keys" and "A river or a coast is a line".
 */
export function paintableTerrains() {
  const fine = Object.keys(ENCOUNTER_TERRAINS).filter((k) => ENCOUNTER_TERRAINS[k].ground);
  const covered = new Set(Object.values(ENCOUNTER_TERRAINS).map((t) => t.ground).filter(Boolean));
  let imported = [];
  try {
    imported = Object.keys(optTable(TRAVEL_DOC, "terrainMultipliers") ?? {});
  } catch {
    imported = [];
  }
  const extra = imported.filter((k) => !covered.has(k) && !UNPAINTABLE.includes(k));
  return [...new Set([...fine, ...extra])];
}

/**
 * A stable colour for any terrain key: the shipped palette first, then a hue
 * derived from the key itself so an imported kind is at least consistent
 * between sessions and distinguishable from its neighbours.
 */
export function colorFor(key) {
  if (TERRAIN_COLORS[key]) return TERRAIN_COLORS[key];
  const name = String(key ?? "");
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return `hsl(${h % 360} 38% 42%)`;
}

/** The label for any terrain key: the encounter terrain's, the ground's, or the key made readable. */
export function labelFor(key) {
  const shipped = ENCOUNTER_TERRAINS[key]?.label ?? TERRAIN[key]?.label;
  if (shipped) return game.i18n.localize(shipped);
  return String(key ?? "").replaceAll(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
}

/**
 * A colour per territory, as the book's own map draws them (JJ 210). Kept
 * apart from `TERRAIN_COLORS`, whose keys are terrains.
 */
export const TERRITORY_COLORS = Object.freeze({
  civilized: "#ffffff",
  borderlands: "#a7a9ac",
  outlands: "#58595b",
  unsettled: "#ed1c24",
});

/**
 * A colour per climate group, ours. Each climate of a group is drawn a step
 * lighter than the one listed before it (`climateColorFor`), so two climates
 * of one group still read apart where they meet on the map.
 */
export const CLIMATE_GROUP_COLORS = Object.freeze({
  A: "#1f7a5c",
  B: "#b8862f",
  C: "#4a8a3c",
  D: "#3f6a9e",
  E: "#6f8798",
});

/** A climate's colour: its group's, lightened by its place in the group. */
export function climateColorFor(code) {
  const group = CLIMATES[code]?.group;
  const base = CLIMATE_GROUP_COLORS[group];
  if (!base) return colorFor(code);
  const kin = Object.keys(CLIMATES).filter((k) => CLIMATES[k].group === group);
  return lighten(base, (kin.indexOf(code) / kin.length) * 0.5);
}

/** A climate's label, its code and name as the sheet's climate select reads; a code the module does not know reads as itself. */
export function climateLabelFor(code) {
  return CLIMATES[code] ? `${code} — ${game.i18n.localize(CLIMATES[code].label)}` : String(code ?? "");
}

/**
 * Every value a Region may name on a layer: its registered `values()`, or none for an unknown layer.
 * @param {string} [layer]
 * @returns {string[]}
 */
export function paintableValues(layer = "terrain") {
  return Array.from(layerSpec(layer)?.values() ?? []);
}

/**
 * A layer value's colour, by the layer's registered `color`; an unknown layer takes the terrain colours.
 * @param {string} key
 * @param {string} [layer]
 * @returns {string}
 */
export function layerColorFor(key, layer = "terrain") {
  return (layerSpec(layer)?.color ?? colorFor)(key);
}

/**
 * A layer value's label, by the layer's registered `label`; an unknown layer takes the terrain label.
 * @param {string} key
 * @param {string} [layer]
 * @returns {string}
 */
export function layerLabelFor(key, layer = "terrain") {
  return (layerSpec(layer)?.label ?? labelFor)(key);
}

// The two layers the country is painted in. Terrain is the map everyone sees;
// territory is the Judge's bookkeeping, named by the strings the party sheet
// already names it by, and drawn by its map mode, its regions only on the
// Regions control.
registerPaintLayer({
  key: "terrain",
  flag: TERRAIN_FLAG,
  visible: true,
  // The toolbar draws with no entry to load the travel tables at: it reads what is held, and the load starts.
  values: () => peeking(paintableTerrains),
  label: labelFor,
  color: colorFor,
});

registerPaintLayer({
  key: "territory",
  flag: "territory",
  regionsOnly: true,
  values: () => [...TERRITORY_KEYS],
  label: (key) => (TERRITORY_KEYS.includes(key) ? game.i18n.localize(`ACKS-FORMATION.travel.territory.${key}`) : String(key ?? "")),
  color: (key) => TERRITORY_COLORS[key] ?? colorFor(key),
});

/* -------------------------------------------------------------------- */
/*  Pure cell bookkeeping (committed tests)                             */
/* -------------------------------------------------------------------- */

/** One cell's identity, from a grid offset. */
export const hexKeyOf = (offset) => `${offset.i}:${offset.j}`;

/**
 * A human hex label from a grid offset: column letters, row number — "C4".
 * Columns run A…Z, AA…; rows are one-based. The label is a NAME for the log
 * and the panel; the offset stays the identity.
 */
export function hexLabelFromOffset(offset) {
  let j = Math.max(0, Number(offset?.j) || 0);
  let letters = "";
  do {
    letters = String.fromCharCode(65 + (j % 26)) + letters;
    j = Math.floor(j / 26) - 1;
  } while (j >= 0);
  return `${letters}${Math.max(0, Number(offset?.i) || 0) + 1}`;
}

/**
 * Cells added to a region's shape data: to the first non-hole `grid` shape, or
 * to a new one where the region holds none. A cell a non-hole grid shape
 * already holds is not added twice; unchanged when every one is held.
 * @param {object[]} shapes the region's `shapes` as plain data
 * @param {string[]} keys the cells' `i:j` keys
 * @returns {{shapes: object[], changed: boolean}}
 */
export function withCellsAdded(shapes, keys) {
  const list = shapes ?? [];
  const held = (s) => s?.type === "grid" && !s.hole;
  const have = new Set(list.filter(held).flatMap((s) => (s.offsets ?? []).map(hexKeyOf)));
  const offsets = [...new Set(keys)].filter((k) => !have.has(k)).map((k) => {
    const [i, j] = k.split(":").map(Number);
    return { i, j };
  });
  if (!offsets.length) return { shapes: list, changed: false };
  const at = list.findIndex(held);
  if (at === -1) return { shapes: [...list, { type: "grid", hole: false, offsets }], changed: true };
  return {
    shapes: list.map((s, n) => (n === at ? { ...s, offsets: [...(s.offsets ?? []), ...offsets] } : s)),
    changed: true,
  };
}

/**
 * Re-key grid cells after the grid moved under them. Each cell stays where it
 * is on the map: the caller says which point of the NEW grid it lands on, and
 * the cell becomes the cell of the new grid that point lies in. Where two old
 * cells of one group land on one new cell, the one whose point is nearest the
 * new cell's centre keeps it and the other is dropped. A group is a paint
 * layer's cell shapes together (one value per hex per layer), or, for a shape
 * no layer owns (a zone's, a hole), that shape alone. A cell whose point names
 * no cell keeps its key.
 *
 * Pure: the grid arrives as two functions, so no scene is read.
 * @param {Array<{id: string, shapes: Array<{index: number, group: string|null, cells: Array<{i: number, j: number, x: number, y: number}>}>}>} regions
 *   each region's grid shapes by index with their collision group (null for a shape of its own), every cell with the point it lands on
 * @param {object} grid
 * @param {(point: {x: number, y: number}) => {i: number, j: number}|null} grid.offsetOf  the cell containing a point
 * @param {(offset: {i: number, j: number}) => {x: number, y: number}} grid.centreOf  a cell's centre
 * @returns {Array<{id: string, shapes: Array<{index: number, offsets: Array<{i: number, j: number}>}>, changed: boolean}>}
 *   one entry per region in the order given; `changed` says some shape's cells differ from what was given
 */
export function rekeyGridCells(regions, { offsetOf, centreOf }) {
  const best = new Map();
  const claimed = regions.map((region) => region.shapes.map((shape) => shape.cells.map((cell) => {
    const offset = offsetOf(cell);
    const valid = offset && Number.isFinite(offset.i) && Number.isFinite(offset.j);
    const to = valid ? centreOf(offset) : null;
    const item = {
      from: { i: cell.i, j: cell.j },
      to: valid ? { i: offset.i, j: offset.j } : { i: cell.i, j: cell.j },
      d: valid ? Math.hypot(cell.x - to.x, cell.y - to.y) : -1,
      domain: `${shape.group ?? `${region.id}#${shape.index}`}|${valid ? hexKeyOf(offset) : hexKeyOf(cell)}`,
    };
    const rival = best.get(item.domain);
    if (!rival || item.d < rival.d) best.set(item.domain, item);
    return item;
  })));
  return regions.map((region, r) => {
    let changed = false;
    const shapes = region.shapes.map((shape, s) => {
      const kept = claimed[r][s].filter((item) => best.get(item.domain) === item);
      const offsets = kept.map((item) => item.to);
      if (kept.length !== shape.cells.length || kept.some((item) => item.to.i !== item.from.i || item.to.j !== item.from.j)) changed = true;
      return { index: shape.index, offsets };
    });
    return { id: region.id, shapes, changed };
  });
}

/* -------------------------------------------------------------------- */
/*  Scene reads                                                          */
/* -------------------------------------------------------------------- */

/** Is this scene's grid one whose hexes hold a country? */
export function isHexScene(scene) {
  return scene?.grid?.isHexagonal === true;
}

/** @typedef {{key: string, flag: string, title: string, socket: ((write: (uuid: string) => unknown) => import("../lib/document-socket.mjs").Socket) | null}} LayerField */

/**
 * Every layer as the Region's window draws it.
 * @returns {LayerField[]}
 */
export const layerFields = () => [...layers.values()].map(({ key, flag, title, socket }) => ({ key, flag, title, socket }));

/** Every Region of a scene that says a value on a layer, in the scene's order, the one made last at the end. */
export function layerRegionsOf(scene, layer = "terrain") {
  const spec = layerSpec(layer);
  if (!spec) return [];
  return (scene?.regions ?? []).filter((r) => Boolean(r.getFlag?.(MODULE_ID, spec.flag)) && [...(r.shapes ?? [])].length > 0);
}

/** Whether a Region is core `grid` shapes alone, with no hole and clipped by no wall: its offsets are its hexes. */
export const isPlainCells = (region) => !region.restriction?.enabled && [...region.shapes].every((s) => s.type === "grid" && !s.hole);

/** The hexes found inside a drawn Region, by its polygon tree, which core makes anew when the shapes change. */
const drawnCells = new WeakMap();

/**
 * The keys of the hexes on the map whose centre lies inside a Region of any
 * shape, holes left out. Hexes of the padding around the map are none of its.
 */
function drawnKeysOf(region, scene) {
  const { grid } = scene;
  const tree = region.polygonTree;
  if (!tree || !isHexScene(scene)) return new Set();
  const known = drawnCells.get(tree);
  if (known?.grid === grid) return known.keys;
  const keys = new Set();
  const map = scene.dimensions?.sceneRect;
  const [i0, j0, i1, j1] = grid.getOffsetRange(region.bounds);
  for (let i = i0; i < i1; i++) {
    for (let j = j0; j < j1; j++) {
      const c = grid.getCenterPoint({ i, j });
      const onMap = !map || (c.x >= map.x && c.x < map.x + map.width && c.y >= map.y && c.y < map.y + map.height);
      if (onMap && tree.testPoint({ x: c.x, y: c.y })) keys.add(hexKeyOf({ i, j }));
    }
  }
  drawnCells.set(tree, { grid, keys });
  return keys;
}

/**
 * The keys of the hexes a Region answers for.
 * @type {(region: object, scene: object) => Iterable<string>}
 */
export const keysOf = (region, scene) => (isPlainCells(region) ? gridCellsOf(region).map(hexKeyOf) : drawnKeysOf(region, scene));

/** Every terrain region of a scene. */
export function terrainRegionsOf(scene) {
  return layerRegionsOf(scene, "terrain");
}

/**
 * Every hex a layer holds on a scene: `[{key, value, region}]`, one per hex,
 * its region the last made of those that hold it. The one enumeration behind
 * the map modes, the derived hexes and a domain's hexes; it agrees with
 * `layerValueAt`.
 * @returns {{key: string, value: string, region: object}[]}
 */
export function layerCellsOf(scene, layer = "terrain") {
  const spec = layerSpec(layer);
  if (!spec) return [];
  const held = new Map();
  for (const region of layerRegionsOf(scene, layer)) {
    const value = region.getFlag(MODULE_ID, spec.flag);
    for (const key of keysOf(region, scene)) held.set(key, { key, value, region });
  }
  return [...held.values()];
}

/**
 * A layer's value in the hex containing `point`, or null: the last made of the
 * layer's Regions that hold the hex answers. Canvas-free, so the journey's
 * movement handler can ask it on any client.
 */
export function layerValueAt(scene, point, layer = "terrain") {
  const spec = layerSpec(layer);
  if (!spec || !isHexScene(scene)) return null;
  const key = hexKeyOf(scene.grid.getOffset(point));
  const holds = (region) => (isPlainCells(region) ? region.shapes.some((s) => s.testPoint(point)) : drawnKeysOf(region, scene).has(key));
  return layerRegionsOf(scene, layer).findLast(holds)?.getFlag(MODULE_ID, spec.flag) ?? null;
}

/**
 * A country key as the layer deriving it answers at `point`: `{value, layer}`,
 * the value the hex's paint on that layer implies and the layer's key, or null
 * where no layer derives the key, the hex holds no paint on it, or the paint
 * implies nothing (a domain with no class, or one no longer in the world).
 */
export function derivedValueAt(scene, point, key) {
  const spec = derivingLayer(key);
  if (!spec) return null;
  const painted = layerValueAt(scene, point, spec.key);
  const value = painted == null ? null : (spec.derives.of(painted) ?? null);
  return value == null ? null : { value, layer: spec.key };
}

/**
 * Every hex of a scene for which a layer derives `key`: `[{key, value, layer}]`
 * by offset key, as `derivedValueAt` would answer at each, so a map mode can
 * draw them all without asking hex by hex.
 */
export function derivedHexes(scene, key) {
  const spec = derivingLayer(key);
  if (!spec || !isHexScene(scene)) return [];
  return layerCellsOf(scene, spec.key).flatMap((cell) => {
    const value = spec.derives.of(cell.value) ?? null;
    return value == null ? [] : [{ key: cell.key, value, layer: spec.key }];
  });
}

/** The painted terrain of the hex containing `point`, or null (`layerValueAt` on the terrain layer). */
export function terrainAtPoint(scene, point) {
  return layerValueAt(scene, point, "terrain");
}

/**
 * The painted terrain of the hex containing `point`, read in both
 * vocabularies the journey reads: `key` as painted (null when unpainted),
 * `ground` the travel ground it stands on (null when the key names none —
 * a river, or nothing painted) and `encounterTerrain` the encounter pick it
 * names ("" for a bare ground, whose pick stays the Judge's or the ground's
 * default). A bare ground is a map painted before terrain took the book's
 * grain, or an imported kind no encounter terrain covers.
 */
export function paintedTerrainAt(scene, point) {
  const key = terrainAtPoint(scene, point);
  if (!key) return { key: null, ground: null, encounterTerrain: "" };
  const fine = ENCOUNTER_TERRAINS[key];
  if (fine) return { key, ground: fine.ground ?? null, encounterTerrain: key };
  return { key, ground: key, encounterTerrain: "" };
}

/* -------------------------------------------------------------------- */
/*  Scene writes                                                         */
/* -------------------------------------------------------------------- */

/** Each scene's write queue. */
const sceneWrites = keyedLanes();

/** Run a write after every write queued before it on the same scene, since each rewrites shapes it read. */
export function serialized(scene, task) {
  return sceneWrites(scene, task);
}

/** The operation option that marks a write of this feature's own, which fits no Region again. */
export const OWN_WRITE = "acksExtrasRegionFit";

/**
 * Send a batch of region writes: updates in one call, then deletions.
 * @param {object} scene
 * @param {{updates?: object[], removals?: string[]}} writes
 */
export async function sendRegionWrites(scene, { updates = [], removals = [] }) {
  if (updates.length) await scene.updateEmbeddedDocuments("Region", updates, { [OWN_WRITE]: true });
  if (removals.length) await scene.deleteEmbeddedDocuments("Region", removals);
}

/** The visibility a layer's regions are made with: everyone's, the Regions control's alone, or a GM's. */
function visibilityOfSpec(spec) {
  const V = CONST.REGION_VISIBILITY ?? {};
  if (spec.visible) return V.ALWAYS ?? 2;
  if (spec.regionsOnly) return V.LAYER ?? 0;
  return V.GAMEMASTER ?? 1;
}

/** The visibility a Region that says a value on `layer` is given. */
export const layerVisibility = (/** @type {string} */ layer) => /** @type {number} */ (visibilityOfSpec(layerSpec(layer)));

/**
 * The data of a Region that holds a layer's value over cells: named and tinted by
 * the layer's own label and colour functions (never the frozen maps: an imported
 * terrain has no entry in either, and `TERRAIN[key].label` would throw on it),
 * one core `grid` shape of the cells, the layer's value flag. Unlocked and of
 * the layer's visibility unless stated; an import draws its Regions locked.
 * @param {string} layer a registered layer's key
 * @param {*} value the layer's value the cells hold
 * @param {string[]} keys the cells' `i:j` keys
 * @param {{locked?: boolean, visibility?: number}} [options] `visibility` is core's `REGION_VISIBILITY`
 * @returns {object} creation data for `Scene#createEmbeddedDocuments("Region", …)`
 */
export function layerRegionData(layer, value, keys, { locked = false, visibility = null } = {}) {
  const spec = layerSpec(layer);
  return {
    name: layerLabelFor(value, layer),
    color: layerColorFor(value, layer),
    visibility: visibility ?? visibilityOfSpec(spec),
    locked,
    shapes: withCellsAdded([], keys).shapes,
    flags: { [MODULE_ID]: { [spec.flag]: value } },
  };
}

/**
 * The cells of every grid shape on a scene, each as a fraction of the scene
 * rectangle: the part of Apply's re-key that has to be read BEFORE the write,
 * since the grid it names is the old one. Core's own reposition moves every
 * placed object by the same fractions and leaves a grid shape's offsets as
 * they were, so what changes under a cell is which centre lies beneath it.
 * @param {Scene} scene
 * @returns {object|null} what `rekeyPaintedHexes` takes, or null where the scene has no grid to read
 */
export function captureGridCells(scene) {
  const grid = scene?.grid;
  const d = scene?.dimensions;
  if (!grid?.getCenterPoint || grid.isGridless || !(d?.sceneWidth > 0) || !(d?.sceneHeight > 0)) return null;
  const groupOf = new Map();
  for (const key of layers.keys()) for (const region of layerRegionsOf(scene, key)) if (!groupOf.has(region.id)) groupOf.set(region.id, `layer:${key}`);
  // A hole claims no cell, so it shares no collision group with the layer's cells.
  const groupFor = (region, shape) => (shape.hole ? null : groupOf.get(region.id) ?? null);
  const regions = [];
  for (const region of scene.regions ?? []) {
    const shapes = [];
    (region.shapes ?? []).forEach((shape, index) => {
      if (shape.type !== "grid" || !shape.offsets?.length) return;
      shapes.push({
        index,
        group: groupFor(region, shape),
        cells: shape.offsets.map(({ i, j }) => {
          const c = grid.getCenterPoint({ i, j });
          return { i, j, fx: (c.x - d.sceneX) / d.sceneWidth, fy: (c.y - d.sceneY) / d.sceneHeight };
        }),
      });
    });
    if (shapes.length) regions.push({ id: region.id, shapes });
  }
  return { regions };
}

/**
 * Re-key every grid shape on a scene against the grid the scene holds now,
 * after a write that moved the grid under them: `captured` (from
 * `captureGridCells`, read before the write) says where each cell lay on the
 * map as fractions of the scene rectangle, and each becomes the cell of the new
 * grid beneath that place (`rekeyGridCells`). The paint layers' shapes and the
 * zones an import drew are the same kind of shape and are moved alike. The
 * grid is read off `scene.grid`, the instance core builds from the scene's own
 * data, so it answers the moment the update has landed, with no canvas redraw
 * behind it. The shapes are rewritten from the regions as they stand now, so
 * what core repositioned in the same write is kept. Every region that changed
 * is written in one call, and one left with no cell is deleted.
 * @returns {Promise<number>} how many regions were rewritten or deleted
 */
export async function rekeyPaintedHexes(scene, captured) {
  if (!captured?.regions?.length || !scene.grid?.getOffset || scene.grid.isGridless || !game.user.isGM) return 0;
  const d = scene.dimensions;
  if (!(d?.sceneWidth > 0) || !(d?.sceneHeight > 0)) return 0;
  const landed = captured.regions.map((region) => ({
    ...region,
    shapes: region.shapes.map((shape) => ({
      index: shape.index,
      group: shape.group,
      cells: shape.cells.map((c) => ({ i: c.i, j: c.j, x: d.sceneX + c.fx * d.sceneWidth, y: d.sceneY + c.fy * d.sceneHeight })),
    })),
  }));
  const next = rekeyGridCells(landed, {
    offsetOf: (point) => scene.grid.getOffset(point),
    centreOf: (offset) => scene.grid.getCenterPoint(offset),
  });
  return serialized(scene, async () => {
    const updates = [];
    const removals = [];
    for (const result of next) {
      if (!result.changed) continue;
      const region = [...(scene.regions ?? [])].find((r) => r.id === result.id);
      if (!region) continue;
      const shapes = region.toObject().shapes ?? [];
      for (const { index, offsets } of result.shapes) {
        if (shapes[index]?.type === "grid") shapes[index] = { ...shapes[index], offsets };
      }
      const kept = shapes.filter((s) => s.type !== "grid" || (s.offsets ?? []).length);
      if (kept.length) updates.push({ _id: result.id, shapes: kept });
      else removals.push(result.id);
    }
    await sendRegionWrites(scene, { updates, removals });
    return updates.length + removals.length;
  });
}
