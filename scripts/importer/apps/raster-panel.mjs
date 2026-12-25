/* global game */
/**
 * The map files band of Manage imports → Books: each source of picture files
 * (`RASTERS`) as a row with its state, a line per copy (the Judge's, the
 * players'), and the controls that hold a file as that copy and set where it
 * lies (Placement…, `raster-placement.mjs`). Each copy's line
 * has its own picker and is its own drop target: the Judge says which copy a
 * file is, since nothing in a picture names it. A held copy is put on the
 * server with its own Add to server, and the band's Scan the folder takes back
 * each copy not held from the server (`SERVER_DIR`), found by the name the
 * module gives a staged file. Any picture the browser reads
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
import { makeLoc } from "../../lib/util.mjs";
import { BOOKS, RASTERS } from "../books.mjs";
import { regionCarriers, regionOutputs, regionRasterEntry } from "../scene-binding.mjs";
import { data as cookbook } from "../importing/state.mjs";
import { openRegionBook } from "../region-press.mjs";
import { refusalKey } from "../tiff-raster.mjs";
import { PictureRefusal, RasterError, worldRasterShelf } from "../raster-shelf.mjs";
import { SERVER_DIR } from "../world-write.mjs";
import { notifyFault } from "../../lib/notify.mjs";
import { openPlacementDialog } from "./raster-placement.mjs";
import { notice } from "../notice.mjs";

const TEXT_PREFIX = `${LANG_PREFIX}.rasters`;
const loc = makeLoc(TEXT_PREFIX);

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
    if (output.sources.every((source) => !Object.hasOwn(RASTERS, source))) continue;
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
  if (Object.keys(RASTERS).every((source) => !held.heldFiles(source).length)) return "";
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
 * @returns {{canAdd: boolean, carriers: string, rows: object[], results: object[], scanTip: string}|null}
 */
