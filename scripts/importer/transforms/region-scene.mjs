/**
 * Stage 2 transform: a region's maps and the zones laid over them, from the
 * staging records the region press puts (`region-press.mjs`). It reads records
 * only: it opens no book, matches no word and guesses no figure.
 *
 * Two lists guard what it answers. `REGION_ENTRIES` names the rows of one
 * region, and `MAP_BOOKS` the books whose every map and zone it serves
 * (`servesMap`); an id on neither gets no answer from `pictureOf`, `figuresOf`
 * or `wallsOf`. A region's listed id is one of four routes (`regionRoute`): the
 * region's `output`, the one scene built from its pictures; a `picture` of it,
 * which is no scene of its own; a `zone` laid over it; and a `key`, a hint row
 * whose printed sentence the Judge's copy gives (`keyTextOf`). A map or zone of a
 * `MAP_BOOKS` book has no route: `regionRoute` answers null for it.
 *
 * The output is assembled here from plain rows (`outputFacts`, over
 * `assembleRegion`): which pictures are held, which of them shows, where its
 * texture sits in the scene rectangle (`texturePlacement`), and the pins its
 * places make (`regionPins`). Nothing here opens a book or a file; what is
 * open or held is passed in.
 *
 * A picture's record is `{field: "picture", value: <file path>}` and a storey's
 * `{field: "storey<n>"}`. A map's walls are one record, `{field: "walls", value:
 * <walls in page points>}`, put only where the press traced a wall. A zone's
 * records are the fields its `zone.fields` instructions read, one record each
 * (`target`, `every` and the rest); a figure with no record is 0, as an
 * unreadable one always was.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { toNum } from "../../lib/util.mjs";
import {
  zoneRegionData, ringToScene, coversCrop, offsetsInside, isRegionInput, isZoneRow, isLinkRow, inputPlacement, outputExtraction,
} from "../scene-binding.mjs";
import { assembleRegion } from "./hex-assembly.mjs";
import { placePairs } from "../place-pair.mjs";
import { regionSiteClaim } from "../poi-binding.mjs";

/**
 * The cookbook ids of a region's rows this transform names: the output, the
 * rows that are its pictures, and the zones laid over it.
 */
export const REGION_ENTRIES = Object.freeze([
  "ax1.regionMap", "ax3.regionMap", "ax1.zone3", "ax4.zone1", "ax5.zone1", "ax5.zone2", "ax6.zone1",
  "jj.region1Map", "jj.regionMap", "ax6.regionMap", "ax1.p76Map",
  "jj.terrainKey1", "jj.terrainKey2", "jj.terrainKey3", "jj.terrainKey4", "jj.terrainKey5", "jj.terrainKey6", "jj.terrainKey7", "jj.terrainKey8",
  "rr.terrainKey1", "rr.terrainKey2", "rr.terrainKey3", "rr.terrainKey4",
  "ax3.terrainKey1", "ax3.terrainKey2", "ax3.terrainKey3", "ax3.terrainKey4", "ax3.terrainKey5", "ax3.terrainKey6", "ax3.terrainKey7", "ax3.terrainKey8",
  "ax5.terrainKey1", "ax6.terrainKey1",
  "jj.routeKey1", "jj.routeKey2", "jj.routeKey3", "jj.routeKey4", "jj.routeKey5",
  "ax1.routeKey1", "ax1.routeKey2", "ax1.routeKey3", "ax1.routeKey4",
  "ax3.routeKey1", "ax3.routeKey2", "ax3.routeKey3", "ax3.routeKey4", "ax3.routeKey5",
  "ax6.routeKey1",
]);

/** The hint rows (`kind.terrainKey` and `kind.routeKey`) that say what a recipe's area or a route item is: read from the Judge's copy, never drawn. */
const KEYS = Object.freeze(REGION_ENTRIES.filter((id) => id.includes(".terrainKey") || id.includes(".routeKey")));

