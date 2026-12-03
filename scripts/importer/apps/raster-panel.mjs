/* global game, foundry */
/**
 * The map files band of Manage imports → Books: each source of picture files
 * (`RASTERS`) as a row with its state, a line per file, and the controls that
 * hold files. One pick or drop takes every file at once; each is read, matched
 * to its place by its size and pixel size (never its name) and held. A file with
 * the right pixel size and storage but another byte size is not refused: the
 * Judge may hold it by choice, as either copy, and the record marks it. A seat
 * that is not a GM sees the rows and their states, no controls, where it may
 * read every source's record; a seat that may not (a player, under the record's
 * default ownership) sees no band, since it cannot tell a held file from one
 * not held. Every seat that sees the band reads the one line that names the
 * books the region map needs, while files are held and none of those books is
 * open.
 *
 * The file name a Judge picked is shown in a result line and is never stored.
 * The band holds nothing of its own beyond this session's progress and result
 * lines: the states are the shelf's (`raster-shelf.mjs`).
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { BOOKS, RASTERS } from "../books.mjs";
import { regionCarriers, regionOutputs } from "../scene-binding.mjs";
import { data as cookbook } from "../importing/state.mjs";
import { openRegionBook } from "../region-press.mjs";
import { refusalKey } from "../tiff-raster.mjs";
import { RasterError, judgeTiff, worldRasterShelf } from "../raster-shelf.mjs";

const loc = (key, data) => (data ? game.i18n.format(`${LANG_PREFIX}.rasters.${key}`, data) : game.i18n.localize(`${LANG_PREFIX}.rasters.${key}`));

/** The shelf of this world, made on first use: it keeps this session's picked Files. */
let shelf = null;
const worldShelf = () => (shelf ??= worldRasterShelf());

/** What each file is doing now, by `<source>.<file>`: `reading` or `uploading`. */
const progress = new Map();

/** The result lines of the last pick, drop or press, until the next one. */
let results = [];

/** Files offered to be held by choice, by the token a result line's buttons carry. */
const offers = new Map();

/** The source whose Add to server is waiting for a pick of the files this seat does not hold. */
let stageWanted = null;

/** The chip class of each state, the Books tab's own tag styles. */
const CHIP = Object.freeze({
  none: "acks-tag--ghost",
  held: "acks-tag--solid",
  some: "",
  reading: "",
  uploading: "",
});

/** A figure as this client's language groups it. */
const figure = (n) => Number(n).toLocaleString(game.i18n?.lang);

/** The result lines of one kind, as the template draws them: `tone` is `ok`, `soft`, `danger` or `warn`. */
const line = (tone, text, extra = {}) => results.push({ tone, text, ...extra });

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

/**
 * What the template draws: a row per source, its files' lines and, for a GM
 * seat, the controls and the last result lines. `carriers` is the band's line
 * about the books the region map needs, "" when it does not apply. Null, and no
 * band, where a source's record is one this seat may not read.
 *
 * @param {object} [o]
 * @param {import("../raster-shelf.mjs").RasterShelf} [o.held] the shelf
 * @param {string[]} [o.carriers] the carrier books (`carrierBooks`)
 * @param {(book: string) => boolean} [o.isOpen] whether a book is open on this seat
 * @returns {{canAdd: boolean, carriers: string, rows: object[], results: object[]}|null}
 */
