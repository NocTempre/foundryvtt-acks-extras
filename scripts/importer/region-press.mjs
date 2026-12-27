/* global game, createImageBitmap */
/**
 * The region press: the source adapter for a region's maps, the zones laid
 * over them, its places' headings and text, and its markets' grids and
 * records. It reads the seat's open book
 * (`ctx.sessionDocs`) and returns staging records in memory, `{source, entry,
 * field, value, in}`, which `transforms/region-scene.mjs` and
 * `transforms/region-places.mjs` read and nothing else does.
 *
 * A map's picture is checked against the extraction's anchor first (the page's
 * placements must hold the extraction's), then cut and uploaded as
 * `<id>-<pictureKey>` in the art directory, the one writer of a scene map's file;
 * a build that presses several maps hands each the one art directory listing
 * (`artDirectoryListing`). A map's
 * walls are pressed apart from its picture (`pressSceneWalls`): the walls saved
 * with the book's text, else a trace of the page, as one record. A zone's figures are the
 * values its `zone.fields` instructions read, run through the executor as the
 * one entry of a view of the zone's own book. A picture file a world holds
 * (`worldRasterShelf`) is pressed too: its picture is the file's own pixels, and
 * `regionRasterPlacement` and `regionRasterDecodes` say where it lies on the
 * region map and whether its terrain may be read. `pressOutputItem` presses one
 * picture of a region's output and, with `pictureOf` and `texturePlacement` from
 * that transform, hands back its path and where it lies in the scene rectangle.
 * `pressedRegionPicture` and `madeRegionRaster` only find a picture already on
 * the server, a page's and that of a picture file the world does not hold, and
 * `regionBookCuts` says whether this seat can cut a page picture from a book.
 * `pressRegionKey` reads a hint row's printed lines the same way a zone's figures
 * are read, and `regionDecode` reads the output's base picture into terrain with
 * the recipe that serves it: a decode saved under the inputs it was read from is
 * used as it stands, and a GM seat with none reads the pixels and saves one.
 */
import { ART_DIR } from "../battlemap/constants.mjs";
import { carryStrip, stripOf } from "../battlemap/map-cover-logic.mjs";
import { drawCovers } from "../battlemap/map-covers.mjs";
import { OPS, version as PDFJS_VERSION } from "../../vendor/pdfjs/pdf.mjs";
import { MODULE_ID } from "./constants.mjs";
import { filePicker, makeDirectory } from "./world-write.mjs";
import { ctx, data, bookOfCookbookId } from "./importing/state.mjs";
import { executeEntry, isPixelMiss } from "./executor.mjs";
import { cropBox, cropScale, pageArtPlacements, extractPageMap, pageObject, sceneWallTrace } from "./extract.mjs";
import { liveDoc } from "./book-handle.mjs";
import { hash36 } from "./printed-name.mjs";
import { placementMatches, sceneFrame, turnMatrix, pictureKey, ringToScene, regionRasterEntry, inputPlacement } from "./scene-binding.mjs";
import { isMadePictureName, worldRasterShelf } from "./raster-shelf.mjs";
import { registration } from "./raster-align.mjs";
import { RASTERS } from "./books.mjs";
import { pictureOf, texturePlacement, outputFacts, servingRecipe } from "./transforms/region-scene.mjs";
import { hintIn } from "./transforms/terrain-keys.mjs";
import { HEX_DECODE_VERSION, cutGray, decodeHexMap, grayOf, hexFrame, regionDecodeInputs } from "./transforms/hex-decode.mjs";

/** A file smaller than this is a corrupt or aborted upload, not a picture. */
const MIN_PICTURE_BYTES = 1024;

/**
 * Whether a book is open on this seat: the press can read it. A picture also
 * needs its PDF (`regionBookCuts`).
 * @param {string} bookId
 * @returns {boolean}
 */
export const openRegionBook = (bookId) => ctx.sessionDocs.has(bookId);

/**
 * Whether this seat can cut a picture from a book: it is open and its PDF can be
 * had. A document the seat holds, or a path to fetch one from, answers without
 * opening anything. A handle with neither reads from the world's saved text, and
 * only a file the seat remembers can serve it, so that one is asked for as the
 * cut would ask for it (`liveDoc`).
 * @param {string} bookId
 * @returns {Promise<boolean>}
 */
export async function regionBookCuts(bookId) {
  const doc = ctx.sessionDocs.get(bookId)?.doc;
  if (!doc) return false;
  if (!doc.isBookHandle || doc.hasFile) return true;
  return liveDoc(doc).then(() => true, () => false);
}

/**
 * Whether this world holds a picture file and has made its picture.
 * @param {string} source the registered source
 * @param {string} file one of its files
 * @returns {boolean}
 */
export const regionRasterHeld = (source, file) => Boolean(worldRasterShelf().entry(source, file)?.picture);

