/* global foundry, game */
/**
 * The picture files a world holds beside its books (`RASTERS`): which copies of
 * each source are held, the picture made from each, and the pixels read back
 * when a decode needs them.
 *
 * A source's record is one journal in the Your Books folder, no pages, Foundry's
 * default ownership, stamped `flags["acks-extras"].raster = {source, files}`
 * where each held file is `{bytes, width, height, picture, path}`: its byte
 * size and pixel size as held, the path of the picture made from it, and the
 * path of the file staged on the server (null until Add to server). A file held
 * by choice rather than by its fingerprint also carries `override: true`. The
 * record holds no pixels and none of the file's text; the original file name is
 * never read into it.
 *
 * The File a Judge picked is kept for this session only. `raster` reads the
 * pixels from it, else from the staged file, and refuses (`RasterError`, kind
 * `nofile`) when neither is there. Decoded pixels are memoized per file and
 * released `IDLE_MS` after their last use. Every size check reads the size the
 * record holds, so a copy held by choice is held by its own bytes.
 *
 * Everything Foundry-shaped is injected into `RasterShelf`, and
 * `worldRasterShelf` is the one place the globals are used.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { RASTERS, identifyRaster } from "./books.mjs";
import { readTiff, TiffRefusal } from "./tiff-raster.mjs";
import { IDLE_MS } from "./book-handle.mjs";
import { stableDocId } from "./adventure-binding.mjs";
import { unset } from "../lib/util.mjs";
import { pictureBlob } from "./extract.mjs";

/** The journal flag the record is kept in. */
const RASTER_FLAG = "raster";

/** The flag the Your Books folder is found by (the shelf's own stamp). */
const SHELF_FLAG = "shelf";

/** The data directory the pictures go to (every seat's canvas reads it). */
const ART_DIR = "acks-extras-art";

/** The data directory a staged file goes to, beside the staged books. */
const STAGE_DIR = "acks-extras-books";

/** A file smaller than this is a corrupt or aborted upload, not a picture. */
const MIN_PICTURE_BYTES = 1024;

/** Why the shelf cannot answer: `nofile` (no File this session and none staged), `size` (the file is not the one held), `notheld`, `notgm` (a write from a seat that is not a GM's), `encode`. */
export class RasterError extends Error {
  /** @param {"nofile"|"size"|"notheld"|"notgm"|"encode"} kind */
  constructor(kind, message = kind) {
    super(`raster: ${message}`);
    this.name = "RasterError";
    this.kind = kind;
  }
}

/**
 * What a picked file is, read as the importer reads every file: a TIFF this
 * reader takes (`readTiff`), then its fingerprint. Pure.
 *
 * - `{kind: "notTiff"}`: not a TIFF at all.
 * - `{kind: "unread", reason}`: a TIFF stored in a way the reader does not take (`TiffRefusal.reason`).
 * - `{kind: "unlike", width, height, bytes}`: a TIFF it reads, whose pixel size no source names.
 * - `{kind: "match", source, file, width, height, bytes, raster}`: the size and the pixels name one file.
 * - `{kind: "offer", width, height, bytes, raster, choices}`: the pixel size and the storage are a source's but the byte size is not any file's. `choices` are every `{source, file}` of that pixel size, for a Judge to hold it as by choice.
 *
 * @param {ArrayBuffer|ArrayBufferView} bytes the whole file
 * @param {Record<string, object>} [rasters] defaults to `RASTERS`
 */
export function judgeTiff(bytes, rasters = RASTERS) {
  const total = bytes.byteLength;
  let raster;
  try {
    raster = readTiff(bytes);
  } catch (error) {
    if (!(error instanceof TiffRefusal)) throw error;
    return error.reason === "notTiff" ? { kind: "notTiff" } : { kind: "unread", reason: error.reason };
  }
  const { width, height } = raster;
  const hit = identifyRaster({ bytes: total, width, height }, rasters);
  if (hit) return { kind: "match", ...hit, width, height, bytes: total, raster };
  const choices = [];
  for (const [source, entry] of Object.entries(rasters)) {
    for (const [file, size] of Object.entries(entry.files)) if (size.width === width && size.height === height) choices.push({ source, file });
  }
  if (!choices.length) return { kind: "unlike", width, height, bytes: total };
  return { kind: "offer", width, height, bytes: total, raster, choices };
}