export function rastersContext({ held = worldShelf(), carriers = carrierBooks(), isOpen = openRegionBook } = {}) {
  if (Object.keys(RASTERS).some((source) => held.unseen(source))) return null;
  const isGM = !!game.user?.isGM;
  return {
    canAdd: isGM,
    carriers: carrierLine({ held, carriers, isOpen }),
    results: isGM ? results : [],
    rows: Object.entries(RASTERS).map(([source, entry]) => {
      const files = Object.keys(entry.files).map((file) => {
        const state = progress.get(`${source}.${file}`) ?? (held.held(source, file) ? "held" : "none");
        const byChoice = state === "held" && !!held.entry(source, file)?.override;
        return { file, label: loc(`file.${file}`), tip: loc(`fileTip.${file}`), state: loc(`state.${state}`), chip: CHIP[state], chipTip: byChoice ? loc("stateTip.override") : "" };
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

/** The picture of a file a Judge picked, as its own bytes name it, held at once or put to the Judge as a choice. */
async function holdOne(upload, update) {
  const held = worldShelf();
  const name = upload.name;
  const verdict = judgeTiff(await upload.arrayBuffer());
  if (verdict.kind === "notTiff") return line("danger", loc("result.notTiff", { name }));
  if (verdict.kind === "unread") return line("danger", loc("result.unread", { name, why: game.i18n.localize(refusalKey(verdict.reason)) }));
  if (verdict.kind === "unlike") return line("danger", loc("result.unlike", { name, w: figure(verdict.width), h: figure(verdict.height), bytes: figure(verdict.bytes) }));
  if (verdict.kind === "offer") {
    const token = foundry.utils.randomID(10);
    offers.set(token, { upload });
    return line("warn", "", {
      token,
      lead: loc("result.unknownLead", { name }),
      body: loc("result.unknownBody"),
      buttons: verdict.choices.map(({ source, file }) => ({ source, file, label: loc("useAs", { copy: loc(`file.${file}`) }), tip: loc(`useAsTip.${file}`) })),
    });
  }
  const { source, file } = verdict;
  const copy = loc(`file.${file}`);
  const now = held.entry(source, file);
  if (now && !now.override && now.bytes === upload.size) {
    held.keepFile(source, file, upload);
    return line("soft", loc("result.already", { name }));
  }
  await holdFile(source, file, upload, verdict.raster, { update, name, copy });
}

/** Hold one file, with its chip on Reading… while its picture is made. */
async function holdFile(source, file, upload, raster, { update, name, copy, override = false }) {
  const key = `${source}.${file}`;
  progress.set(key, "reading");
  update?.();
  try {
    await worldShelf().add(source, file, { upload, raster, override });
    line("ok", loc("result.held", { copy }));
  } catch (error) {
    console.error(`${MODULE_ID} | map files: ${key}`, error);
    line("danger", loc("result.failed", { name, error: error?.message ?? error }));
  } finally {
    progress.delete(key);
  }
}

/**
 * Hold picked or dropped files, one after another, and say what became of each.
 * A seat that may not upload files is told so and nothing is read. When Add to
 * server asked for these files, what is held is put on the server after.
 *
 * @param {File[]} files
 * @param {{update?: () => void}} [o] `update` redraws the band as a file's state changes
 */
export async function holdRasterFiles(files, { update } = {}) {
  results = [];
  offers.clear();
  if (!game.user?.can("FILES_UPLOAD")) return void line("danger", loc("result.noUpload"));
  for (const upload of files) {
    try {
      await holdOne(upload, update);
    } catch (error) {
      console.error(`${MODULE_ID} | map files`, error);
      line("danger", loc("result.failed", { name: upload.name, error: error?.message ?? error }));
    }
  }
  if (stageWanted) {
    const source = stageWanted;
    stageWanted = null;
    await stageHeld(source, update);
  }
}

/** Hold a file that was offered, as the copy a result line's button names. */
export async function useRasterAs(token, source, file, { update } = {}) {
  const offer = offers.get(token);
  if (!offer || !Object.hasOwn(RASTERS[source]?.files ?? {}, file)) return;
  if (!game.user?.can("FILES_UPLOAD")) return void line("danger", loc("result.noUpload"));
  const name = offer.upload.name;
  const verdict = judgeTiff(await offer.upload.arrayBuffer());
  if (verdict.kind !== "offer" && verdict.kind !== "match") return;
  results = results.filter((r) => r.token !== token);
  offers.delete(token);
  await holdFile(source, file, offer.upload, verdict.raster, { update, name, copy: loc(`file.${file}`), override: verdict.kind === "offer" });
}

/** Put every held file of a source on the server, each with its chip on Uploading… while it goes. */
async function stageHeld(source, update) {
  const held = worldShelf();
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
 * Whether Add to server can run on what this session holds: every held file has
 * a File picked this session or a path already staged. Sync, so the press that
 * must open the picker instead is still the click that opens it.
 */
export function canStageNow(source) {
  const held = worldShelf();
  return held.heldFiles(source).every((file) => held.hasFile(source, file) || !!held.entry(source, file)?.path);
}

/**
 * Add to server needs files this seat has not picked: say so, and wait for the
 * pick, after which the held files are put on the server (`holdRasterFiles`).
 * The caller opens the picker in the same press.
 */
export function needPick(source) {
  results = [];
  offers.clear();
  stageWanted = source;
  line("soft", loc("result.pickToStage"));
}

/**
 * Add to server: copy a source's held files to the server. A source with a held
 * file this seat has no File for is `needPick`'s case and is left to it.
 *
 * @param {string} source
 * @param {{update?: () => void}} [o]
 */
export async function stageRasters(source, { update } = {}) {
  if (!Object.hasOwn(RASTERS, source)) return;
  if (!canStageNow(source)) return needPick(source);
  results = [];
  offers.clear();
  await stageHeld(source, update);
}

/** The pick Add to server waited for was closed without a file. */
export function cancelStagePick() {
  stageWanted = null;
}

/** Forget a source's files in this world; its pictures and any staged files stay. */
export async function removeRasters(source) {
  results = [];
  offers.clear();
  stageWanted = null;
  if (!Object.hasOwn(RASTERS, source)) return;
  await worldShelf().remove(source);
  line("soft", loc("result.removed"));
}

/** Start a new pick: a stale wait for Add to server's files is dropped. */
export function beginPick() {
  stageWanted = null;
}