/** The pictures of the region's output: rows that stand in no scene of their own. */
const PICTURES = Object.freeze(["ax1.regionMap", "ax3.regionMap", "jj.regionMap", "ax6.regionMap", "ax1.p76Map"]);

/** The zones laid over the region's output. */
const ZONES = Object.freeze(["ax1.zone3", "ax4.zone1", "ax5.zone1", "ax5.zone2", "ax6.zone1"]);

/** The figures a zone's Region carries, each read as a number. */
const FIGURES = Object.freeze(["target", "targetNight", "every", "dungeonLevel", "dayThrows", "nightThrows", "travel"]);

/** The book id a row id opens with, or "" when it has no stop. */
const bookOfRow = (id) => {
  const at = typeof id === "string" ? id.indexOf(".") : -1;
  return at > 0 ? id.slice(0, at) : "";
};

/**
 * The books whose every map and zone this transform serves, each book an object
 * key. A map or zone of a book not listed, and not one of `REGION_ENTRIES`, gets
 * no answer from `pictureOf`, `figuresOf` or `wallsOf`.
 */
export const MAP_BOOKS = {
  ax1: true, ax2: true, ax3: true, ax4: true, ax5: true, ax6: true, cat: true, jj: true, le: true, oys: true,
};

/**
 * Whether a cookbook id is a map or zone of a book in `MAP_BOOKS`.
 * @param {string} id
 * @returns {boolean}
 */
export const servesMap = (id) => MAP_BOOKS[bookOfRow(id)] === true;

/** Whether this transform answers for an id: one of the region's rows, or a map or zone of a listed book. */
const named = (id) => REGION_ENTRIES.includes(id) || servesMap(id);

/**
 * How a cookbook id is served: `"output"` for the region's one scene,
 * `"picture"` for a row that is only a picture of it, `"zone"` for a zone laid
 * over it, `"key"` for a hint row that says what an area or a route is, null
 * for every other id.
 * @param {string} id
 * @returns {"output"|"picture"|"zone"|"key"|null}
 */
export function regionRoute(id) {
  if (!REGION_ENTRIES.includes(id)) return null;
  if (KEYS.includes(id)) return "key";
  if (ZONES.includes(id)) return "zone";
  return PICTURES.includes(id) ? "picture" : "output";
}

/** The records of one entry. */
const ofEntry = (records, id) => (records ?? []).filter((r) => r?.entry === id);

/**
 * The picture a press put for an entry: the path of its file, or null where
 * the id is not one this transform names (`REGION_ENTRIES`, or a map of a
 * `MAP_BOOKS` book) or no record says one.
 * @param {object[]} records the press's records
 * @param {string} id the map's cookbook id
 * @param {string} [field] `picture`, or `storey<n>` for a storey above the first
 * @returns {string|null}
 */
export function pictureOf(records, id, field = "picture") {
  if (!named(id)) return null;
  const record = ofEntry(records, id).find((r) => r.field === field);
  return typeof record?.value === "string" && record.value ? record.value : null;
}

/**
 * A map's walls, in page points, from the press's `walls` record: null where
 * the id is not one this transform names, the press put none (a trace that
 * failed or found no wall) or the record holds an empty list. The caller reads
 * null as a trace that failed and makes the map without walls.
 * @param {object[]} records the press's records
 * @param {string} id the map's cookbook id
 * @returns {object[]|null}
 */
export function wallsOf(records, id) {
  if (!named(id)) return null;
  const walls = ofEntry(records, id).find((r) => r.field === "walls")?.value;
  return Array.isArray(walls) && walls.length ? walls : null;
}

/**
 * A zone's printed figures from its records, each a number (0 where the record
 * is absent or is no number), or null where the id is not one this transform
 * names or the press put no record for it. A zone row with no `zone.fields` has
 * nothing to read, so it has no record and takes every figure as 0; the caller
 * tells a book that is not open from such a row.
 * @param {object[]} records the press's records
 * @param {string} id the zone's cookbook id
 * @param {{zone?: {fields?: object}}|null} [row] the zone's cookbook row
 * @returns {Record<string, number>|null}
 */