/**
 * Where a held picture file lies on a region map, from the shelf: `{grid,
 * anchor, crop, state, why, decodes}` in the file's own pixels, what
 * `inputPlacement` takes (`RasterShelf#placement`). Throws where the file is not
 * held.
 * @param {string} source the registered source
 * @param {string} file one of its files
 * @param {object|null} [entry] the register's raster entry of the file; defaults to the loaded cookbook's (`regionRasterEntry`)
 */
export const regionRasterPlacement = (source, file, entry = regionRasterEntry(data.books, source, file)) => worldRasterShelf().placement(source, file, entry);

/**
 * Whether the pixels of a held picture file may be read as the map: the file is
 * held and its placement is one the found lattice confirms or a Judge set. A
 * picture that is not aligned is laid on the map but never read for terrain.
 * @param {string} source the registered source
 * @param {string} file one of its files
 * @param {object|null} [entry] the register's raster entry, as `regionRasterPlacement`
 * @returns {boolean}
 */
export const regionRasterDecodes = (source, file, entry = regionRasterEntry(data.books, source, file)) => worldRasterShelf().held(source, file) && worldRasterShelf().placement(source, file, entry).decodes;

/**
 * The art directory's files by name, listed once, for a seat that may browse
 * files (Foundry's Browse File Explorer permission); null for a seat that may
 * not and where the listing fails (a directory not made yet included), which
 * sends the caller to each file's head. Whoever holds the promise shares the one
 * listing, so callers make it once per read and keep nothing between reads.
 * @returns {Promise<Map<string, string>|null>} file name to path
 */
export function artDirectoryListing() {
  if (!game.user?.can("FILES_BROWSE")) return Promise.resolve(null);
  return filePicker().browse("data", ART_DIR).then(
    (listing) => new Map((listing?.files ?? []).map((path) => [String(path).split("/").pop(), String(path)])),
    () => null,
  );
}

/** The head of the file at a path where it is large enough to be a picture, else null. */
async function pictureHead(path) {
  const head = await fetch(path, { method: "HEAD" }).catch(() => null);
  return head?.ok && parseInt(head.headers?.get("content-length") ?? "0", 10) >= MIN_PICTURE_BYTES ? head : null;
}

/**
 * The path of a usable file of this name in the art directory, or null. A seat
 * with a listing (`artDirectoryListing`) checks the name against it and asks the
 * head of a file it found only for its size, so a picture not made yet costs no
 * request. A seat without one asks each name's own head, which every seat is
 * served; the browser logs a not-found for a name not made yet, which no script
 * can suppress.
 * @param {string} name
 * @param {Map<string, string>|null} listing
 */
async function heldPicture(name, listing) {
  let path = `${ART_DIR}/${name}`;
  if (listing) {
    if (!listing.has(name)) return null;
    path = listing.get(name);
  }
  return (await pictureHead(path)) ? path : null;
}

/** The name, without its extension, a map's picture is held and uploaded under: its id and the key of the extraction it is cut by. */
const pictureStem = (id, extraction) => `${String(id).replaceAll(".", "-")}-${pictureKey(extraction)}`;

/**
 * The path of a map's picture already on the server, made by the press, or null
 * where none is there or the file is too small to be a picture. It works on any
 * seat (`heldPicture`); it opens no book and makes nothing.
 * @param {string} id the map's cookbook id
 * @param {object} extraction the extraction its picture is cut by
 * @param {Promise<Map<string, string>|null>} [listing] the art directory's listing to check names against; a fresh one by default
 * @returns {Promise<string|null>}
 */
export async function pressedRegionPicture(id, extraction, listing = artDirectoryListing()) {
  const stem = pictureStem(id, extraction);
  const names = await listing;
  for (const ext of ["webp", "png"]) {
    const held = await heldPicture(`${stem}.${ext}`, names);
    if (held) return held;
  }
  return null;
}

