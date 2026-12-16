/* global foundry, game, createImageBitmap, OffscreenCanvas, Blob */
/**
 * The picture files a world holds beside its books (`RASTERS`): which copies of
 * each source are held, the picture made from each, where each lies on the
 * region map, and the pixels read back when a decode needs them.
 *
 * Nothing here recognises a file. A Judge holds any picture as either copy; its
 * format is read from its first bytes, never its name or declared type, and no
 * size, hash or pixel digest names it (a purchaser's watermark makes every
 * buyer's bytes differ, and a lossless re-save changes them again). Where it
 * lies on the map is found from the hex grid drawn in it (`raster-align.mjs`).
 *
 * A source's record is one journal in the Your Books folder, no pages, Foundry's
 * default ownership, stamped `flags["acks-extras"].raster = {source, files}`
 * where each held file is `{hold, width, height, format, picture, path, lattice,
 * hand}`: the token minted when the file was held, its pixel size and format
 * (`tiff`, `png`, `webp`, `jpeg` or `avif`), the path of the picture made from
 * it, the path of the file staged on the server (null until Add to server), the
 * lattice found in its pixels at the hold (null where none was found) and the
 * Judge's own placement (null unless one is saved). Each write replaces the
 * whole entry. The record holds no pixels and none of the file's text; the
 * original file name is never read into it. A record of an earlier shape has no
 * `hold` and reads as not held.
 *
 * The File a Judge picked is kept for this session only, under its hold's
 * token, so a seat never reads one hold's File as another's. `raster` reads the
 * pixels from it, else from the staged file, and refuses (`RasterError`, kind
 * `nofile`) when neither is there. Decoded pixels are memoized per hold and
 * released `IDLE_MS` after their last use.
 *
 * A staged file is `<source>-<file>-<hold>.<ext>` in `SERVER_DIR`, and `staged`
 * finds the ones the folder lists, any world of the server taking them back
 * with `take`: the name is a convention the Judge answers for, since nothing in
 * a picture confirms which copy it is. A file with no token in its name (copied
 * in by hand) is taken as a new hold.
 *
 * Everything Foundry-shaped is injected into `RasterShelf`, and
 * `worldRasterShelf` is the one place the globals are used.
 */
import { MODULE_ID } from "./constants.mjs";
import { RASTERS } from "./books.mjs";
import { readTiff, TiffRefusal } from "./tiff-raster.mjs";
import { findLattice, registration } from "./raster-align.mjs";
import { IDLE_MS } from "./book-handle.mjs";
import { stableDocId } from "./adventure-binding.mjs";
import { replaced } from "../lib/util.mjs";
import { pictureBlob } from "./extract.mjs";
import { SERVER_DIR, fileHead, fileName, filePicker, makeDirectory, putRecord, serverFiles, shelfFolder } from "./world-write.mjs";

/** The journal flag the record is kept in. */
const RASTER_FLAG = "raster";

/** The data directory the pictures go to (every seat's canvas reads it). */
const ART_DIR = "acks-extras-art";

/** A file smaller than this is a corrupt or aborted upload, not a picture. */
const MIN_PICTURE_BYTES = 1024;

/** The most pixels a held picture may have: about 13 bytes a pixel stay in memory while it is read (a 40 megapixel sheet is half a gigabyte). */
export const MAX_PIXELS = 40_000_000;

/** The extensions a staged file of a copy may carry: the formats' own (`FORMATS`) and the TIFF's short form. */
const STAGED_EXTS = new Set(["tiff", "tif", "png", "webp", "jpg", "jpeg", "avif"]);

/**
 * The hold a file name in `SERVER_DIR` stages as, when it is a staged file of
 * this copy: the token after `<source>-<file>-`, `""` for a name with none (a
 * file copied in by hand), and null for a name that is not this copy's.
 * @param {string} name a file name, no directory
 * @param {string} source the registered source
 * @param {string} file one of its files
 * @returns {string|null}
 */
export function stagedHold(name, source, file) {
  const lead = `${source}-${file}`;
  if (!name.startsWith(lead)) return null;
  const rest = name.slice(lead.length);
  const dot = rest.lastIndexOf(".");
  if (dot === -1 || !STAGED_EXTS.has(rest.slice(dot + 1).toLowerCase())) return null;
  const middle = rest.slice(0, dot);
  if (middle === "") return "";
  const token = middle.startsWith("-") ? middle.slice(1) : "";
  return /^[A-Z0-9]+$/i.test(token) ? token : null;
}