export function rastersContext({ held = worldRasterShelf(), carriers = carrierBooks(), isOpen = openRegionBook, books = cookbook.books } = {}) {
  if (Object.keys(RASTERS).some((source) => held.unseen(source))) return null;
  const isGM = Boolean(game.user?.isGM);
  return {
    canAdd: isGM,
    carriers: carrierLine({ held, carriers, isOpen }),
    results: isGM ? results : [],
    rows: Object.entries(RASTERS).map(([source, entry]) => {
      const files = Object.keys(entry.files).map((file) => {
        const isHeld = held.held(source, file);
        const state = progress.get(`${source}.${file}`) ?? (isHeld ? "held" : "none");
        const copy = loc(`file.${file}`);
        const path = isHeld ? held.entry(source, file).path : null;
        const again = !held.hasFile(source, file);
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
          onServer: Boolean(path),
          serverTip: path ? loc("serverTip", { path }) : "",
          canStage: isGM && isHeld && !path,
          stageAgain: again,
          stageLabel: loc("stageLabel", { copy }),
          stageTip: loc(again ? "stageAgainTip" : "stageTip", { copy }),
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
    scanTip: loc("scanTip", { dir: SERVER_DIR, judge: `${Object.keys(RASTERS)[0]}-judge`, players: `${Object.keys(RASTERS)[0]}-players` }),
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

/**
 * Add to server on one copy: put its file on the server and record where it is.
 * Where this session has no File of the copy (the page was reloaded, or another
 * seat replaced it), the copy's own pick comes first and `files` is what was
 * picked: it is held again as a new hold, with a hand placement kept where the
 * picture's size is the same, and then put on the server. A seat that may not
 * upload files is told so and nothing is read.
 *
 * @param {string} source
 * @param {string} file the copy
 * @param {{files?: File[]|null, update?: () => void}} [o] `files` the pick that held the copy again; `update` redraws the band as the copy's state changes
 */
export async function stageRaster(source, file, { files = null, update } = {}) {
  results = [];
  if (!Object.hasOwn(RASTERS[source]?.files ?? {}, file)) return;
  if (!game.user?.can("FILES_UPLOAD")) return void line("danger", loc("result.noServer"));
  const key = `${source}.${file}`;
  const shelf = worldRasterShelf();
  const copy = loc(`file.${file}`);
  const name = files?.[0]?.name ?? "";
  try {
    if (files) {
      if (files.length !== 1) return void line("danger", loc("result.dropOne"));
      const expected = regionRasterEntry(cookbook.books, source, file);
      progress.set(key, "reading");
      update?.();
      await shelf.add(source, file, files[0], expected, { again: true });
      const placed = shelf.placement(source, file, expected);
      if (placed.state === "unaligned") heldLine(file, placed);
    }
    progress.set(key, "uploading");
    update?.();
    await shelf.stage(source, file);
    line("ok", loc("result.staged", { copy }));
  } catch (error) {
    // A copy another seat replaced or removed since this window drew its button is the Judge's to pick again, not a fault.
    if (error instanceof PictureRefusal) line("danger", refusalLine(name, error));
    else if (error instanceof RasterError && (error.kind === "nofile" || error.kind === "notheld")) line("warn", loc("stageAgainTip", { copy }));
    else {
      notifyFault("error", notice("failedMapFile", { file: key, error: error?.message ?? error }));
      line("danger", loc("result.stageFailed", { copy, error: error?.message ?? error }));
    }
  } finally {
    progress.delete(key);
  }
}

/** One copy of a source taken back from the server: the newest of what the folder lists, and the older files tried when a newer one does not read. */
async function takeCopy(shelf, source, file, listed) {
  const copy = loc(`file.${file}`);
  const expected = regionRasterEntry(cookbook.books, source, file);
  for (const [i, found] of listed.entries()) {
    try {
      await shelf.take(source, file, found, expected);
    } catch (error) {
      if (error instanceof PictureRefusal) line("danger", refusalLine(found.name, error));
      else {
        notifyFault("error", notice("failedMapFile", { file: `${source}.${file}`, error: error?.message ?? error }));
        line("danger", loc("result.failed", { name: found.name, error: error?.message ?? error }));
      }
      continue;
    }
    line("ok", loc(i === 0 && listed.length > 1 ? "result.takenNewest" : "result.taken", { copy, name: found.name, count: listed.length }));
    const placed = shelf.placement(source, file, expected);
    if (placed.state === "unaligned") heldLine(file, placed);
    return;
  }
}

/**
 * Scan the folder: for each source, a copy whose staged file the folder no
 * longer lists is told so and its staged path forgotten, and a copy not held is
 * taken from the newest file of its name, the next newest being tried when one
 * does not read. A copy already held is left alone and said so. A seat that may
 * not upload files is told so and nothing is read.
 *
 * @param {{update?: () => void}} [o] `update` redraws the band as a copy's state changes
 */
export async function scanRasters({ update } = {}) {
  results = [];
  if (!game.user?.can("FILES_UPLOAD")) return void line("danger", loc("result.noServer"));
  const shelf = worldRasterShelf();
  for (const source of Object.keys(RASTERS)) {
    const staged = await shelf.staged(source);
    if (!staged) {
      line("warn", loc("result.noDir", { dir: SERVER_DIR }));
      return;
    }
    for (const file of Object.keys(RASTERS[source].files)) {
      const key = `${source}.${file}`;
      const copy = loc(`file.${file}`);
      const listed = staged.copies[file] ?? [];
      if (staged.gone.includes(file)) {
        await shelf.unstage(source, file);
        line("warn", loc("result.gone", { copy }));
      } else if (shelf.held(source, file)) line("soft", loc("result.scanHeld", { copy }));
      else if (!listed.length) line("soft", loc("result.scanNone", { copy, dir: SERVER_DIR }));
      else {
        progress.set(key, "reading");
        update?.();
        try {
          await takeCopy(shelf, source, file, listed);
        } finally {
          progress.delete(key);
        }
      }
    }
  }
}

/** Forget a source's files in this world; its pictures and any staged files stay. */
export async function removeRasters(source) {
  results = [];
  if (!Object.hasOwn(RASTERS, source)) return;
  const shelf = worldRasterShelf();
  const staged = shelf.heldFiles(source).some((file) => shelf.entry(source, file)?.path);
  await shelf.remove(source);
  line("soft", loc(staged ? "result.removedStaged" : "result.removed"));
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