/** The pixel size of the picture at a path, or null where it cannot be fetched or decoded. */
async function pictureSize(path) {
  try {
    const resp = await fetch(path);
    if (!resp.ok) return null;
    const bitmap = await createImageBitmap(await resp.blob());
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

/**
 * The made picture on the server of a picture file the world does not hold, and
 * where it lies by its size alone. The candidates are `shown`, where it is a
 * picture of this file in the art directory (which needs no listing), and the
 * listing's pictures of this file. Of the usable ones it takes `shown`, else the
 * newest by the server's `last-modified` (none counts as oldest), and returns
 * `shown` spelled as it was given. Null where none is usable, and null where the
 * source has a record this seat may not read: such a seat cannot tell whether
 * the file is held or how it was placed by hand. It writes nothing.
 *
 * @param {object} o
 * @param {string} o.source the registered source
 * @param {string} o.file one of its files
 * @param {object|null} o.entry the register's raster entry of the file
 * @param {string|null} [o.shown] the path of the picture a scene shows
 * @param {Promise<Map<string, string>|null>} [o.listing] the art directory's listing; a fresh one by default
 * @returns {Promise<{path: string, placement: ?object}|null>} `placement` is `registration`'s with no lattice and `why: "notheld"`; null where the registry has no such file or the picture's size cannot be read
 */
export async function madeRegionRaster({ source, file, entry, shown = null, listing = artDirectoryListing() }) {
  if (worldRasterShelf().unseen(source)) return null;
  const candidates = new Map([...((await listing) ?? [])].filter(([name]) => isMadePictureName(name, source, file)));
  const shownName = String(shown ?? "").split("/").pop();
  if (shown === `${ART_DIR}/${shownName}` && isMadePictureName(shownName, source, file)) candidates.set(shownName, shown);
  const usable = (await Promise.all([...candidates.values()].map(async (path) => {
    const head = await pictureHead(path);
    return head && { path, at: Date.parse(head.headers.get("last-modified") ?? "") || 0 };
  }))).filter(Boolean);
  const best = usable.find((found) => found.path === shown) ?? usable.sort((a, b) => b.at - a.at)[0];
  if (!best) return null;
  const ref = RASTERS[source]?.files?.[file];
  const size = ref ? await pictureSize(best.path) : null;
  return { path: best.path, placement: size ? { ...registration(null, entry, ref, size), why: "notheld" } : null };
}

/** A map's picture: the file already held, else the page cut at the extraction's frame and uploaded. Null when it cannot be made. */
async function pictureFile(doc, id, extraction, pixelsPerPoint, listing) {
  const held = await pressedRegionPicture(id, extraction, listing);
  if (held) return held;
  const FP = filePicker();
  const frame = sceneFrame(extraction, { pixelsPerPoint });
  const stem = pictureStem(id, extraction);
  const art = await extractPageMap(doc, extraction.page, extraction.crop, frame, turnMatrix(frame));
  if (!art) return null;
  await makeDirectory(FP, ART_DIR);
  const file = new File([art.blob], `${stem}.${art.ext}`, { type: art.blob.type });
  const res = await FP.upload("data", ART_DIR, file, {}, { notify: false });
  return res?.path ?? null;
}

/**
 * Press one map's picture. Throws where the page does not carry the
 * extraction's anchor, where the book cannot be read for want of its file (a
 * pixel miss, which the caller owes a notice for) and where no picture could be
 * made.
 *
 * @param {object} o
 * @param {string} o.bookId the map's book
 * @param {string} o.id the map's cookbook id
 * @param {object} o.extraction the map's extraction, its `crop` the picture cut
 * @param {number} [o.pixelsPerPoint] a grid extraction's scale (`gridScenePlan`)
 * @param {string} [o.field] the record's field: `picture`, or `storey<n>` for a storey above the first
 * @param {Promise<Map<string, string>|null>} [o.listing] the art directory's listing (`artDirectoryListing`) to check held names against, so one build lists the directory once for all its maps; a fresh one by default. A listing taken before this press does not hold the file it makes.
 * @returns {Promise<{source: string, entry: string, field: string, value: string, in: object}[]>}
 */
export async function pressRegionPicture({ bookId, id, extraction, pixelsPerPoint, field = "picture", listing }) {
  const doc = ctx.sessionDocs.get(bookId).doc;
  const placements = await pageArtPlacements(doc, extraction.page).catch((error) => {
    // A page this seat cannot read for want of the PDF is no page that failed to match.
    if (isPixelMiss(error)) throw error;
    return [];
  });
  if (!placementMatches(placements, extraction.placement)) throw new Error(`map ${id}: the page does not match its extraction`);
  const value = await pictureFile(doc, id, extraction, pixelsPerPoint, listing);
  if (!value) throw new Error(`map ${id}: its picture could not be made`);
  return [{ source: bookId, entry: id, field, value, in: { page: extraction.page, crop: extraction.crop } }];
}

/**
 * Press one map's covers (`battlemap/map-covers.mjs`): the pictures laid over
 * its printed keys and secret marks and over the page round it, drawn from the
 * map's own uploaded picture and held beside it. Null for a map that states
 * none, and where they could not be made, which is logged: the map is then made
 * without them.
 *
 * @param {unknown} id the map's cookbook id
 * @param {unknown} extraction its extraction, `covers` and `edge` in page points
 * @param {{src: string, pixelsPerPoint?: number}} picture its picture (`pressRegionPicture`) and the scale it was cut at
 * @param {unknown} listing the art directory's listing, as `pressRegionPicture`
 * @param {(id: string) => Promise<{src: string, extraction: object}>} otherMap another map of the book a cover is copied from: its picture and its extraction
 * @returns {Promise<import("../battlemap/map-covers.mjs").CoverPicture[]|null>}
 */
export async function pressMapCovers(id, extraction, { src, pixelsPerPoint }, listing, otherMap) {
  const { covers = [], edge = [] } = /** @type {{covers?: import("../battlemap/map-cover-logic.mjs").Cover[], edge?: number[][]}} */ (extraction);
  if (!covers.length && !edge.length) return null;
  const { toScene, scale, ...frame } = /** @type {{toScene: (x: number, y: number) => [number, number], scale: number}} */ (sceneFrame(extraction, { pixelsPerPoint }));
  const names = /** @type {Map<string, string>|null} */ (await listing);
  try {
    /** @type {Record<string, string>} */
    const others = {};
    /** @type {Record<string, (x: number, y: number) => [number, number]>} */
    const frames = {};
    for (const of of new Set(covers.map((cover) => cover.of ?? ""))) {
      if (!of) continue;
      const other = await otherMap(of);
      others[of] = other.src;
      frames[of] = sceneFrame(other.extraction).toScene;
    }
    return await drawCovers({
      src,
      others,
      name: `${pictureStem(id, extraction)}-${hash36(JSON.stringify([covers, edge]))}`,
      strips: covers.map((cover) => carryStrip(stripOf(cover), toScene, scale, frames[cover.of ?? ""])),
      edge: edge.map((ring) => /** @type {number[]} */ (ringToScene(ring, { ...frame, toScene, scale }))),
      held: (name) => heldPicture(`${name}.webp`, names),
    });
  } catch (error) {
    console.warn(`${MODULE_ID} | map ${String(id)}: its covers could not be made; players see its keys.`, error);
    return null;
  }
}

/**
 * Press one map's walls: the walls saved with the book's text where its handle
 * holds a trace of the same inputs, else a live trace of the page
 * (`sceneWallTrace`), as one `walls` record whose value is the walls in page
 * points. None where the book is not open, a render failed, the trace found no
 * wall or the read threw: the map is then made without walls, and each of these
 * but the first logs why. A seat with no PDF to trace from (`isPixelMiss`) is no
 * failure: it logs nothing and calls `onNeedsPdf`, for the caller to count. It never throws.
 *
 * @param {object} o
 * @param {string} o.bookId the map's book
 * @param {string} o.id the map's cookbook id
 * @param {object} o.extraction the map's extraction, carrying `walls`
 * @param {() => void} [o.onNeedsPdf] called when the trace could not run for want of the PDF
 * @returns {Promise<{source: string, entry: string, field: string, value: object[], in: object}[]>}
 */
export async function pressSceneWalls({ bookId, id, extraction, onNeedsPdf }) {
  const session = ctx.sessionDocs.get(bookId);
  if (!session) return [];
  try {
    const { traced, saved } = await sceneWallTrace(session.doc, id, extraction);
    if (!traced) {
      console.warn(`${MODULE_ID} | map ${id}: its walls could not be rendered; the map is made without them.`);
      return [];
    }
    if (!traced.walls?.length) {
      console.warn(`${MODULE_ID} | map ${id}: its walls ${saved ? "read from the saved text" : "traced"} hold no wall; the map takes none from this trace.`, traced.digest);
      return [];
    }
    console.log(`${MODULE_ID} | map ${id}: walls ${saved ? "read from the saved text" : "traced"}`, traced.digest);
    return [{ source: bookId, entry: id, field: "walls", value: traced.walls, in: { page: extraction.page, crop: extraction.crop } }];
  } catch (error) {
    if (isPixelMiss(error)) {
      onNeedsPdf?.();
      return [];
    }
    console.warn(`${MODULE_ID} | map ${id}: its walls could not be traced; the map is made without them.`, error);
    return [];
  }
}

/**
 * Press one zone's figures: a record for each field its `zone.fields`
 * instructions read, none where the book is not open or the instructions did
 * not run.
 *
 * @param {object} o
 * @param {string} o.bookId the zone's own book
 * @param {string} o.id the zone's cookbook id
 * @param {object} o.row the zone's cookbook row
 * @returns {Promise<{source: string, entry: string, field: string, value: *, in: object}[]>}
 */
export async function pressRegionZone({ bookId, id, row }) {
  const session = ctx.sessionDocs.get(bookId);
  if (!session) return [];
  const view = { ...data.books.get(bookId), entries: { [id]: { kind: row.kind, name: row.name, cite: row.cite, pages: row.pages, fields: row.zone.fields ?? {} } } };
  const node = await executeEntry(session.doc, view, data.registers, id).catch(() => null);
  if (!node?.ok) return [];
  return Object.entries(node.fields ?? {}).map(([field, value]) => ({ source: bookId, entry: id, field, value, in: { pages: row.pages ?? [] } }));
}

/**
 * Press one hint row's printed lines (`kind.terrainKey` in the book's
 * `terrainKeys`, `kind.routeKey` in its `routeKeys`, `kind.tradeRoute` in its `tradeRoutes`): the row's box read through
 * the executor as the one entry of a view of its own book, a record for each
 * field it read (`text`). None where the book is not open, the row is not one the
 * book holds or the read did not run. The caller proves the text against the
 * row's hash and reads its word (`transforms/terrain-keys.mjs`).
 *
 * @param {object} o
 * @param {string} o.bookId the row's own book
 * @param {string} o.id the hint row's cookbook id
 * @returns {Promise<{source: string, entry: string, field: string, value: *, in: {pages: number[]}}[]>}
 */
export async function pressRegionKey({ bookId, id }) {
  const session = ctx.sessionDocs.get(bookId);
  const cookbook = data.books.get(bookId);
  const row = hintIn(cookbook, id)?.row;
  if (!session || !row?.key.fields) return [];
  const view = { ...cookbook, entries: { [id]: { kind: row.kind, name: row.name, cite: row.cite, pages: row.pages, fields: row.key.fields } } };
  const node = await executeEntry(session.doc, view, data.registers, id).catch(() => null);
  if (!node?.ok) return [];
  return Object.entries(node.fields ?? {}).map(([field, value]) => ({ source: bookId, entry: id, field, value, in: { pages: row.pages } }));
}

/**
 * Press one region place's row: the row's compiled fields run through the
 * executor as the one entry of a view of its own book, a record for each field
 * the read returned and always one for `name` and `description` (null where the
 * row reads none), each carrying the entry's book and first page in `in`. None
 * where the book is not open, the read threw or the page did not match the
 * row's anchor; the caller owes a refusal for that.
 *
 * @param {object} o
 * @param {string} o.bookId the row's own book
 * @param {string} o.id the row's cookbook id
 * @returns {Promise<{source: string, entry: string, field: string, value: *, in: {book: string|null, page: number|null}}[]>}
 */
export async function pressRegionRow({ bookId, id }) {
  const session = ctx.sessionDocs.get(bookId);
  const cookbook = data.books.get(bookId);
  const row = cookbook?.entries?.[id];
  if (!session || !row) return [];
  const view = { ...cookbook, entries: { [id]: row } };
  const node = await executeEntry(session.doc, view, data.registers, id).catch(() => null);
  if (!node?.ok) return [];
  const where = { book: node.book ?? null, page: node.page ?? null };
  return Object.entries({ name: null, description: null, ...node.fields }).map(([field, value]) => ({ source: bookId, entry: id, field, value, in: where }));
}

/**
 * Press a book's market rows: each of `ids` (its market grids and market
 * records) as `pressRegionRow` presses a place's row, so a row the read did not
 * run for puts no record. The caller names the rows; the press holds no kind.
 *
 * @param {object} o
 * @param {string} o.bookId the rows' own book
 * @param {string[]} o.ids the cookbook ids of the rows to press
 * @returns {Promise<{source: string, entry: string, field: string, value: *, in: {book: string|null, page: number|null}}[]>}
 */
export async function pressMarketRows({ bookId, ids }) {
  const records = [];
  for (const id of ids) records.push(...(await pressRegionRow({ bookId, id })));
  return records;
}

/**
 * Press one held picture file: the shelf's picture of it, made when it is not
 * on the server. Throws where the shelf cannot make it.
 *
 * @param {object} o
 * @param {string} o.id the cookbook id the record is put under
 * @param {string} o.source the registered source
 * @param {string} o.file one of its files
 * @returns {Promise<{source: string, entry: string, field: string, value: string, in: object}[]>}
 */
export async function pressRegionRaster({ id, source, file }) {
  const made = await worldRasterShelf().picture(source, file);
  return [{ source, entry: id, field: "picture", value: made.path, in: { file, width: made.width, height: made.height } }];
}

/**
 * Press one queued picture of a region output and say where it lies: a picture
 * file from the shelf, a page picture upright at its own turn from its own crop
 * (made by `pressRegionPicture` where it is not on the server). Throws where the
 * picture cannot be made, the page does not match its extraction or the book
 * cannot be read for want of its file (a pixel miss, which the caller owes a
 * notice for).
 *
 * @param {object} o
 * @param {string} o.outputId the output's cookbook id
 * @param {{id: string, input: object, crop: object, raster: {source: string, file: string}|null}} o.item a row of `pictureQueue`
 * @param {object} o.scene the output's scene block
 * @param {object} o.frame `sceneFrame` of the output at its scale
 * @param {number} o.pixelsPerPoint the output's scale (`gridScenePlan`)
 * @param {Promise<Map<string, string>|null>} [o.listing] the art directory's listing, as `pressRegionPicture` takes it
 * @returns {Promise<{id: string, path: string, textures: object}>} `textures` is where it lies in the scene rectangle (`texturePlacement`)
 */
export async function pressOutputItem({ outputId, item, scene, frame, pixelsPerPoint, listing }) {
  let path;
  if (item.raster) path = pictureOf(await pressRegionRaster({ id: outputId, ...item.raster }), outputId);
  else {
    const { sx, sy } = inputPlacement(item.input, scene);
    path = pictureOf(await pressRegionPicture({
      bookId: bookOfCookbookId(item.id), id: item.id, extraction: item.input, pixelsPerPoint: pixelsPerPoint * Math.sqrt(sx * sy), listing,
    }), item.id);
  }
  if (!path) throw new Error(`map ${item.id}: its picture could not be made`);
  return { id: item.id, path, textures: texturePlacement({ input: item.input, crop: item.crop, output: scene, frame }) };
}

/** How long a page picture may take to arrive from pdf.js, in milliseconds. */
const PICTURE_WAIT_MS = 10_000;

/** How many attempts of one saved decode are looked for; a gap in the numbers ends the run. */
const MAX_DECODE_ATTEMPTS = 8;

/** The decodes this session holds, by their inputs: a base shared by several books' Adventures is read once. */
const decodedHere = new Map();

/** A box's edges, each within half a point of another's. */
const sameBox = (a, b) => ["x", "y", "w", "h"].every((k) => Math.abs(Number(a?.[k]) - Number(b?.[k])) <= 0.5);

/**
 * The seat's side of a decode: who may write, which pictures it holds, which
 * books are open, and how a file is listed, read and written. A caller that is not the
 * live seat (a check harness) hands its own in `regionDecode`'s `io`.
 */
function seat() {
  return {
    isGM: () => Boolean(game.user?.isGM),
    shelf: worldRasterShelf(),
    open: openRegionBook,
    doc: (bookId) => ctx.sessionDocs.get(bookId)?.doc ?? null,
    pdf: PDFJS_VERSION,
    list: artDirectoryListing,
    read: async (path) => {
      const resp = await fetch(path, { cache: "no-store" }).catch(() => null);
      return resp?.ok ? await resp.text().catch(() => "") : null;
    },
    write: async (name, text) => {
      const FP = filePicker();
      await makeDirectory(FP, ART_DIR);
      const res = await FP.upload("data", ART_DIR, new File([text], name, { type: "application/json" }), {}, { notify: false });
      return res?.path ?? null;
    },
  };
}

/**
 * The quarter turns, clockwise as seen, a picture is drawn rotated by on its
 * page: the count the output's `turn` stands it upright with. Read from the
 * transform's first four numbers (an image paints as the unit square through
 * it). Null for any other transform: a mirror, a slant or an angle that is no
 * quarter.
 */
function drawnQuarter([a, b, c, d]) {
  const flat = (x, y) => Math.abs(x) * 1000 < Math.abs(y);
  if (flat(b, a) && flat(c, d)) return a > 0 && d > 0 ? 0 : a < 0 && d < 0 ? 2 : null;
  if (flat(a, b) && flat(d, c)) return b > 0 && c < 0 ? 3 : b < 0 && c > 0 ? 1 : null;
  return null;
}

/**
 * The images a page paints, each `{name, x, y, w, h, quarter}`: the box it fills
 * on the page (top-origin points, as `placementsOfPage`) and the quarter turns it
 * is drawn rotated by (`drawnQuarter`). `placementsOfPage` keeps the box and drops
 * the transform, so the walk is made again here.
 */
async function pageImages(page) {
  const height = page.getViewport({ scale: 1 }).height;
  const ops = await page.getOperatorList();
  const mul = (m, n) => [
    m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
  ];
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const out = [];
  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (fn === OPS.transform) ctm = mul(ctm, ops.argsArray[i]);
    else if (fn === OPS.paintImageXObject) {
      const xs = [0, 1].flatMap((u) => [0, 1].map((v) => ctm[0] * u + ctm[2] * v + ctm[4]));
      const ys = [0, 1].flatMap((u) => [0, 1].map((v) => ctm[1] * u + ctm[3] * v + ctm[5]));
      out.push({
        name: ops.argsArray[i][0], x: Math.min(...xs), y: height - Math.max(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys),
        quarter: drawnQuarter(ctm),
      });
    }
  }
  return out;
}

/** A pdf.js image's pixels as RGBA, or null for a kind this read does not take: a bitmap, or raw RGB or RGBA data. */
function rgbaOf(img) {
  const { width, height } = img;
  if (img.bitmap) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d", { willReadFrequently: true });
    g.drawImage(img.bitmap, 0, 0, width, height);
    return g.getImageData(0, 0, width, height).data;
  }
  if (!img.data) return null;
  if (img.kind === 3) return img.data.subarray(0, width * height * 4);
  if (img.kind !== 2) return null;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0, j = 0; j < rgba.length; i += 3, j += 4) {
    rgba[j] = img.data[i];
    rgba[j + 1] = img.data[i + 1];
    rgba[j + 2] = img.data[i + 2];
    rgba[j + 3] = 255;
  }
  return rgba;
}

