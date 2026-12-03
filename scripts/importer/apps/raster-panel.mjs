/* global game */
/**
 * The map files band of Manage imports → Books: each source of picture files
 * (`RASTERS`) as a row with its state, a line per copy (the Judge's, the
 * players'), and the controls that hold a file as that copy and set where it
 * lies (Placement…, `raster-placement.mjs`). Each copy's line
 * has its own picker and is its own drop target: the Judge says which copy a
 * file is, since nothing in a picture names it. Any picture the browser reads
 * is held (`raster-shelf.mjs`), laid on the region map by the hex grid found in
 * it; a copy whose grid is not where its size puts it is tagged Not aligned, is
 * placed at a guess and is not read for terrain until a placement is set. A seat
 * that is not a GM sees the rows, states and tags, no controls, where it may
 * read every source's record; a seat that may not (a player, under the record's
 * default ownership) sees no band, since it cannot tell a held file from one
 * not held. Every seat that sees the band reads the one line that names the
 * books the region map needs, while files are held and none of those books is
 * open.
 *
 * The file name a Judge picked is shown in a result line and is never stored.
 * The band holds nothing of its own beyond this session's progress and result
 * lines: the states are the shelf's.
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { BOOKS, RASTERS } from "../books.mjs";
import { regionCarriers, regionOutputs, regionRasterEntry } from "../scene-binding.mjs";
import { data as cookbook } from "../importing/state.mjs";
import { openRegionBook } from "../region-press.mjs";
import { refusalKey } from "../tiff-raster.mjs";
import { PictureRefusal, RasterError, worldRasterShelf } from "../raster-shelf.mjs";
import { openPlacementDialog } from "./raster-placement.mjs";

const loc = (key, data) => (data ? game.i18n.format(`${LANG_PREFIX}.rasters.${key}`, data) : game.i18n.localize(`${LANG_PREFIX}.rasters.${key}`));

/** What each file is doing now, by `<source>.<file>`: `reading` or `uploading`. */
const progress = new Map();

/** The result lines of the last pick, drop or press, until the next one. */
let results = [];

/** The chip class of each state, the Books tab's own tag styles. */
const CHIP = Object.freeze({
  none: "acks-tag--ghost",
  held: "acks-tag--solid",
  some: "",
  reading: "",
  uploading: "",
});

/** The placement tag's classes: the design system has no warn tag, so a copy that is not aligned wears the band's own. */
const PLACE_CHIP = Object.freeze({
  found: "acks-tag--ghost",
  hand: "acks-tag--ghost",
  unaligned: "acks-extras-importer-raster-chip--warn",
});

/** A figure as this client's language groups it. */
const figure = (n) => Number(n).toLocaleString(game.i18n?.lang);

/** A clause made a sentence: capital first, full stop last. */
const sentence = (clause) => `${clause.charAt(0).toUpperCase()}${clause.slice(1)}.`;

/** The result lines of one kind, as the template draws them: `tone` is `ok`, `soft`, `danger` or `warn`. */
const line = (tone, text) => results.push({ tone, text });

/**
 * The books that give the held files a picture to lay them on: every book with
 * an input of a region output laid from one of `RASTERS`' sources, in the
 * registry's order. Empty until the cookbook has loaded.
 *
 * @param {Iterable<[string, object]>} [books] the loaded cookbook files by book id
 * @returns {string[]} book ids
 */
export function carrierBooks(books = cookbook.books) {
  const scenes = [...books].map(([id, cb]) => [id, cb?.scenes]);
  const carriers = new Set();
  for (const output of regionOutputs(scenes)) {
    if (!output.sources.some((source) => Object.hasOwn(RASTERS, source))) continue;
    for (const id of regionCarriers(scenes, output.id)) carriers.add(id);
  }
  return Object.keys(BOOKS).filter((id) => carriers.has(id));
}

/**
 * The band's one line about the books the region map needs: set while at least
 * one map file is held and none of the carrier books is open on this seat
 * (`isOpen`, the Books tab's own Open group), else "".
 *
 * @param {{held: import("../raster-shelf.mjs").RasterShelf, carriers: string[], isOpen: (book: string) => boolean}} o
 * @returns {string}
 */
export function carrierLine({ held, carriers, isOpen }) {
  if (!carriers.length || carriers.some(isOpen)) return "";
  if (!Object.keys(RASTERS).some((source) => held.heldFiles(source).length)) return "";
  const names = carriers.map((id) => BOOKS[id].short ?? id);
  const last = names.pop();
  const books = names.length ? loc("carriersOr", { rest: names.join(loc("carriersSep")), last }) : last;
  return loc("carriers", { books });
}