/** The held picture files of a world, over the platform's records, uploads and fetches. */
export class RasterShelf {
  #registry;
  #p;
  #idleMs;
  #files = new Map();
  #memo = new Map();

  /**
   * @param {object} o
   * @param {Record<string, object>} [o.registry] the sources; defaults to `RASTERS`
   * @param {() => boolean} o.isGM whether this seat is a GM's
   * @param {(source: string) => {source: string, files: Record<string, object>}|null} o.record the record this seat may read
   * @param {(source: string) => boolean} [o.unseen] whether the source has a record this seat may not read
   * @param {(source: string, file: string, entry: object) => Promise<void>} o.writeFile store one held file's entry, making the record when it is not there
   * @param {(source: string) => Promise<void>} o.dropRecord delete the record
   * @param {(name: string, file: File) => Promise<string>} o.uploadRaw put a file in the staging directory; resolves its path
   * @param {(name: string) => Promise<string|null>} o.findStaged the path of a staged file of this name, or null
   * @param {(path: string) => Promise<number|null>} o.headLength the length a server answers for a path, or null
   * @param {(path: string) => Promise<ArrayBuffer>} o.fetchBytes the bytes of a staged file
   * @param {(stem: string) => Promise<string|null>} o.findPicture the path of a usable picture with this stem (webp, then png), or null
   * @param {(path: string) => Promise<boolean>} o.reachable whether a recorded picture is still a usable file
   * @param {(name: string, blob: Blob) => Promise<string>} o.putPicture upload a picture; resolves its path
   * @param {(img: {width: number, height: number, kind: number, data: Uint8Array}) => Promise<{blob: Blob, ext: string}|null>} o.encode make the picture from RGBA pixels
   * @param {number} [o.idleMs] how long decoded pixels are kept after their last use
   * @param {(fn: () => void, ms: number) => any} [o.schedule]
   * @param {(handle: any) => void} [o.cancel]
   */
  constructor({ registry = RASTERS, idleMs = IDLE_MS, schedule = (fn, ms) => setTimeout(fn, ms), cancel = (h) => clearTimeout(h), ...platform }) {
    this.#registry = registry;
    this.#idleMs = idleMs;
    this.#p = { ...platform, schedule, cancel };
  }

  /** The held entry of one file, or null. */
  #entry(source, file) {
    if (!Object.hasOwn(this.#registry[source]?.files ?? {}, file)) return null;
    const held = this.#p.record(source)?.files;
    return held && Object.hasOwn(held, file) && held[file] && Number.isInteger(held[file].bytes) ? held[file] : null;
  }

  #need(source, file) {
    const entry = this.#entry(source, file);
    if (!entry) throw new RasterError("notheld", `${source}.${file} is not held`);
    return entry;
  }

  /** Whether this file of the source is held. */
  held(source, file) {
    return !!this.#entry(source, file);
  }

  /** Whether the source has a record this seat may not read, so that `held` cannot tell this seat what is held. */
  unseen(source) {
    return !!this.#p.unseen?.(source);
  }