/**
 * A page picture's gray at its native pixels, as the decode's image contract
 * takes it (`regionDecode` reads a page base this way; exported for a harness).
 * The picture is the topmost placement the row names (`placementMatches`), and
 * its pixels are already upright: the quarter turn it is drawn with is the row's
 * own `turn` (a page whose picture is drawn another way is refused), so the
 * image is never turned again. The row's `crop` is cut out of the picture's
 * box (a crop narrower than the picture is cut; a turned picture's crop is the
 * whole picture or nothing). Returns `{image}` or `{why}` (`nopdf` where this seat
 * has no PDF to read, `unread` for any picture it cannot take).
 */
export async function regionPagePicture(doc, input) {
  let page;
  try {
    page = await (await liveDoc(doc)).getPage(input.page);
  } catch (error) {
    return { why: isPixelMiss(error) ? "nopdf" : "unread" };
  }
  const turn = (((Number(input.turn) || 0) % 4) + 4) % 4;
  // Pictures of one box stack in paint order: the topmost is the one a reader sees.
  let best = null;
  for (const art of (await pageImages(page)).filter((a) => placementMatches([a], input.placement) && a.quarter === turn).reverse()) {
    const img = await pageObject(page, art.name, PICTURE_WAIT_MS);
    if (img) { best = { art, img }; break; }
  }
  if (!best) return { why: "unread" };
  const { art, img } = best;
  const sideways = turn % 2 === 1;
  const drawn = sideways ? art.h / art.w : art.w / art.h;
  if (Math.abs(img.width / img.height - drawn) > 0.01 * drawn) return { why: "unread" };
  const rgba = rgbaOf(img);
  if (!rgba) return { why: "unread" };
  const gray = grayOf({ width: img.width, height: img.height, data: rgba });
  const image = turn === 0 ? cutGray(gray, input.crop, art) : sameBox(input.crop, art) ? gray : null;
  return image ? { image } : { why: "unread" };
}

