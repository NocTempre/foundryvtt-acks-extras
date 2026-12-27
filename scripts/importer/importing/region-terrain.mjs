/**
 * A region output's terrain and routes as creation data, from the decode of its
 * base picture: one locked Region of the brush's own shape for each terrain key,
 * and the road and river lines as wall rows.
 *
 * It reads no book and holds no seat: the decode, the hint texts and the shelf
 * come through the press (`region-press.mjs`, passed as `press`), and what it
 * does with them is plain data work over the output's frame and an unsaved
 * Scene's core grid.
 *
 * What it guards:
 * - **A key is the Judge's copy's, resolved here and never saved.** A saved
 *   decode holds keyed areas and route items unresolved; every build resolves
 *   them from the open books' hints (`resolveKey`, the latest printing deciding)
 *   before anything is written. An area whose hints do not read is left out of
 *   every Region, never defaulted; a route item no hint proves is written
 *   nowhere.
 * - **A cell lands on the core grid's own cell.** Each saved cell's centre
 *   (`frameCells`) is carried through the placed frame to scene pixels and the
 *   grid of an unsaved Scene says which offset that point is in: no `(q, r)`
 *   arithmetic, so the picture's stretch against the lattice never shifts a cell.
 * - **A cell is in one Region.** An offset two decoded cells reach stays with
 *   the first; defaulted cells take the recipe's `ground` after the decided ones.
 * - **Lines ride beside the walls.** A road is a road wall and a river a water
 *   wall of the battlemap's own shapes, in whole scene pixels (core's wall
 *   coordinates are integers; the points are never moved onto the grid). They
 *   are returned apart (`routes`), for `sceneData` to append after its indoor
 *   test, so a route never makes a map indoors.
 */
import { data, bookOfCookbookId } from "./state.mjs";
import { laterBook } from "../books.mjs";
import { isRegionOutput, SCENE_KIND } from "../scene-binding.mjs";
import { keyTokenAt } from "../printed-name.mjs";
import { frameCells } from "../transforms/hex-decode.mjs";
import { applyRouteKeys } from "../transforms/hex-lines.mjs";
import { applyKeys } from "../transforms/hex-terrain.mjs";
import { keyTextOf, servingRecipe } from "../transforms/region-scene.mjs";
import { hintIn, readHint, resolveKey, waterSaid } from "../transforms/terrain-keys.mjs";
import { openRegionBook, pressRegionKey, regionDecode } from "../region-press.mjs";
import { encounterTerrainFor } from "../../formation/encounter-terrains.mjs";
import { roadWallData } from "../../battlemap/roads.mjs";
import { waterWallData } from "../../battlemap/water.mjs";

/** The seat's press: the decode of the base picture, a hint's printed lines, and which books are open. */
const PRESS = Object.freeze({ decode: regionDecode, key: pressRegionKey, open: openRegionBook });

/** The row of a region output, in whichever loaded book carries it, or null. */
function outputRow(outputId) {
  for (const cb of data.books.values()) {
    const row = cb?.scenes?.[outputId];
    if (row?.kind === SCENE_KIND && isRegionOutput(row.scene)) return row;
  }
  return null;
}

/** @type {(id: string) => {row: import("../transforms/terrain-keys.mjs").HintRow, table: Record<string, string>} | null} a hint row of a loaded book and the word table that reads it */
function hintOf(id) {
  const found = hintIn(data.books.get(bookOfCookbookId(id)), id);
  return found && { row: found.row, table: data.registers?.tables?.[found.words] };
}

/** Whether a character is a letter or a digit. */
const wordChar = (ch) => ch.toLowerCase() !== ch.toUpperCase() || (ch >= "0" && ch <= "9");

/** The word a text holds at the token whose key is `key`, without the marks round it; null when the text holds none. */
function wordOf(text, key) {
  const at = keyTokenAt(text, key);
  if (!at) return null;
  const token = [...text.slice(at.idx, at.idx + at.len)];
  while (token.length && !wordChar(token[0])) token.shift();
  while (token.length && !wordChar(token.at(-1))) token.pop();
  return token.length ? token.join("") : null;
}

/**
 * Settle one area's or route item's hint rows (`keyFrom`) against the open
 * books: each row's box is pressed, proved against the row's hash and read with
 * its word table, one hint per book held; `resolveKey` then lets the latest
 * printing decide. `name` is the word the deciding hint's name key finds in its
 * text, null where none is read. `water` is how deep a river is and how it runs,
 * from whichever hint says, for a printing that says neither takes nothing back.
 * @param {string[]} ids the hint rows' cookbook ids
 * @param {object} press
 * @returns {Promise<{key: string|null, why: string, books: string[], name: string|null, water: {depth: number|null, current: string|null}}>}
 */