/** The name, without its extension, one hold's picture of a source's file is made under. */
const pictureStem = (source, file, hold) => `${source}-${file}-${hold}`;

/**
 * Whether a file name is a made picture of one source's file, of any hold: the
 * stem the shelf makes it under, a hold token of letters and digits, and an
 * extension a picture is encoded to.
 * @param {string} name a file name, no directory
 * @param {string} source the registered source
 * @param {string} file one of its files
 * @returns {boolean}
 */
export function isMadePictureName(name, source, file) {
  const lead = pictureStem(source, file, "");
  return name.startsWith(lead) && /^[A-Za-z0-9]+\.(webp|png)$/.test(name.slice(lead.length));
}

/** What each format is staged as: its media type and file extension. */
const FORMATS = Object.freeze({
  tiff: { mime: "image/tiff", ext: "tiff" },
  png: { mime: "image/png", ext: "png" },
  webp: { mime: "image/webp", ext: "webp" },
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  avif: { mime: "image/avif", ext: "avif" },
});

/** Why the shelf cannot answer: `nofile` (no File this session and none staged), `size` (the file is not the picture held), `notheld`, `notgm` (a write from a seat that is not a GM's), `encode`, `placement` (a placement that is not usable). */
export class RasterError extends Error {
  /** @param {"nofile"|"size"|"notheld"|"notgm"|"encode"|"placement"} kind */
  constructor(kind, message = kind) {
    super(`raster: ${message}`);
    this.name = "RasterError";
    this.kind = kind;
  }
}

/**
 * A file the shelf will not hold. `kind` is `notPicture` (no picture format this
 * browser reads), `unread` (a TIFF stored in a way the importer does not read,
 * and the browser does not either: `reason` is a `TiffRefusal` reason), `alpha`
 * (not fully opaque) or `tooLarge` (`width` and `height` carry its size).
 */
export class PictureRefusal extends Error {
  /**
   * @param {"notPicture"|"unread"|"alpha"|"tooLarge"} kind
   * @param {{reason?: string, width?: number, height?: number}} [detail]
   */
  constructor(kind, detail = {}) {
    super(`picture refused: ${kind}`);
    this.name = "PictureRefusal";
    this.kind = kind;
    Object.assign(this, detail);
  }
}

/** The bytes as a Uint8Array over the same memory, from an ArrayBuffer or any view. */
const octets = (bytes) => (bytes instanceof Uint8Array ? bytes : ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes));

/** The character codes of an ASCII word, for a byte comparison. */
const codes = (word) => Array.from(word, (c) => c.charCodeAt(0));

/** Whether the bytes carry these values from this offset. */
const carries = (b, offset, want) => want.every((v, i) => b[offset + i] === v);

/**
 * A picture's format, read from its first bytes and nothing else: `tiff`,
 * `png`, `webp`, `jpeg` or `avif`, null for any other file. Compares bytes only.
 * @param {ArrayBuffer|ArrayBufferView} bytes the file, or its first bytes
 * @returns {"tiff"|"png"|"webp"|"jpeg"|"avif"|null}
 */