/** Why a copy is not aligned, as a clause: what was found in it and where it is placed instead. */
const whyClause = (why) => loc(`unaligned.${why}`);

/**
 * The placement tag of a held copy: Aligned, Placed by hand, or Not aligned
 * with its reason as the tooltip (the Judge's copy adds that its terrain is not
 * read until a placement is set). Null where the copy is not held or the
 * cookbook has not loaded, so the register's entry to place it by is not there.
 *
 * @param {import("../raster-shelf.mjs").RasterShelf} held
 * @param {string} source
 * @param {string} file
 * @param {object|null} expected the register's raster entry of the file (`regionRasterEntry`)
 * @returns {{text: string, chip: string, tip: string}|null}
 */
function placeTag(held, source, file, expected) {
  if (!expected || !held.held(source, file)) return null;
  const placed = held.placement(source, file, expected);
  const tip = placed.state === "unaligned" ? [sentence(whyClause(placed.why)), ...(file === "judge" ? [loc("terrainWaitsTip")] : [])].join(" ") : "";
  return { text: loc(`place.${placed.state}`), chip: PLACE_CHIP[placed.state], tip };
}

/**
 * What the template draws: a row per source, its copies' lines and, for a GM
 * seat, the controls, the note and the last result lines. `carriers` is the
 * band's line about the books the region map needs, "" when it does not apply.
 * Null, and no band, where a source's record is one this seat may not read.
 *
 * @param {object} [o]
 * @param {import("../raster-shelf.mjs").RasterShelf} [o.held] the shelf
 * @param {string[]} [o.carriers] the carrier books (`carrierBooks`)
 * @param {(book: string) => boolean} [o.isOpen] whether a book is open on this seat
 * @param {Iterable<[string, object]>} [o.books] the loaded cookbook files, which hold the register's entries the copies are placed by
 * @returns {{canAdd: boolean, carriers: string, rows: object[], results: object[]}|null}
 */
export function rastersContext({ held = worldRasterShelf(), carriers = carrierBooks(), isOpen = openRegionBook, books = cookbook.books } = {}) {
  if (Object.keys(RASTERS).some((source) => held.unseen(source))) return null;
  const isGM = !!game.user?.isGM;
  return {
    canAdd: isGM,
    carriers: carrierLine({ held, carriers, isOpen }),
    results: isGM ? results : [],
    rows: Object.entries(RASTERS).map(([source, entry]) => {
      const files = Object.keys(entry.files).map((file) => {
        const isHeld = held.held(source, file);
        const state = progress.get(`${source}.${file}`) ?? (isHeld ? "held" : "none");
        const copy = loc(`file.${file}`);
        return {
          file,
          label: copy,
          tip: loc(`fileTip.${file}`),
          state: loc(`state.${state}`),
          chip: CHIP[state],
          place: placeTag(held, source, file, regionRasterEntry(books, source, file)),
          canPick: isGM,
          canChoose: isGM && !isHeld,
          canReplace: isGM && isHeld,
          canPlace: isGM && isHeld,
          chooseTip: loc("chooseTip", { copy }),
          replaceTip: loc("replaceTip", { copy }),
          placementTip: loc("placementTip"),
        };
      });
      const count = held.heldFiles(source).length;
      const total = files.length;
      const state = count === 0 ? "none" : count === total ? "held" : "some";
      return {
        source,
        label: game.i18n.localize(entry.labelKey),
        tip: loc("sourceTip"),
        fromLine: entry.from ? loc("from", { where: entry.from }) : "",
        state: state === "some" ? loc("state.some", { held: count, total }) : loc(`state.${state}`),
        chip: CHIP[state],
        chipTip: state === "some" ? loc("stateTip.some", { held: count, total }) : "",
        files,
        hasFiles: isGM && count > 0,
      };
    }),
  };
}

/** The result line of a file the shelf refused, in the words of why. */
function refusalLine(name, error) {
  if (error.kind === "unread") return loc("result.unread", { name, why: game.i18n.localize(refusalKey(error.reason)) });
  if (error.kind === "alpha") return loc("result.alpha", { name });
  if (error.kind === "tooLarge") return loc("result.tooLarge", { name, w: figure(error.width), h: figure(error.height) });
  return loc("result.notPicture", { name });
}

/** The line a hold reports: held and aligned, or held and not, with what the copy then waits for. */
function heldLine(file, placed) {
  const copy = loc(`file.${file}`);
  const aligned = placed.state !== "unaligned";
  const parts = [aligned ? loc("result.heldAligned", { copy }) : loc("result.heldUnaligned", { copy, why: whyClause(placed.why) })];
  if (!aligned && file === "judge") parts.push(loc("result.terrainWaits"));
  if (file === "players") parts.push(loc("result.playersSee"));
  line(aligned ? "ok" : "warn", parts.join(" "));
}

