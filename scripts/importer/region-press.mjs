/* global game */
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
 * `<id>-<pictureKey>` in the art directory, the name `uploadSceneMap` gives it,
 * so a file made by either is the other's cache. A zone's figures are the
 * values its `zone.fields` instructions read, run through the executor as the
 * one entry of a view of the zone's own book. A picture file a world holds
 * (`worldRasterShelf`) is pressed too: its picture is the file's own pixels, and
 * `regionRasterPlacement` and `regionRasterDecodes` say where it lies on the
 * region map and whether its terrain may be read. `pressOutputItem` presses one
 * picture of a region's output and, with `pictureOf` and `texturePlacement` from
 * that transform, hands back its path and where it lies in the scene rectangle;
 * `pressedRegionPicture` only finds a page picture already on the server.
 */
import { ctx, data, bookOfCookbookId } from "./importing/state.mjs";
import { executeEntry, isPixelMiss } from "./executor.mjs";
import { pageArtPlacements, extractPageMap } from "./extract.mjs";
import { placementMatches, sceneFrame, turnMatrix, pictureKey, regionRasterEntry, inputPlacement } from "./scene-binding.mjs";
import { worldRasterShelf } from "./raster-shelf.mjs";
import { pictureOf, texturePlacement } from "./transforms/region-scene.mjs";

/** The world data directory a map's picture is uploaded into; art must render on every client's canvas. */
const ART_DIR = "acks-extras-art";

/** A file smaller than this is a corrupt or aborted upload, not a picture. */
const MIN_PICTURE_BYTES = 1024;

const filePicker = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;

/**
 * Whether a book is open on this seat: the press can read it.
 * @param {string} bookId
 * @returns {boolean}
 */
export const openRegionBook = (bookId) => ctx.sessionDocs.has(bookId);

/**
 * Whether this world holds a picture file and has made its picture.
 * @param {string} source the registered source
 * @param {string} file one of its files
 * @returns {boolean}
 */
export const regionRasterHeld = (source, file) => !!worldRasterShelf().entry(source, file)?.picture;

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
  const head = await fetch(path, { method: "HEAD" }).catch(() => null);
  return head?.ok && parseInt(head.headers?.get("content-length") ?? "0", 10) >= MIN_PICTURE_BYTES ? path : null;
}

/** The name, without its extension, a map's picture is held and uploaded under: its id and the key of the extraction it is cut by. */
const pictureStem = (id, extraction) => `${String(id).replaceAll(".", "-")}-${pictureKey(extraction)}`;

/**
 * The path of a map's picture already on the server, made by the press or by
 * `uploadSceneMap`, or null where none is there or the file is too small to be
 * a picture. It works on any seat (`heldPicture`); it opens no book and makes
 * nothing.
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

/** A map's picture: the file already held, else the page cut at the extraction's frame and uploaded. Null when it cannot be made. */
async function pictureFile(doc, id, extraction, pixelsPerPoint) {
  const held = await pressedRegionPicture(id, extraction);
  if (held) return held;
  const FP = filePicker();
  const frame = sceneFrame(extraction, { pixelsPerPoint });
  const stem = pictureStem(id, extraction);
  const art = await extractPageMap(doc, extraction.page, extraction.crop, frame, turnMatrix(frame));
  if (!art) return null;
  // Core refuses a directory that exists, which is the usual case.
  await FP.createDirectory("data", ART_DIR).catch(() => null);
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
 * @returns {Promise<{source: string, entry: string, field: string, value: string, in: object}[]>}
 */
export async function pressRegionPicture({ bookId, id, extraction, pixelsPerPoint, field = "picture" }) {
  const doc = ctx.sessionDocs.get(bookId).doc;
  const placements = await pageArtPlacements(doc, extraction.page).catch((err) => {
    // A page this seat cannot read for want of the PDF is no page that failed to match.
    if (isPixelMiss(err)) throw err;
    return [];
  });
  if (!placementMatches(placements, extraction.placement)) throw new Error(`map ${id}: the page does not match its extraction`);
  const value = await pictureFile(doc, id, extraction, pixelsPerPoint);
  if (!value) throw new Error(`map ${id}: its picture could not be made`);
  return [{ source: bookId, entry: id, field, value, in: { page: extraction.page, crop: extraction.crop } }];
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
 * @returns {Promise<{id: string, path: string, textures: object}>} `textures` is where it lies in the scene rectangle (`texturePlacement`)
 */
export async function pressOutputItem({ outputId, item, scene, frame, pixelsPerPoint }) {
  let path;
  if (item.raster) path = pictureOf(await pressRegionRaster({ id: outputId, ...item.raster }), outputId);
  else {
    const { sx, sy } = inputPlacement(item.input, scene);
    path = pictureOf(await pressRegionPicture({
      bookId: bookOfCookbookId(item.id), id: item.id, extraction: item.input, pixelsPerPoint: pixelsPerPoint * Math.sqrt(sx * sy),
    }), item.id);
  }
  if (!path) throw new Error(`map ${item.id}: its picture could not be made`);
  return { id: item.id, path, textures: texturePlacement({ input: item.input, crop: item.crop, output: scene, frame }) };
}