export function figuresOf(records, id, row = null) {
  if (!named(id)) return null;
  const mine = ofEntry(records, id);
  if (!mine.length && !(row && !Object.keys(row.zone?.fields ?? {}).length)) return null;
  return Object.fromEntries(FIGURES.map((f) => [f, toNum(mine.find((r) => r.field === f)?.value)]));
}

/**
 * The printed lines a hint row's box reads in the open book, from the press's
 * records of it, or null where the id is not a key this transform names or the
 * press put no text for it.
 * @param {object[]} records the press's records
 * @param {string} id the hint row's cookbook id
 * @returns {string|null}
 */
export function keyTextOf(records, id) {
  if (regionRoute(id) !== "key") return null;
  const record = ofEntry(records, id).find((r) => r.field === "text");
  return typeof record?.value === "string" && record.value ? record.value : null;
}

/**
 * One zone row's Region source over a map: the outline carried through the
 * map's frame, and on a gridded map snapped to the cells whose centres it
 * holds. Null where the id is not one this transform names, the press put no
 * figures, or a gridded map's picture holds no cell of the outline.
 *
 * @param {object} o
 * @param {string} o.id the zone's cookbook id
 * @param {string} o.bookShort the zone's book's short name, for the Region's name
 * @param {string} o.bookId the zone's book id, stamped on the Region
 * @param {object} o.row the zone's cookbook row
 * @param {object} o.extraction the extraction of the map the zone is laid over
 * @param {object[]} o.records the press's records of the zone
 * @param {object} o.placed the map's frame, carried to the picture's corner on the canvas
 * @param {{i: number, j: number, x: number, y: number}[]} o.cells the live grid's cells whose centres lie on the picture
 * @param {string} [o.tableUuid] the zone's list
 * @param {string} [o.placeUuid] the zone's place
 * @returns {object|null}
 */
export function regionZone({ id, bookShort, bookId, row, extraction, records, placed, cells, tableUuid = "", placeUuid = "" }) {
  const figures = figuresOf(records, id, row);
  if (!figures) return null;
  const zone = row.zone;
  const ring = ringToScene(zone.outline, placed);
  const whole = coversCrop(zone.outline, extraction.crop);
  // A zone over the whole picture holds every cell on it, the edge cells whose
  // centres a point-in-ring test leaves out included.
  const hexes = !cells.length ? [] : whole ? cells.map(({ i, j }) => ({ i, j })) : offsetsInside(ring, cells);
  if (cells.length && !hexes.length) return null;
  const n = Number(/(\d+)$/.exec(id)?.[1]) || 1;
  const name = game.i18n.format(`${LANG_PREFIX}.ui.sceneZone`, { n, book: bookShort });
  return zoneRegionData(zone, placed, {
    name, tableUuid, placeUuid, ...figures, cite: row.cite ?? "", hexes, book: bookId, id,
    // A delve's lists share one plane, so even a partial zone stays off the Judge's fill, which hides pins.
    whole: whole || extraction.travel === "delve",
  });
}

/**
 * Whether one of the output's pictures is held: a page picture when its book is
 * open, a picture file when the shelf holds it. A `rasters` key names a file
 * (`source` and `file`); any other id is a row of a book.
 * @param {string} id a picture's id
 * @param {object} o
 * @param {{key: string, source: string, file: string}[]} [o.rasters] the output's picture files
 * @param {(bookId: string) => boolean} o.bookHeld
 * @param {(source: string, file: string) => boolean} o.rasterHeld
 * @returns {boolean}
 */
export function pictureHeld(id, { rasters = [], bookHeld, rasterHeld }) {
  const file = rasters.find((r) => r?.key === id);
  return file ? Boolean(rasterHeld(file.source, file.file)) : Boolean(bookHeld(bookOfRow(id)));
}