export function sniffPicture(bytes) {
  const b = octets(bytes);
  if ([[0x49, 0x49, 0x2A, 0], [0x4D, 0x4D, 0, 0x2A], [0x49, 0x49, 0x2B, 0], [0x4D, 0x4D, 0, 0x2B]].some((magic) => carries(b, 0, magic))) return "tiff";
  if (carries(b, 0, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return "png";
  if (carries(b, 0, [0xFF, 0xD8, 0xFF])) return "jpeg";
  if (carries(b, 0, codes("RIFF")) && carries(b, 8, codes("WEBP"))) return "webp";
  if (carries(b, 4, codes("ftyp"))) {
    // the file type box lists its major brand, a minor version, then compatible brands
    const end = Math.min(b.length, 64, ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0);
    for (let at = 8; at + 4 <= end; at += at === 8 ? 8 : 4) if (carries(b, at, codes("avif")) || carries(b, at, codes("avis"))) return "avif";
  }
  return null;
}

/**
 * A picked file read into pixels: a TIFF by the importer's own reader, and any
 * other picture, or a TIFF the reader refuses for a reason other than being no
 * TIFF, by `decode` (the browser's decoder, injected). A TIFF that neither
 * reads keeps the reader's own reason. Only a fully opaque picture of at most
 * `MAX_PIXELS` is taken.
 *
 * @param {ArrayBuffer|ArrayBufferView} bytes the whole file
 * @param {(bytes: Uint8Array, format: string) => Promise<{width: number, height: number, rgba: Uint8Array|Uint8ClampedArray|null}|null>} decode
 *   the browser's decode: `rgba` null where the picture is over `MAX_PIXELS`, the whole result null where it does not decode
 * @returns {Promise<{format: string, raster: {width: number, height: number, rgba: Uint8Array|Uint8ClampedArray}}>}
 * @throws {PictureRefusal}
 */
export async function readPicture(bytes, decode) {
  const format = sniffPicture(bytes);
  if (!format) throw new PictureRefusal("notPicture");
  let raster = null;
  let reason = null;
  if (format === "tiff") {
    try {
      raster = readTiff(bytes);
    } catch (error) {
      if (!(error instanceof TiffRefusal)) throw error;
      if (error.reason === "alpha") throw new PictureRefusal("alpha");
      reason = error.reason;
    }
  }
  if (!raster) {
    const decoded = await Promise.resolve(decode(octets(bytes), format)).catch(() => null);
    if (!decoded) throw reason ? new PictureRefusal("unread", { reason }) : new PictureRefusal("notPicture");
    if (decoded.width * decoded.height > MAX_PIXELS || !decoded.rgba) throw new PictureRefusal("tooLarge", { width: decoded.width, height: decoded.height });
    for (let i = 3; i < decoded.rgba.length; i += 4) if (decoded.rgba[i] !== 255) throw new PictureRefusal("alpha");
    raster = decoded;
  }
  if (raster.width * raster.height > MAX_PIXELS) throw new PictureRefusal("tooLarge", { width: raster.width, height: raster.height });
  return { format, raster };
}

/** A figure to a thousandth of a pixel, the precision a stamp keeps. */
const milli = (v) => Math.round(v * 1000) / 1000;

/**
 * The Judge's own placement as stored, when it still applies: its numbers are
 * finite, its box positive, and its `on` is the register's. A hand placement
 * made against another anchor is ignored.
 */
function usableHand(hand, expected) {
  const on = expected?.anchor?.on;
  if (!hand?.box || !hand.at || !hand.on || !on) return null;
  const figures = [hand.box.w, hand.box.h, ...hand.at, ...hand.on];
  if (figures.length !== 6 || !figures.every(Number.isFinite) || !(hand.box.w > 0) || !(hand.box.h > 0)) return null;
  return hand.on[0] === on[0] && hand.on[1] === on[1] ? hand : null;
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
   * @param {(source: string, file: string, entry: object) => Promise<void>} o.writeFile store one held file's whole entry, making the record when it is not there
   * @param {(source: string) => Promise<void>} o.dropRecord delete the record
   * @param {(name: string, file: File, type: string) => Promise<string>} o.uploadRaw put a file in the staging directory; resolves its path
   * @param {(name: string) => Promise<string|null>} o.findStaged the path of a staged file of this name, or null
   * @param {() => Promise<string[]|null>} o.listStaged the paths the staging directory lists, null where it does not exist
   * @param {(path: string) => Promise<number>} o.modified the time a listed file was last changed, 0 where the server sends none
   * @param {(bytes: Uint8Array, format: string) => Promise<{width: number, height: number, rgba: Uint8ClampedArray|null}|null>} o.decode the browser's decode of a picture (`readPicture`)
   * @param {() => string} o.mint a fresh token for a hold
   * @param {(path: string) => Promise<ArrayBuffer>} o.fetchBytes the bytes of a staged file
   * @param {(stem: string) => Promise<string|null>} o.findPicture the path of a usable picture with this stem (webp, then png), or null
   * @param {(path: string) => Promise<boolean>} o.reachable whether a listed file is a usable file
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

  /** The held entry of one file, or null: a record without a hold (an earlier shape) is not held. */
  #entry(source, file) {
    if (!Object.hasOwn(this.#registry[source]?.files ?? {}, file)) return null;
    const held = this.#p.record(source)?.files;
    return held && Object.hasOwn(held, file) && held[file] && typeof held[file].hold === "string" ? held[file] : null;
  }

  #need(source, file) {
    const entry = this.#entry(source, file);
    if (!entry) throw new RasterError("notheld", `${source}.${file} is not held`);
    return entry;
  }

  /** Whether this file of the source is held. */
  held(source, file) {
    return Boolean(this.#entry(source, file));
  }

  /** Whether the source has a record this seat may not read, so that `held` cannot tell this seat what is held. */
  unseen(source) {
    return Boolean(this.#p.unseen?.(source));
  }

  /** The files of the source that are held, in the registry's order. */
  heldFiles(source) {
    return Object.keys(this.#registry[source]?.files ?? {}).filter((file) => this.held(source, file));
  }

  /** The entry a held file is recorded as (`{hold, width, height, format, picture, path, lattice, hand}`), or null. */
  entry(source, file) {
    return this.#entry(source, file);
  }

  /** The key a session keeps a hold's File and decoded pixels under. */
  #key(source, file, hold) {
    return `${source}.${file}.${hold}`;
  }

  /** Whether this session holds the picked File of the file's current hold (so the pixels and Add to server need no pick). */
  hasFile(source, file) {
    const entry = this.#entry(source, file);
    return Boolean(entry) && this.#files.has(this.#key(source, file, entry.hold));
  }

  /**
   * Where a held file lies on the region map, in the shape `inputPlacement`
   * takes: `{grid: {box}, anchor: {at, on}, crop, state, why, decodes}` in the
   * file's own pixels. From the Judge's own placement when one is saved and its
   * `on` is the register's (`state: "hand"`), else from the lattice found at the
   * hold registered to `expected` (`registration`). `decodes` is true only for
   * a placement a Judge set or one the found lattice confirms; a picture that
   * does not decode is still laid on the map at its placement. `grid` and
   * `anchor` are null where there is no register entry to place by. With
   * `byHand` false the saved placement is left out, which is how a dialog reads
   * what the picture would be placed by without it.
   *
   * @param {string} source
   * @param {string} file
   * @param {{grid: {box: {w: number, h: number}}, anchor: {at: number[], on: number[]}}|null} [expected] the register's raster entry of this file (`regionRasterEntry`)
   * @param {{byHand?: boolean}} [o]
   * @returns {{grid: ?{box: {w: number, h: number}}, anchor: ?{at: number[], on: number[]}, crop: {x: number, y: number, w: number, h: number},
   *   state: "found"|"unaligned"|"hand", why: ?("nogrid"|"disagrees"|"skewed"), decodes: boolean}}
   */
  placement(source, file, expected = null, { byHand = true } = {}) {
    const entry = this.#need(source, file);
    const ref = this.#registry[source].files[file];
    const found = registration(entry.lattice, expected, ref, { width: entry.width, height: entry.height });
    const hand = byHand ? usableHand(entry.hand, expected) : null;
    if (hand) return { grid: { box: { w: hand.box.w, h: hand.box.h } }, anchor: { at: [...hand.at], on: [...hand.on] }, crop: found.crop, state: "hand", why: null, decodes: true };
    const { grid, anchor, crop, state, why, decodes } = found;
    return { grid, anchor, crop, state, why, decodes };
  }

  /**
   * The stamp a result decoded from this file carries: the source, the file,
   * the hold's token and the placement in use to a thousandth of a pixel (the
   * hex box and the anchor's point on the picture). It changes when the file is
   * held again, when its placement is set by hand and when the register moves
   * its registration; nothing in it is drawn from the file's bytes or pixels.
   * @param {string} source
   * @param {string} file
   * @param {object|null} [expected] the register's raster entry, as `placement` takes
   */
  inputKey(source, file, expected = null) {
    const { hold } = this.#need(source, file);
    const { grid, anchor } = this.placement(source, file, expected);
    const where = grid && anchor ? `${milli(grid.box.w)}x${milli(grid.box.h)}+${milli(anchor.at[0])},${milli(anchor.at[1])}` : "none";
    return `${source}.${file}.${hold}@${where}`;
  }

  /**
   * Save the Judge's own placement of a held file, or clear it with null. The
   * whole entry is written, the lattice found at the hold and the staged path
   * as they were; only `hand` changes, so a clear leaves the entry as it was
   * before a placement was saved. The figures are kept to a thousandth of a
   * pixel, the precision `inputKey` reads. A GM seat only.
   *
   * @param {string} source
   * @param {string} file
   * @param {{box: {w: number, h: number}, at: number[], on: number[]}|null} hand `box` the hex's width and height in the file's pixels, `at` the pixel the anchor hex's centre is at, `on` the anchor hex as the register names it
   * @returns {Promise<object>} the entry written
   * @throws {RasterError} `notgm`, `notheld`, or `placement` where a figure is not finite or a box side is not positive
   */
  async setPlacement(source, file, hand) {
    this.#gm();
    const entry = this.#need(source, file);
    let stored = null;
    if (hand) {
      const figures = [hand.box?.w, hand.box?.h, ...(hand.at ?? []), ...(hand.on ?? [])];
      if (figures.length !== 6 || !figures.every(Number.isFinite) || !(hand.box.w > 0) || !(hand.box.h > 0)) throw new RasterError("placement", `${source}.${file}: not a usable placement`);
      stored = { box: { w: milli(hand.box.w), h: milli(hand.box.h) }, at: [milli(hand.at[0]), milli(hand.at[1])], on: [hand.on[0], hand.on[1]] };
    }
    const written = { ...entry, hand: stored };
    await this.#p.writeFile(source, file, written);
    return written;
  }

  /**
   * Hold a file: read its pixels, find the grid drawn in them, make its picture,
   * record it as a new hold and keep the File for this session. Every pick is a
   * new hold, with no staged path; a placement set by hand is kept only where
   * `again` says the pick replaces the file of the hold already held and the
   * pixel size is the same.
   *
   * @param {string} source
   * @param {string} file
   * @param {File} upload
   * @param {{grid: {box: {w: number, h: number}}}|null} [expected] the register's raster entry of this file, which bounds the search for the grid; without one no lattice is looked for
   * @param {{again?: boolean}} [o]
   * @returns {Promise<{hold: string, width: number, height: number, format: string, picture: string, path: null, lattice: ?object, hand: ?object}>} the entry recorded
   * @throws {PictureRefusal}
   */
  async add(source, file, upload, expected = null, { again = false } = {}) {
    this.#gm();
    if (!this.#registry[source]?.files?.[file]) throw new RasterError("notheld", `${source}.${file} is not a file of this source`);
    const picked = await readPicture(await upload.arrayBuffer(), this.#p.decode);
    const prior = again ? this.#entry(source, file) : null;
    const hand = prior && prior.width === picked.raster.width && prior.height === picked.raster.height ? prior.hand : null;
    return this.#hold(source, file, picked, expected, { hold: this.#p.mint(), hand, upload });
  }

  /**
   * Record a read picture as a hold: the grid found in it, the picture made from
   * it (an earlier one of the hold's stem is reused), then one write of the whole
   * entry. The File, where there is one, and the pixels are kept under the hold,
   * and those of the copy's earlier holds are released.
   */
  async #hold(source, file, { format, raster }, expected, { hold, path = null, hand = null, upload = null }) {
    const ref = this.#registry[source].files[file];
    const { width, height } = raster;
    const lattice = expected?.grid?.box ? findLattice(raster, { box: expected.grid.box, ref: { width: ref.width, height: ref.height } }) : null;
    const picture = await this.#makePicture(source, file, { hold, width, height }, raster);
    const entry = { hold, width, height, format, picture: picture.path, path, lattice, hand };
    await this.#p.writeFile(source, file, entry);
    const stem = `${source}.${file}.`;
    for (const key of [...this.#files.keys()]) if (key.startsWith(stem)) this.#files.delete(key);
    for (const key of [...this.#memo.keys()]) if (key.startsWith(stem)) this.#drop(key);
    const key = this.#key(source, file, hold);
    if (upload) this.#files.set(key, upload);
    this.#seed(key, raster);
    return entry;
  }

  /**
   * The staged files of a source's copies that the folder lists, newest first by
   * the time the server last changed them (the later listed first where it sends
   * none), and the copies whose recorded staged file the folder no longer lists.
   * Only listed paths are asked for.
   *
   * @param {string} source
   * @returns {Promise<{copies: Record<string, {name: string, path: string, hold: string}[]>, gone: string[]}|null>} null where `SERVER_DIR` does not exist
   */
  async staged(source) {
    const files = Object.keys(this.#registry[source]?.files ?? {});
    const listed = await this.#p.listStaged();
    if (!listed) return null;
    const names = new Set(listed.map(fileName));
    const copies = {};
    for (const file of files) {
      let found = listed.map((path) => ({ name: fileName(path), path })).map((f) => ({ ...f, hold: stagedHold(f.name, source, file) })).filter((f) => f.hold !== null).reverse();
      if (found.length > 1) {
        found = await Promise.all(found.map(async (f) => ({ ...f, at: await this.#p.modified(f.path) })));
        found.sort((a, b) => b.at - a.at);
      }
      copies[file] = found.map(({ name, path, hold }) => ({ name, path, hold }));
    }
    const gone = files.filter((file) => {
      const path = this.#entry(source, file)?.path;
      return Boolean(path) && !names.has(fileName(path));
    });
    return { copies, gone };
  }

  /**
   * Hold a staged file the folder lists as a file of the source, in the hold its
   * name carries (a new one for a name with none): the copy is read from the
   * server, so no File is kept and the entry records the path.
   *
   * @param {string} source
   * @param {string} file
   * @param {{path: string, hold: string}} staged one of `staged`'s copies
   * @param {{grid: {box: {w: number, h: number}}}|null} [expected] as `add` takes it
   * @returns {Promise<object>} the entry recorded
   * @throws {PictureRefusal}
   */
  async take(source, file, { path, hold }, expected = null) {
    this.#gm();
    if (!this.#registry[source]?.files?.[file]) throw new RasterError("notheld", `${source}.${file} is not a file of this source`);
    const picked = await readPicture(await this.#p.fetchBytes(path), this.#p.decode);
    return this.#hold(source, file, picked, expected, { hold: hold || this.#p.mint(), path });
  }

  /** Forget the staged path of a held file, keeping the hold: used where the folder no longer lists the file. */
  async unstage(source, file) {
    this.#gm();
    const entry = this.#need(source, file);
    await this.#p.writeFile(source, file, { ...entry, path: null });
  }

  /**
   * Put a held file on the server beside the staged books, so another GM seat
   * reads it without a pick. The staged name carries the hold and the format's
   * extension, so a file of that name is this hold's: it is adopted when it is
   * still there and nothing is uploaded; otherwise this session's File is
   * uploaded (`RasterError` `nofile` when this session has none).
   *
   * @returns {Promise<{path: string, adopted: boolean}>}
   */
  async stage(source, file) {
    this.#gm();
    const entry = this.#need(source, file);
    const format = FORMATS[entry.format] ?? FORMATS.tiff;
    const name = `${source}-${file}-${entry.hold}.${format.ext}`;
    const there = (entry.path && (await this.#p.findStaged(fileName(entry.path)))) || (await this.#p.findStaged(name));
    if (there && (await this.#p.reachable(there))) {
      if (there !== entry.path) await this.#p.writeFile(source, file, { ...entry, path: there });
      return { path: there, adopted: true };
    }
    const upload = this.#files.get(this.#key(source, file, entry.hold));
    if (!upload) throw new RasterError("nofile", `${source}.${file} has no file on this seat`);
    const path = await this.#p.uploadRaw(name, upload, format.mime);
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
   * file, read by the format its first bytes name. Refuses when the picture is
   * not the pixel size that was held. Memoized, and released `idleMs` after the
   * last use.
   *
   * @returns {Promise<{width: number, height: number, rgba: Uint8Array|Uint8ClampedArray}>}
   */
  async raster(source, file) {
    const entry = this.#need(source, file);
    const key = this.#key(source, file, entry.hold);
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
    const { raster } = await readPicture(bytes, this.#p.decode);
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

  async #makePicture(source, file, { hold, width, height }, raster) {
    const stem = pictureStem(source, file, hold);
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

/** A record's journal id: one per source, the same on every seat. */
const journalId = (source) => stableDocId(`raster.${source}`);

/** The record's journal, when this seat may observe it. */
function readableJournal(source) {
  const journal = game.journal?.get(journalId(source));
  return journal?.testUserPermission(game.user, "OBSERVER") ? journal : null;
}

/** Write one held file's whole entry on the source's record, making the record (in the Your Books folder) when it is not there. A peer's create that wins is updated instead. */
async function writeFile(source, file, entry, label) {
  const at = `flags.${MODULE_ID}.${RASTER_FLAG}`;
  // An update merges into the stored entry, so the entry replaces it whole: no field of an earlier hold survives.
  const update = (journal) => journal.update({ [`${at}.source`]: source, [`${at}.files.${file}`]: replaced(entry) });
  const find = () => game.journal.get(journalId(source));
  const held = find();
  if (held) return update(held);
  const folder = await shelfFolder();
  await putRecord({
    find,
    create: () =>
      game.journal.documentClass.create(
        { _id: journalId(source), name: label, folder: folder?.id ?? null, pages: [], flags: { [MODULE_ID]: { [RASTER_FLAG]: { source, files: { [file]: entry } } } } },
        { keepId: true },
      ),
    update,
  });
}

/** The path of the file of this name in a data directory's listing, or null. */
async function listed(dir, name) {
  return (await serverFiles(dir))?.find((path) => fileName(path) === name) ?? null;
}

/**
 * The browser's decode of a picture to straight RGBA: no colour conversion and
 * no premultiplication, so the pixels are the file's own. `rgba` is null when
 * the picture is over `MAX_PIXELS`, before any pixel is read.
 */
async function browserDecode(bytes, format) {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: FORMATS[format]?.mime }), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
  try {
    const { width, height } = bitmap;
    if (width * height > MAX_PIXELS) return { width, height, rgba: null };
    const context = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0);
    return { width, height, rgba: context.getImageData(0, 0, width, height).data };
  } finally {
    bitmap.close?.();
  }
}

/** The one shelf of this world, made on first use: it keeps this session's picked Files. */
let worldShelf = null;

/**
 * The shelf of this world's picture files, over Foundry's journals, file
 * upload, fetch and the browser's decoder. One per client, so a File picked in
 * one window is the one every reader of the shelf finds.
 * @returns {RasterShelf}
 */
export function worldRasterShelf() {
  worldShelf ??= new RasterShelf({
    isGM: () => Boolean(game.user?.isGM),
    record: (source) => readableJournal(source)?.getFlag(MODULE_ID, RASTER_FLAG) ?? null,
    unseen: (source) => Boolean(game.journal?.get(journalId(source))) && !readableJournal(source),
    writeFile: (source, file, entry) => writeFile(source, file, entry, game.i18n.localize(RASTERS[source]?.labelKey ?? source)),
    dropRecord: async (source) => void (await game.journal.get(journalId(source))?.delete()),
    uploadRaw: async (name, upload, type) => {
      const FP = filePicker();
      await makeDirectory(FP, SERVER_DIR);
      const res = await FP.upload("data", SERVER_DIR, new File([upload], name, { type }), {}, { notify: false });
      if (!res?.path) throw new Error(`raster: ${name} was not uploaded`);
      return res.path;
    },
    findStaged: (name) => listed(SERVER_DIR, name),
    listStaged: () => serverFiles(SERVER_DIR),
    modified: async (path) => (await fileHead(path))?.at ?? 0,
    decode: browserDecode,
    mint: () => foundry.utils.randomID(10),
    fetchBytes: async (path) => {
      const resp = await fetch(path);
      if (!resp?.ok) throw new Error(`raster: could not read ${path} (${resp?.status})`);
      return resp.arrayBuffer();
    },
    findPicture: async (stem) => {
      for (const ext of ["webp", "png"]) {
        const path = await listed(ART_DIR, `${stem}.${ext}`);
        if (path && ((await fileHead(path))?.length ?? 0) >= MIN_PICTURE_BYTES) return path;
      }
      return null;
    },
    reachable: async (path) => ((await fileHead(path))?.length ?? 0) >= MIN_PICTURE_BYTES,
    putPicture: async (name, blob) => {
      const FP = filePicker();
      await makeDirectory(FP, ART_DIR);
      const res = await FP.upload("data", ART_DIR, new File([blob], name, { type: blob.type }), {}, { notify: false });
      if (!res?.path) throw new Error(`raster: ${name} was not uploaded`);
      return res.path;
    },
    encode: (img) => pictureBlob(img),
  });
  return worldShelf;
}