  /** The files of the source that are held, in the registry's order. */
  heldFiles(source) {
    return Object.keys(this.#registry[source]?.files ?? {}).filter((file) => this.held(source, file));
  }

  /** The entry a held file is recorded as (`{bytes, width, height, picture, path, override?}`), or null. */
  entry(source, file) {
    return this.#entry(source, file);
  }

  /** Whether this session holds the picked File of a held file (so the pixels and Add to server need no pick). */
  hasFile(source, file) {
    return this.#files.has(`${source}.${file}`);
  }

  /**
   * The stamp a result decoded from this file carries: the source, the file and
   * the byte size as held. A copy held by choice has its own size, so its stamp
   * is never the registered file's.
   */
  inputKey(source, file) {
    return `${source}.${file}.${this.#need(source, file).bytes}`;
  }

  /**
   * Keep the File a Judge picked for this session, when it is the held file
   * (same byte size). Answers whether it was kept.
   * @param {File} upload
   */
  keepFile(source, file, upload) {
    const entry = this.#entry(source, file);
    if (!entry || upload.size !== entry.bytes) return false;
    this.#files.set(`${source}.${file}`, upload);
    return true;
  }

  /**
   * Hold a file: make its picture, record it and keep the File for this session.
   * `raster` is the pixels already read from `upload` (`judgeTiff`). The record
   * keeps a staged path only when it is this same file.
   *
   * @param {string} source
   * @param {string} file
   * @param {{upload: File, raster: {width: number, height: number, rgba: Uint8Array}, override?: boolean}} o
   * @returns {Promise<{bytes: number, width: number, height: number, picture: string, path: string|null, override?: true}>} the entry recorded
   */
  async add(source, file, { upload, raster, override = false }) {
    this.#gm();
    const key = `${source}.${file}`;
    const bytes = upload.size;
    const { width, height } = raster;
    const before = this.#entry(source, file);
    const picture = await this.#makePicture(source, file, { bytes, width, height }, raster);
    const entry = { bytes, width, height, picture: picture.path, path: before?.bytes === bytes ? (before.path ?? null) : null, ...(override ? { override: true } : {}) };
    await this.#p.writeFile(source, file, entry);
    this.#files.set(key, upload);
    this.#seed(key, raster);
    return entry;
  }

  /**
   * Put a held file on the server beside the staged books, so another GM seat
   * reads it without a pick. A file already there whose length is the held
   * size is adopted and nothing is uploaded; otherwise this session's File is
   * uploaded (`RasterError` `nofile` when this session has none).
   *
   * @returns {Promise<{path: string, adopted: boolean}>}
   */
  async stage(source, file) {
    this.#gm();
    const entry = this.#need(source, file);
    const name = `${source}-${file}.tiff`;
    const there = entry.path ?? (await this.#p.findStaged(name));
    if (there && (await this.#p.headLength(there)) === entry.bytes) {
      if (there !== entry.path) await this.#p.writeFile(source, file, { ...entry, path: there });
      return { path: there, adopted: true };
    }
    const upload = this.#files.get(`${source}.${file}`);
    if (!upload) throw new RasterError("nofile", `${source}.${file} has no file on this seat`);
    const path = await this.#p.uploadRaw(name, upload);
    await this.#p.writeFile(source, file, { ...entry, path });
    return { path, adopted: false };
  }

  /**
   * Forget a source in this world: the record goes, with this session's Files
   * and decoded pixels. The pictures made and the files staged stay.
   */
  async remove(source) {
    this.#gm();
    await this.#p.dropRecord(source);
    for (const key of [...this.#files.keys()]) if (key.startsWith(`${source}.`)) this.#files.delete(key);
    for (const key of [...this.#memo.keys()]) if (key.startsWith(`${source}.`)) this.#drop(key);
  }

  /**
   * The pixels of a held file: from this session's File, else from the staged
   * file. Refuses when the file is not the size that was held. Memoized, and
   * released `idleMs` after the last use.
   *
   * @returns {Promise<{width: number, height: number, rgba: Uint8Array}>}
   */
  async raster(source, file) {
    const entry = this.#need(source, file);
    const key = `${source}.${file}`;
    const memo = this.#memo.get(key);
    if (memo) {
      this.#touch(key);
      return memo.raster;
    }
    const upload = this.#files.get(key);
    let bytes;
    if (upload) bytes = await upload.arrayBuffer();
    else if (entry.path) bytes = await this.#p.fetchBytes(entry.path).catch(() => null);
    if (!bytes) throw new RasterError("nofile", `${key} has no file on this seat`);
    if (bytes.byteLength !== entry.bytes) throw new RasterError("size", `${key} is not the file that was held`);
    const raster = readTiff(bytes);
    if (raster.width !== entry.width || raster.height !== entry.height) throw new RasterError("size", `${key} is not the picture that was held`);
    this.#seed(key, raster);
    return raster;
  }

  /**
   * The picture of a held file: the path recorded when it is still a usable
   * file, else a picture of the same stem already on the server, else one made
   * from the pixels. WebP at the engine's own quality, PNG where WebP does not
   * encode; the file's native pixels, no crop, no turn.
   *
   * @returns {Promise<{path: string, width: number, height: number}>}
   */
  async picture(source, file) {
    const entry = this.#need(source, file);
    if (entry.picture && (await this.#p.reachable(entry.picture))) return { path: entry.picture, width: entry.width, height: entry.height };
    this.#gm();
    const made = await this.#makePicture(source, file, entry, null);
    if (made.path !== entry.picture) await this.#p.writeFile(source, file, { ...entry, picture: made.path });
    return made;
  }

  async #makePicture(source, file, { bytes, width, height }, raster) {
    const stem = `${source}-${file}-${bytes}`;
    const found = await this.#p.findPicture(stem);
    if (found) return { path: found, width, height };
    const pixels = raster ?? (await this.raster(source, file));
    const art = await this.#p.encode({ width, height, kind: 3, data: pixels.rgba });
    if (!art) throw new RasterError("encode", `${stem} could not be encoded`);
    return { path: await this.#p.putPicture(`${stem}.${art.ext}`, art.blob), width, height };
  }

  #gm() {
    if (!this.#p.isGM()) throw new RasterError("notgm", "only a GM seat writes the picture files");
  }

  #seed(key, raster) {
    this.#drop(key);
    this.#memo.set(key, { raster, timer: null });
    this.#touch(key);
  }

  #touch(key) {
    const memo = this.#memo.get(key);
    if (!memo) return;
    if (memo.timer !== null) this.#p.cancel(memo.timer);
    memo.timer = this.#p.schedule(() => this.#memo.delete(key), this.#idleMs);
    memo.timer?.unref?.();
  }

  #drop(key) {
    const memo = this.#memo.get(key);
    if (memo?.timer != null) this.#p.cancel(memo.timer);
    this.#memo.delete(key);
  }
}

const filePicker = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;

/** A record's journal id: one per source, the same on every seat. */
const journalId = (source) => stableDocId(`raster.${source}`);

/** The record's journal, when this seat may observe it. */
function readableJournal(source) {
  const journal = game.journal?.get(journalId(source));
  return journal?.testUserPermission(game.user, "OBSERVER") ? journal : null;
}

/** The Your Books folder: found by the shelf's stamp, then by name, and made when neither is there. */
async function shelfFolder() {
  const name = game.i18n.localize(`${LANG_PREFIX}.ui.shelfFolder`);
  const journals = (f) => f.type === "JournalEntry";
  const found =
    game.folders.find((f) => journals(f) && f.getFlag(MODULE_ID, SHELF_FLAG) === true) ??
    game.folders.find((f) => journals(f) && !f.folder && f.name === name);
  if (found) return found;
  return game.folders.documentClass.create({ name, type: "JournalEntry", sorting: "a", flags: { [MODULE_ID]: { [SHELF_FLAG]: true } } });
}

/** Write one held file's entry on the source's record, making the record (in the Your Books folder) when it is not there. A peer's create that wins is updated instead. */
async function writeFile(source, file, entry, label) {
  const at = `flags.${MODULE_ID}.${RASTER_FLAG}`;
  // An update merges into the stored entry, so a file no longer held by choice drops its mark explicitly.
  const update = (journal) => journal.update({ [`${at}.source`]: source, [`${at}.files.${file}`]: entry.override ? entry : { ...entry, override: unset() } });
  const held = game.journal.get(journalId(source));
  if (held) return update(held);
  const folder = await shelfFolder();
  try {
    await game.journal.documentClass.create(
      { _id: journalId(source), name: label, folder: folder?.id ?? null, pages: [], flags: { [MODULE_ID]: { [RASTER_FLAG]: { source, files: { [file]: entry } } } } },
      { keepId: true },
    );
  } catch (error) {
    for (let tries = 0; tries < 10 && !game.journal.get(journalId(source)); tries++) await new Promise((resolve) => setTimeout(resolve, 200));
    const peer = game.journal.get(journalId(source));
    if (!peer) throw error;
    await update(peer);
  }
}

/** Create a data directory; core refuses one that exists, which is the usual case. */
const ensureDirectory = (FP, dir) => FP.createDirectory("data", dir).catch((err) => console.debug(`${MODULE_ID} | directory "${dir}" not created (it usually already exists)`, err));

/** The path of the file of this name in a data directory, or null. */
async function listed(FP, dir, name) {
  try {
    const listing = await FP.browse("data", dir);
    return (listing?.files ?? []).find((f) => String(f).slice(String(f).lastIndexOf("/") + 1) === name) ?? null;
  } catch {
    return null;
  }
}

/** The length a server answers for a path, or null. */
async function headLength(path) {
  const head = await fetch(path, { method: "HEAD" }).catch(() => null);
  if (!head?.ok) return null;
  const length = parseInt(head.headers?.get("content-length") ?? "", 10);
  return Number.isFinite(length) ? length : null;
}

/**
 * The shelf of this world's picture files, over Foundry's journals, file
 * upload and fetch.
 * @returns {RasterShelf}
 */
export function worldRasterShelf() {
  return new RasterShelf({
    isGM: () => !!game.user?.isGM,
    record: (source) => readableJournal(source)?.getFlag(MODULE_ID, RASTER_FLAG) ?? null,
    unseen: (source) => !!game.journal?.get(journalId(source)) && !readableJournal(source),
    writeFile: (source, file, entry) => writeFile(source, file, entry, game.i18n.localize(RASTERS[source]?.labelKey ?? source)),
    dropRecord: async (source) => void (await game.journal.get(journalId(source))?.delete()),
    uploadRaw: async (name, upload) => {
      const FP = filePicker();
      await ensureDirectory(FP, STAGE_DIR);
      const res = await FP.upload("data", STAGE_DIR, new File([upload], name, { type: "image/tiff" }), {}, { notify: false });
      if (!res?.path) throw new Error(`raster: ${name} was not uploaded`);
      return res.path;
    },
    findStaged: (name) => listed(filePicker(), STAGE_DIR, name),
    headLength,
    fetchBytes: async (path) => {
      const resp = await fetch(path);
      if (!resp?.ok) throw new Error(`raster: could not read ${path} (${resp?.status})`);
      return resp.arrayBuffer();
    },
    findPicture: async (stem) => {
      const FP = filePicker();
      for (const ext of ["webp", "png"]) {
        const path = await listed(FP, ART_DIR, `${stem}.${ext}`);
        if (path && ((await headLength(path)) ?? 0) >= MIN_PICTURE_BYTES) return path;
      }
      return null;
    },
    reachable: async (path) => ((await headLength(path)) ?? 0) >= MIN_PICTURE_BYTES,
    putPicture: async (name, blob) => {
      const FP = filePicker();
      await ensureDirectory(FP, ART_DIR);
      const res = await FP.upload("data", ART_DIR, new File([blob], name, { type: blob.type }), {}, { notify: false });
      if (!res?.path) throw new Error(`raster: ${name} was not uploaded`);
      return res.path;
    },
    encode: (img) => pictureBlob(img),
  });
}
