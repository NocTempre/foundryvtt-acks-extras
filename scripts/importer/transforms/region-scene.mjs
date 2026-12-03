/**
 * Stage 2 transform: a region's maps and the zones laid over them, from the
 * staging records the region press puts (`region-press.mjs`). It reads records
 * only: it opens no book, matches no word and guesses no figure.
 *
 * `REGION_ENTRIES` is the guard. An id it does not list gets no answer, so the
 * readers that still serve every other map and zone are never mistaken for it.
 * A listed id is one of two routes: `build`, which this transform answers, and
 * `wait`, a row of the region's output that nothing builds yet.
 *
 * A picture's record is `{field: "picture", value: <file path>}` and a storey's
 * `{field: "storey<n>"}`. A zone's records are the fields its `zone.fields`
 * instructions read, one record each (`target`, `every` and the rest); a figure
 * with no record is 0, as an unreadable one always was.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { zoneRegionData, ringToScene, coversCrop, offsetsInside } from "../scene-binding.mjs";

/**
 * The cookbook ids of a region's maps and zones this transform names: the two
 * maps that stand as their own, the zones laid over them, and the rows that
 * are the region output's pictures.
 */
export const REGION_ENTRIES = Object.freeze([
  "ax1.regionMap", "ax3.regionMap", "ax1.zone3", "ax4.zone1", "ax5.zone1", "ax5.zone2", "ax6.zone1",
  "jj.region1Map", "jj.regionMap", "ax6.regionMap", "ax1.p76Map",
]);

/** The entries of `REGION_ENTRIES` a press feeds today: a map built as its own, and a zone laid over one. */
const BUILT = Object.freeze([
  "ax1.regionMap", "ax3.regionMap", "ax1.zone3", "ax4.zone1", "ax5.zone1", "ax5.zone2", "ax6.zone1",
]);

/** The figures a zone's Region carries, each read as a number. */
const FIGURES = Object.freeze(["target", "targetNight", "every", "dungeonLevel", "dayThrows", "nightThrows", "travel"]);

/**
 * How a cookbook id is served: `"build"` when this transform builds it from
 * records, `"wait"` when it is a region row no step builds yet, null for every
 * other id.
 * @param {string} id
 * @returns {"build"|"wait"|null}
 */
export function regionRoute(id) {
  if (!REGION_ENTRIES.includes(id)) return null;
  return BUILT.includes(id) ? "build" : "wait";
}

/** The records of one entry. */
const ofEntry = (records, id) => (records ?? []).filter((r) => r?.entry === id);

/**
 * The picture a press put for an entry: the path of its file, or null where
 * the id is not one this transform names or no record says one.
 * @param {object[]} records the press's records
 * @param {string} id the map's cookbook id
 * @param {string} [field] `picture`, or `storey<n>` for a storey above the first
 * @returns {string|null}
 */
export function pictureOf(records, id, field = "picture") {
  if (!REGION_ENTRIES.includes(id)) return null;
  const record = ofEntry(records, id).find((r) => r.field === field);
  return typeof record?.value === "string" && record.value ? record.value : null;
}

/**
 * A zone's printed figures from its records, each a number (0 where the record
 * is absent or is no number), or null where the id is not one this transform
 * names or the press put no record for it.
 * @param {object[]} records the press's records
 * @param {string} id the zone's cookbook id
 * @returns {Record<string, number>|null}
 */
export function figuresOf(records, id) {
  if (!REGION_ENTRIES.includes(id)) return null;
  const mine = ofEntry(records, id);
  if (!mine.length) return null;
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return Object.fromEntries(FIGURES.map((f) => [f, num(mine.find((r) => r.field === f)?.value)]));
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
  const figures = figuresOf(records, id);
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