/** Whether a parsed saved decode is the one for these inputs: its inputs equal whole and its parts have the shape the assembly reads. */
const savedHolds = (saved, stamp, base) => Boolean(saved) && typeof saved === "object" && saved.inputs === stamp && saved.base === base
  && saved.version === HEX_DECODE_VERSION && Array.isArray(saved.cells) && Array.isArray(saved.defaulted) && Array.isArray(saved.routes)
  && saved.cells.every((c) => Number.isInteger(c?.q) && Number.isInteger(c?.r)) && saved.defaulted.every((c) => Number.isInteger(c?.q) && Number.isInteger(c?.r));

/**
 * The first saved decode of these inputs, in name order, and the attempt number
 * the next one is written under. A file that does not parse or whose inputs or
 * shape differ is skipped; Foundry overwrites no data file and deletes none, so
 * a later attempt lies beside it. A seat that may browse files lists the
 * directory once per call (`io.list`) and asks only for a name it holds, so a
 * decode not made yet costs no request; a seat that may not (or an `io` with no
 * `list`) asks for each name, and the browser logs a not-found for the first
 * name not made yet, which no script can suppress.
 */
async function savedDecode(io, stem, stamp, base) {
  const names = io.list ? await io.list() : null;
  for (let n = 1; n <= MAX_DECODE_ATTEMPTS; n++) {
    const name = `${stem}-${n}.json`;
    if (names && !names.has(name)) return { found: null, next: n };
    const text = await io.read(names?.get(name) ?? `${ART_DIR}/${name}`);
    if (text === null) return { found: null, next: n };
    let saved = null;
    try {
      saved = JSON.parse(text);
    } catch {
      /* a truncated file is skipped */
    }
    if (savedHolds(saved, stamp, base)) return { found: saved, next: n };
  }
  return { found: null, next: MAX_DECODE_ATTEMPTS + 1 };
}