/**
 * Hold the file a Judge picked or dropped as one copy of a source, and say what
 * became of it: held and aligned, held and not aligned, or refused and why. The
 * copy's chip reads Reading… while the picture is made. A seat that may not
 * upload files is told so and nothing is read. More than one file is not held:
 * each copy takes its own.
 *
 * @param {string} source
 * @param {string} file the copy, one of the source's files
 * @param {File[]} files what was picked or dropped on the copy's line
 * @param {{update?: () => void}} [o] `update` redraws the band as the copy's state changes
 */
export async function holdRasterFiles(source, file, files, { update } = {}) {
  results = [];
  if (!Object.hasOwn(RASTERS[source]?.files ?? {}, file)) return;
  if (files.length !== 1) return void line("danger", loc("result.dropOne"));
  if (!game.user?.can("FILES_UPLOAD")) return void line("danger", loc("result.noUpload"));
  const [upload] = files;
  const key = `${source}.${file}`;
  const shelf = worldRasterShelf();
  const expected = regionRasterEntry(cookbook.books, source, file);
  progress.set(key, "reading");
  update?.();
  try {
    await shelf.add(source, file, upload, expected);
    heldLine(file, shelf.placement(source, file, expected));
  } catch (error) {
    if (error instanceof PictureRefusal) line("danger", refusalLine(upload.name, error));
    else {
      console.error(`${MODULE_ID} | map files: ${key}`, error);
      line("danger", loc("result.failed", { name: upload.name, error: error?.message ?? error }));
    }
  } finally {
    progress.delete(key);
  }
}

/** Put every held file of a source on the server, each with its chip on Uploading… while it goes. */
async function stageHeld(source, update) {
  const held = worldRasterShelf();
  for (const file of held.heldFiles(source)) {
    const key = `${source}.${file}`;
    const copy = loc(`file.${file}`);
    progress.set(key, "uploading");
    update?.();
    try {
      await held.stage(source, file);
      line("ok", loc("result.staged", { copy }));
    } catch (error) {
      console.error(`${MODULE_ID} | map files: ${key}`, error);
      line("danger", loc(error instanceof RasterError && error.kind === "nofile" ? "result.stageNoFile" : "result.stageFailed", { copy, error: error?.message ?? error }));
    } finally {
      progress.delete(key);
    }
  }
}

/**
 * Add to server: copy a source's held files to the server, so another GM seat
 * reads them without a pick. A held file this seat has no File for and that is
 * not staged already reports that it must be held again with Replace….
 *
 * @param {string} source
 * @param {{update?: () => void}} [o]
 */
export async function stageRasters(source, { update } = {}) {
  if (!Object.hasOwn(RASTERS, source)) return;
  results = [];
  await stageHeld(source, update);
}

/** Forget a source's files in this world; its pictures and any staged files stay. */
export async function removeRasters(source) {
  results = [];
  if (!Object.hasOwn(RASTERS, source)) return;
  await worldRasterShelf().remove(source);
  line("soft", loc("result.removed"));
}

/**
 * The Placement… control of a held copy: opens its dialog (`raster-placement.mjs`)
 * on the placement in use, and redraws the band once a placement is saved or
 * cleared or a write fails. A copy that is not held, or a seat that is not a
 * GM's, opens nothing. Where the register's entry to place the copy by is not
 * there (the cookbook has not loaded), the band says so and no dialog opens.
 *
 * @param {string} source
 * @param {string} file the copy, one of the source's files
 * @param {{update?: () => void}} [o] `update` redraws the band
 */
export async function openPlacement(source, file, { update } = {}) {
  results = [];
  const shelf = worldRasterShelf();
  if (!game.user?.isGM || !Object.hasOwn(RASTERS[source]?.files ?? {}, file) || !shelf.held(source, file)) return;
  const expected = regionRasterEntry(cookbook.books, source, file);
  const copy = loc(`file.${file}`);
  if (!expected?.anchor?.on) {
    line("danger", loc("result.placementNoRegister", { copy }));
    return update?.();
  }
  let failed = false;
  const done = await openPlacementDialog({
    shelf,
    source,
    file,
    expected,
    copy,
    fail: (error) => {
      failed = true;
      line("danger", loc("result.placementFailed", { copy, error: error?.message ?? error }));
    },
  });
  if (done || failed) update?.();
}