/**
 * Where a picture sits in the scene rectangle, as a level's `textures`: the
 * picture's crop carried through its placement on the output (`inputPlacement`)
 * and the output's frame to scene pixels, then written as an anchor at the
 * rectangle's top-left, a scale of its size over the rectangle's, and an offset
 * from the rectangle's centre. Offsets are whole numbers, as the level field is.
 *
 * @param {object} o
 * @param {object} o.input the picture's scene block, or a picture file's entry
 * @param {{x: number, y: number, w: number, h: number}} o.crop the picture's own crop, in its own points or pixels
 * @param {object} o.output the output's scene block
 * @param {{width: number, height: number, toScene: (x: number, y: number) => number[]}} o.frame `sceneFrame` of the output at its scale
 * @returns {{fit: string, anchorX: number, anchorY: number, scaleX: number, scaleY: number, offsetX: number, offsetY: number}}
 */
export function texturePlacement({ input, crop, output, frame }) {
  const { toRef } = inputPlacement(input, output);
  const { x, y, w, h } = crop;
  const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map((c) => frame.toScene(...toRef(c)));
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return {
    fit: "fill", anchorX: 0, anchorY: 0,
    scaleX: (Math.max(...xs) - left) / frame.width, scaleY: (Math.max(...ys) - top) / frame.height,
    offsetX: Math.round(left - frame.width / 2), offsetY: Math.round(top - frame.height / 2),
  };
}

/**
 * Every registered input of an output, by row id: the scene blocks of the
 * books' rows that name it in `inputOf`, held or not.
 * @param {Iterable<[string, {scenes?: Record<string, object>}]>} books `[bookId, cookbook]` pairs
 * @param {string} outputId
 * @returns {Record<string, object>}
 */
export function regionInputs(books, outputId) {
  const out = {};
  for (const [, cb] of books) {
    for (const [id, row] of Object.entries(cb?.scenes ?? {})) if (isRegionInput(row?.scene) && row.scene.inputOf === outputId) out[id] = row.scene;
  }
  return out;
}

/**
 * Each loaded book's own rows on an output, as `assembleRegion` takes them.
 * A book's places and zones count only while it is open; a link is ids and
 * boxes, so a book's link rows count open or not. A place carries the point it
 * is drawn at on its own picture, its `meta.sameAs`, and the group of places it
 * stands in (`group`: the claim ids of every printing of the place, from the
 * pairs every loaded cookbook declares, `placePairs`) where it has one. The
 * group is read from every loaded cookbook, not the open ones, so it names the
 * same members whichever books are held.
 * @param {object} o
 * @param {Iterable<[string, {scenes?: object, entries?: object}]>} o.books
 * @param {string} o.outputId
 * @param {(bookId: string) => boolean} o.open
 * @returns {{book: string, places: object[], zones: object[], links: object[]}[]}
 */
export function regionContributions({ books, outputId, open }) {
  const inputs = regionInputs(books, outputId);
  const pairs = placePairs(books);
  const groupOf = (book, cb, id) => pairs.get(regionSiteClaim(book, cb.entries?.[id], id, cb.entries).claimId)?.group;
  const out = [];
  for (const [book, cb] of books) {
    const rows = Object.entries(cb?.scenes ?? {});
    const mine = open(book);
    const places = !mine ? [] : rows.flatMap(([id, row]) => (inputs[id] && inputs[id] === row.scene
      ? (row.scene.places ?? []).map((p) => {
          const group = groupOf(book, cb, p.id);
          return { id: p.id, picture: id, at: p.at, sameAs: cb.entries?.[p.id]?.meta?.sameAs, ...(group ? { group } : {}) };
        })
      : []));
    const zones = !mine ? [] : rows.filter(([, row]) => isZoneRow(row) && inputs[row.zone.scene]).map(([id, row]) => ({ ...row, id }));
    const links = rows.filter(([, row]) => isLinkRow(row) && row.link.ends.some((e) => inputs[e.scene])).map(([id, row]) => ({ ...row, id }));
    if (places.length || zones.length || links.length) out.push({ book, places, zones, links });
  }
  return out;
}