/** What a read keeps of the picture it was made from: the cells it decides, the cells nothing painted, the default ground, the route lines and a short report. */
const savedOf = (stamp, base, image, read) => ({
  inputs: stamp, base, version: read.version, size: { width: image.width, height: image.height },
  cells: read.cells, defaulted: read.report.defaulted.cells, ground: read.ground, routes: read.routes,
  report: {
    refusals: read.report.refusals, joins: read.report.joins, stated: read.report.stated, excluded: read.report.excluded,
    ...(read.report.routes ? { routes: read.report.routes } : {}),
  },
});

/**
 * Read an output's base picture into terrain, or answer from the decode saved for
 * the same inputs. The base is the first picture of the output's `decode` that is
 * held, decodable and served by a `country` recipe (`pictureOrder`); a picture file
 * is read through the shelf at its own pixels, a page picture at its native pixels
 * (`regionPagePicture`). The inputs (`regionDecodeInputs`) are the saved file's name and
 * proof: one that equals them whole is used by any seat, with no pixel read, and a
 * GM seat with none decodes, uploads the result and takes the first valid file back
 * (two GM seats end on the same one). A decode made in this session is kept by its
 * inputs. The saved cells hold keyed areas unresolved; `region-terrain.mjs`
 * resolves them from the Judge's copy.
 *
 * It never throws. `decode` is null with `why`: `no-recipe` (no base, nothing
 * decoded, no file touched), `not-gm` (a decode is owed and this seat may not
 * save one), `nofile` (the picture file is not on this seat), `nopdf` (the page
 * picture's PDF is not), or `unread` (anything else). One line is logged.
 *
 * @param {object} o
 * @param {string} o.outputId the output's cookbook id
 * @param {object} o.row the output's cookbook row
 * @param {object} [io] the seat's side (`seat`); a harness hands its own
 * @returns {Promise<{decode: object|null, why: string|null, base?: object, picture?: object, stamp?: string}>} `base` is the assembly's taken decode (`assembleRegion`), `picture` the base's placement block (`hexFrame`'s), `decode` the saved shape
 */