export async function settleKeys(ids, press = PRESS) {
  const hints = [];
  const names = new Map();
  for (const id of ids) {
    const found = hintOf(id);
    const book = bookOfCookbookId(id);
    const text = found ? keyTextOf(await press.key({ bookId: book, id }), id) : null;
    if (text === null) continue;
    hints.push({ book, read: readHint(text, found.row.key, found.table), text, key: found.row.key });
    names.set(book, found.row.key.name ? wordOf(text, found.row.key.name) : null);
  }
  const settled = resolveKey(hints, laterBook);
  const deciding = settled.key ? settled.books.find((b) => hints.some((h) => h.book === b && h.read === settled.key)) : null;
  return { ...settled, name: deciding ? names.get(deciding) ?? null : null, water: waterSaid(hints, data.registers?.tables?.currentWord) };
}

/** The wall rows of a route's line: a segment of its own between each pair of points, in whole scene pixels, none of zero length. */
function segments(line, toScene) {
  const rows = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const [x0, y0] = toScene(...line[i]);
    const [x1, y1] = toScene(...line[i + 1]);
    const c = [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)];
    if (c[0] !== c[2] || c[1] !== c[3]) rows.push(c);
  }
  return rows;
}

/**
 * One output's terrain Regions and route walls, for `mapCreateData` to add to
 * the scene it builds. Empty (`{regions: [], routes: []}`) where the press gives
 * no decode: no recipe serves a held picture, the seat cannot read or save one,
 * or nothing is imported. The Regions are one per kind of terrain, sorted by key,
 * locked and shown on the Regions layer, the shape `paintCells` writes, so the
 * brush repaints them like any other terrain.
 *
 * @param {object} o
 * @param {string} o.outputId the output's cookbook id
 * @param {{toScene: (x: number, y: number) => number[]}} o.frame the placed frame the scene's picture and everything on it are carried through
 * @param {{name?: string, grid: object}} o.made the scene's creation data without terrain (`sceneData`): its grid says which cell a point is in
 * @param {object} [o.press] the press (`PRESS`); a harness hands its own
 * @returns {Promise<{regions: object[], routes: object[]}>}
 */
export async function outputTerrain({ outputId, frame, made, press = PRESS }) {
  const none = { regions: [], routes: [] };
  const row = outputRow(outputId);
  if (!row) return none;
  const got = await press.decode({ outputId, row });
  if (!got?.decode || !got.base) return none;
  const scene = row.scene;
  const { base } = got;

  const recipe = servingRecipe(scene, base.id);
  const pointKeys = {};
  for (const [k, p] of (recipe?.points ?? []).entries()) if (Array.isArray(p?.keyFrom)) pointKeys[k] = (await settleKeys(p.keyFrom, press)).key;
  const items = (scene.routes ?? []).filter((item) => Array.isArray(item?.serves) && item.serves.includes(base.id));
  const routeKeys = {};
  const dress = {};
  for (const [i, item] of items.entries()) {
    // An unkeyed river (no `keyFrom`) has no hint to settle: it stays, with an empty name.
    if (!Array.isArray(item.keyFrom)) continue;
    const settled = await settleKeys(item.keyFrom, press);
    routeKeys[i] = { key: settled.key, why: settled.why };
    dress[i] = { name: settled.name ?? "", ...settled.water };
  }
  const { cells } = applyKeys({ cells: base.cells, report: {} }, pointKeys);
  const { routes } = applyRouteKeys({ routes: base.routes, report: {} }, routeKeys);

  const lattice = new Scene({ name: made.name, grid: made.grid }).grid;
  const centres = new Map(frameCells({ output: scene, picture: got.picture }).map((c) => [`${c.q},${c.r}`, c]));
  const byKey = new Map();
  const taken = new Set();
  const place = ({ q, r }, key) => {
    const c = centres.get(`${q},${r}`);
    if (!c || !key) return;
    const [x, y] = frame.toScene(c.x, c.y);
    const { i, j } = lattice.getOffset({ x, y });
    const at = `${i}:${j}`;
    if (taken.has(at)) return;
    taken.add(at);
    // A bare ground is no swatch of the brush: it is stored as the kind it reads as, which a Judge can paint too.
    const kind = encounterTerrainFor(key) || key;
    if (!byKey.has(kind)) byKey.set(kind, []);
    byKey.get(kind).push(at);
  };
  for (const c of cells) place(c, c.key);
  for (const c of base.defaulted) place(c, typeof base.ground === "string" ? base.ground : null);
  const visibility = CONST.REGION_VISIBILITY?.LAYER ?? 0;
  // The brush's module defines its window class as it loads, so it is loaded
  // here, when a Region is built, and the importer's facade loads without it.
  const { layerRegionData } = await import("../../battlemap/terrain-paint.mjs");
  const regions = [...byKey.keys()].sort().map((key) => layerRegionData("terrain", key, byKey.get(key), { locked: true, visibility }));

  const walls = [];
  for (const route of routes) {
    // Read off the item, not the decode, so a saved decode follows a change of it.
    const navigable = typeof items[route.item]?.navigable === "boolean" ? items[route.item].navigable : null;
    const wall = route.kind === "road" ? roadWallData() : waterWallData({ kind: route.kind, navigable, flow: items[route.item]?.flow, ...dress[route.item] });
    for (const c of segments(route.line, (x, y) => frame.toScene(x, y))) walls.push({ ...structuredClone(wall), c });
  }
  return { regions, routes: walls };
}