/**
 * One region output's facts for the books held: `assembleRegion` over every
 * loaded book's rows, with the pictures held as `pictureHeld` says. `base` stays
 * null unless a saved `decode` and the `stamp` of the inputs it must answer are
 * given; `decodable` narrows the pictures that may be the base to the ones given
 * (the held pictures when absent). `prior` is what a held scene already has.
 * @param {object} o
 * @param {string} o.outputId
 * @param {object} o.row the output's cookbook row
 * @param {Iterable<[string, object]>} o.books `[bookId, cookbook]` pairs
 * @param {(bookId: string) => boolean} o.open whether a book is open
 * @param {(source: string, file: string) => boolean} o.rasterHeld
 * @param {object|null} [o.prior]
 * @param {Iterable<string>|((id: string) => boolean)} [o.decodable] the pictures terrain may be read from
 * @param {object|null} [o.decode] the saved decode, as `assembleRegion` takes it
 * @param {string|null} [o.stamp] the current decode inputs (`regionDecodeInputs`) the decode's must equal
 * @returns {{scene: object, extraction: object, inputs: Record<string, object>, assembled: object}}
 */
export function outputFacts({ outputId, row, books, open, rasterHeld, prior = null, decodable, decode = null, stamp = null }) {
  const scene = row.scene;
  const inputs = regionInputs(books, outputId);
  const held = (id) => pictureHeld(id, { rasters: scene.rasters, bookHeld: open, rasterHeld });
  const assembled = assembleRegion({
    output: { id: outputId, scene }, held, decodable, decode, stamp, inputs, prior,
    contributions: regionContributions({ books, outputId, open }),
  });
  return { scene, extraction: outputExtraction(scene), inputs, assembled };
}

/**
 * The `country` item that serves a picture of an output: the recipe its terrain
 * is decoded with, or null when the scene states none or none names the picture.
 * @param {{country?: {serves?: string[]}[]}} scene the output's scene block
 * @param {string} id a picture's id
 * @returns {object|null}
 */
export function servingRecipe(scene, id) {
  const items = Array.isArray(scene?.country) ? scene.country : [];
  return items.find((item) => Array.isArray(item?.serves) && item.serves.includes(id)) ?? null;
}

/**
 * The pictures to press, in the order they are tried: the held pictures in
 * `show` order, each with the scene block it is placed by, its own crop and the
 * audience the register gives it. A
 * picture file is placed where the shelf puts it (`placementOf`: its found or
 * hand-set lattice registered to the register's entry) and its crop is the
 * whole picture at its own pixel size; one the shelf cannot place is left out.
 * A picture that does not decode is still queued: it is laid on the map where
 * it is placed.
 * @param {object} scene the output's scene block
 * @param {Record<string, object>} inputs `regionInputs`
 * @param {string[]} listed `assembled.order.listed`
 * @param {(source: string, file: string, entry: object) => ?{grid: ?object, anchor: ?object, crop: object}} placementOf the shelf's placement of a held file, given the register's raster entry; null where the file is not held
 * @returns {{id: string, input: object, crop: object, raster: {source: string, file: string}|null, audience?: string}[]} `audience` is the register's, `players` or `judge`
 */
export function pictureQueue(scene, inputs, listed, placementOf) {
  return listed.flatMap((id) => {
    const file = (scene.rasters ?? []).find((r) => r.key === id);
    if (file) {
      const placed = placementOf(file.source, file.file, file);
      return placed?.grid && placed.anchor ? [{ id, input: { grid: placed.grid, anchor: placed.anchor }, crop: placed.crop, raster: { source: file.source, file: file.file }, audience: file.audience }] : [];
    }
    return inputs[id] ? [{ id, input: inputs[id], crop: inputs[id].crop, raster: null, audience: inputs[id].audience }] : [];
  });
}