export async function regionDecode({ outputId, row }, io = seat()) {
  const say = (text) => console.log(`${MODULE_ID} | region terrain ${outputId}: ${text}`);
  const fail = (why, detail = "") => {
    say(`no terrain (${why}${detail ? `: ${detail}` : ""})`);
    return { decode: null, why };
  };
  try {
    const scene = row.scene;
    const { shelf } = io;
    const rasterHeld = (source, file) => Boolean(shelf.entry(source, file)?.picture);
    const decodable = (id) => Boolean(servingRecipe(scene, id)) && (() => {
      const file = (scene.rasters ?? []).find((r) => r?.key === id);
      return !file || (shelf.held(file.source, file.file) && shelf.placement(file.source, file.file, file).decodes);
    })();
    const facts = (extra = {}) => outputFacts({ outputId, row, books: data.books, open: io.open, rasterHeld, decodable, ...extra });
    const first = facts();
    const id = first.assembled.order.base;
    if (!id) return fail("no-recipe");
    const recipe = servingRecipe(scene, id);
    const routes = (scene.routes ?? []).filter((item) => Array.isArray(item?.serves) && item.serves.includes(id));
    const file = (scene.rasters ?? []).find((r) => r?.key === id) ?? null;
    let picture;
    let source;
    if (file) {
      const placed = shelf.placement(file.source, file.file, file);
      picture = { grid: placed.grid, anchor: placed.anchor, crop: placed.crop };
      const entry = shelf.entry(file.source, file.file);
      source = { file: { key: shelf.inputKey(file.source, file.file, file), width: entry.width, height: entry.height } };
    } else {
      picture = first.inputs[id];
      source = { page: picture, pdf: io.pdf };
    }
    const stamp = regionDecodeInputs({ output: scene, base: id, recipe, source, routes });
    if (!stamp) return fail("unread", "no inputs");
    const taken = (saved) => {
      const base = facts({ decode: { ...saved, stamp: saved.inputs }, stamp }).assembled.base;
      return base ? { decode: saved, why: null, base, picture, stamp } : fail("unread", "the saved decode is not the base's");
    };
    const kept = decodedHere.get(stamp);
    if (kept) {
      say(`${id} read again this session (${kept.decode.cells.length} cells)`);
      return kept;
    }
    const stem = `${String(id).replaceAll(".", "-")}-decode-${hash36(stamp)}`;
    const held = await savedDecode(io, stem, stamp, id);
    let result = null;
    if (held.found) {
      result = taken(held.found);
      if (result.decode) say(`${id} read from a saved decode (${held.found.cells.length} cells)`);
    } else {
      if (!io.isGM()) return fail("not-gm");
      let image;
      if (file) {
        let pixels;
        try {
          pixels = await shelf.raster(file.source, file.file);
        } catch (error) {
          return fail(error?.kind === "nofile" ? "nofile" : "unread", String(error?.message ?? error));
        }
        image = grayOf({ width: pixels.width, height: pixels.height, data: pixels.rgba });
      } else {
        const doc = io.doc(bookOfCookbookId(id));
        if (!doc) return fail("nopdf");
        const made = await regionPagePicture(doc, picture);
        if (made.why) return fail(made.why);
        image = made.image;
      }
      const started = Date.now();
      const read = decodeHexMap(image, hexFrame({ output: scene, picture, image }), recipe, routes);
      const saved = savedOf(stamp, id, image, read);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      let where = "not saved";
      if (held.next <= MAX_DECODE_ATTEMPTS) {
        const path = await io.write(`${stem}-${held.next}.json`, JSON.stringify(saved)).catch(() => null);
        if (path) where = "saved";
      }
      const again = where === "saved" ? (await savedDecode(io, stem, stamp, id)).found : null;
      result = taken(again ?? saved);
      if (result.decode) say(`${id} decoded in ${seconds} s (${saved.cells.length} cells, ${where})`);
    }
    if (result?.decode) decodedHere.set(stamp, result);
    return result;
  } catch (error) {
    return fail("unread", String(error?.message ?? error));
  }
}

/**
 * A crop of a page as a picture, unturned, at the scale its size asks for (`cropScale`).
 * @param {object} doc
 * @param {number} pageNo
 * @param {{x0: number, y0: number, x1: number, y1: number}} crop
 * @returns {Promise<{blob: Blob, ext: string}|{reason: string}>}
 */
export async function pressCrop(doc, pageNo, crop) {
  const box = cropBox(crop);
  const scale = cropScale(crop);
  const cut = { w: Math.round(box.w * scale), h: Math.round(box.h * scale) };
  return (await extractPageMap(doc, pageNo, box, { scale, cut, width: cut.w, height: cut.h }, [1, 0, 0, 1, 0, 0])) ?? { reason: "render" };
}