/**
 * The pictures a region map may be switched to, as a window lists them: every
 * queued picture in the queue's order (`show`), none dropped and none disabled,
 * whoever asks. The caller leaves in the queue the pictures this seat can offer.
 * A Judge's copy (`audience` is `judge`) is flagged so the window can warn; the
 * flag is read from the row, never from an id. The shown row is the one whose
 * path is the level's `background.src`; none is marked where that is another file.
 *
 * @param {{id: string, input: object, crop: object, raster: ?object, audience?: string}[]} queue `pictureQueue`
 * @param {object} o
 * @param {Record<string, string|null>} o.paths the path of each picture already on the server, by id; one with none is made when it is shown
 * @param {string|null} o.shown the level's `background.src` now
 * @returns {{item: object, id: string, judge: boolean, path: string|null, made: boolean, shown: boolean}[]} `made` is whether its picture is on the server
 */
export function switchChoices(queue, { paths = {}, shown = null } = {}) {
  return queue.map((item) => {
    const path = paths[item.id] || null;
    return { item, id: item.id, judge: item.audience === "judge", path, made: path !== null, shown: path !== null && path === shown };
  });
}

/** The fields of a level's `textures` a picture is placed by. */
const TEXTURE_FIELDS = Object.freeze(["fit", "anchorX", "anchorY", "scaleX", "scaleY", "offsetX", "offsetY"]);

/**
 * The update that shows another picture on a region map's level: its
 * background file and the seven fields that lay it in the scene rectangle
 * (`texturePlacement`), and nothing else, so no grid, token, Region or wall
 * field is written.
 *
 * @param {string} levelId the level's id
 * @param {string} path the picture's path
 * @param {object} textures `texturePlacement`
 * @returns {{_id: string, background: {src: string}, textures: Record<string, number|string>}}
 */
export function levelSwitch(levelId, path, textures) {
  return { _id: levelId, background: { src: path }, textures: Object.fromEntries(TEXTURE_FIELDS.map((key) => [key, textures[key]])) };
}

/**
 * The pins an output's places make: one per actor. A place may stand for
 * several ids (a pair a later book took over), so `actorFor` is asked each of
 * the place's ids in turn and the first answer is the place's actor; a place
 * with none makes no pin, and a place whose actor already has a pin makes
 * none.
 * @param {{ids: string[], at: number[]}[]} places `assembled.places`
 * @param {(placeId: string) => {claim: string, actor: object}|null} actorFor
 * @returns {{id: string, claim: string, actor: object, at: number[]}[]} `claim` is the id the actor was found under; `at` is in the output's page points
 */
export function regionPins(places, actorFor) {
  const seen = new Set();
  const pins = [];
  for (const place of places) {
    let found = null;
    for (const id of place.ids) {
      found = actorFor(id);
      if (found) break;
    }
    if (!found || seen.has(found.actor)) continue;
    seen.add(found.actor);
    pins.push({ id: place.ids[0], claim: found.claim, actor: found.actor, at: place.at });
  }
  return pins;
}

/**
 * The region place a region output's scene is the map of: the first held
 * carrier of `show` whose region place `hasPlace` reports, else the output's
 * own book's.
 * @param {object} scene the output's scene block
 * @param {string} outputBook the output row's book
 * @param {string[]} carriers the books that carry a picture of it
 * @param {(book: string) => string} placeOf a book's region place id
 * @param {(placeId: string) => boolean} hasPlace
 * @returns {string}
 */
export function regionLinkPlace(scene, outputBook, carriers, placeOf, hasPlace) {
  for (const id of scene.show) {
    const book = bookOfRow(id);
    if (carriers.includes(book) && hasPlace(placeOf(book))) return placeOf(book);
  }
  return placeOf(outputBook);
}
