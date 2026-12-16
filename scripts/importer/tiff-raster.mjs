/**
 * A strip TIFF read into RGBA pixels, in one encoding and no other: no
 * compression, RGB, four 8-bit channels with one associated-alpha extra sample,
 * chunky, top-left, strips, one image, every alpha byte 255. A file stored any
 * other way is refused by name (`TiffRefusal.reason`) and never converted, so a
 * picture that is read is the picture the file holds, byte for byte.
 *
 * Pure: no filesystem, no Buffer, no crypto; a `DataView` over the bytes, in
 * either byte order. Only the numeric tags the layout needs are read. A text
 * tag (the file's own description, a creator's machine name) is never decoded,
 * logged or returned: its bytes are skipped.
 *
 * `tiffLayout` reads the header and the strip table and gives the size;
 * `readTiff` adds the pixels. Both refuse with the same reasons, in the order
 * `TIFF_REFUSALS` lists them.
 */
import { LANG_PREFIX } from "./constants.mjs";

/** Why a file is refused, in the order the checks run; each has a `ACKS-IMPORTER.rasters.why.<reason>` lang key. */
export const TIFF_REFUSALS = Object.freeze([
  "notTiff",
  "bigTiff",
  "ifd",
  "compression",
  "photometric",
  "samples",
  "bits",
  "extraSamples",
  "planar",
  "orientation",
  "predictor",
  "tiled",
  "strip",
  "rows",
  "alpha",
]);

/** The lang key of a refusal's reason. */
export const refusalKey = (reason) => `${LANG_PREFIX}.rasters.why.${reason}`;

/** A file this reader does not take. `reason` is one of `TIFF_REFUSALS`. */
export class TiffRefusal extends Error {
  /** @param {string} reason one of `TIFF_REFUSALS` */
  constructor(reason) {
    super(`TIFF refused: ${reason}`);
    this.name = "TiffRefusal";
    this.reason = reason;
  }
}

/* The numeric tags the layout reads (TIFF 6.0). */
const TAG = Object.freeze({
  width: 256,
  height: 257,
  bits: 258,
  compression: 259,
  photometric: 262,
  stripOffsets: 273,
  orientation: 274,
  samples: 277,
  rowsPerStrip: 278,
  stripByteCounts: 279,
  planar: 284,
  predictor: 317,
  tileWidth: 322,
  tileOffsets: 324,
  extraSamples: 338,
});
const WANTED = new Set(Object.values(TAG));

/* Field type sizes of the three integer types a wanted tag may carry. */
const TYPE_SIZE = Object.freeze({ 1: 1, 3: 2, 4: 4 });

/** Most strips a file may declare: far above any picture's own height. */
const MAX_STRIPS = 1_000_000;

/** The bytes as a Uint8Array over the same memory, from an ArrayBuffer or any view. */
const octets = (bytes) => {
  if (bytes instanceof Uint8Array) return bytes;
  if (ArrayBuffer.isView(bytes)) return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return new Uint8Array(bytes);
};

/**
 * Read the header and the one image file directory: the numeric tags, the strip
 * table and the size. Every out-of-range read is a refusal (`ifd` or `strip`),
 * never a thrown RangeError.
 */
function open(bytes) {
  const u8 = octets(bytes);
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const size = u8.byteLength;
  if (size < 8) throw new TiffRefusal("notTiff");
  const order = view.getUint16(0, false);
  if (order !== 0x49_49 && order !== 0x4D_4D) throw new TiffRefusal("notTiff");
  const le = order === 0x49_49;
  const u16 = (at) => view.getUint16(at, le);
  const u32 = (at) => view.getUint32(at, le);
  const magic = u16(2);
  if (magic === 43) throw new TiffRefusal("bigTiff");
  if (magic !== 42) throw new TiffRefusal("notTiff");

  const ifd = u32(4);
  if (ifd < 8 || ifd + 2 > size) throw new TiffRefusal("ifd");
  const entries = u16(ifd);
  if (ifd + 2 + entries * 12 + 4 > size) throw new TiffRefusal("ifd");

  const tags = new Map();
  for (let i = 0; i < entries; i++) {
    const at = ifd + 2 + i * 12;
    const tag = u16(at);
    if (!WANTED.has(tag)) continue;
    const type = u16(at + 2);
    const count = u32(at + 4);
    const width = TYPE_SIZE[type];
    if (!width || count < 1 || count > MAX_STRIPS) throw new TiffRefusal("ifd");
    const total = width * count;
    const from = total <= 4 ? at + 8 : u32(at + 8);
    if (from + total > size) throw new TiffRefusal("ifd");
    const values = [];
    for (let k = 0; k < count; k++) {
      const p = from + k * width;
      values.push(width === 1 ? u8[p] : width === 2 ? u16(p) : u32(p));
    }
    tags.set(tag, values);
  }
  if (u32(ifd + 2 + entries * 12) !== 0) throw new TiffRefusal("ifd");

  const one = (tag) => (tags.get(tag)?.length === 1 ? tags.get(tag)[0] : undefined);
  const width = one(TAG.width);
  const height = one(TAG.height);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new TiffRefusal("ifd");

  if (one(TAG.compression) !== 1) throw new TiffRefusal("compression");
  if (one(TAG.photometric) !== 2) throw new TiffRefusal("photometric");
  if (one(TAG.samples) !== 4) throw new TiffRefusal("samples");
  const bits = tags.get(TAG.bits);
  if (!bits || bits.length !== 4 || bits.some((b) => !(b === 8))) throw new TiffRefusal("bits");
  if (one(TAG.extraSamples) !== 1) throw new TiffRefusal("extraSamples");
  if ((one(TAG.planar) ?? 1) !== 1) throw new TiffRefusal("planar");
  if ((one(TAG.orientation) ?? 1) !== 1) throw new TiffRefusal("orientation");
  if (tags.has(TAG.predictor) && one(TAG.predictor) !== 1) throw new TiffRefusal("predictor");
  if (tags.has(TAG.tileWidth) || tags.has(TAG.tileOffsets)) throw new TiffRefusal("tiled");

  const offsets = tags.get(TAG.stripOffsets);
  const counts = tags.get(TAG.stripByteCounts);
  if (!offsets || !counts || offsets.length !== counts.length) throw new TiffRefusal("strip");
  const per = one(TAG.rowsPerStrip) ?? height;
  if (!(per >= 1)) throw new TiffRefusal("strip");
  const strips = [];
  let row = 0;
  for (let s = 0; s < offsets.length && row < height; s++) {
    const rows = Math.min(per, height - row);
    const need = rows * width * 4;
    if (counts[s] !== need || offsets[s] + need > size) throw new TiffRefusal("strip");
    strips.push({ offset: offsets[s], length: need, row, rows });
    row += rows;
  }
  if (row !== height || strips.length !== offsets.length) throw new TiffRefusal("rows");
  return { u8, width, height, strips };
}

/**
 * The size and the strip table of a TIFF this reader takes, without reading its
 * pixels. Refuses with a `TiffRefusal` for every file the pixels would be
 * refused for except `alpha`, which only the pixels show.
 *
 * @param {ArrayBuffer|ArrayBufferView} bytes the whole file
 * @returns {{width: number, height: number, strips: {offset: number, length: number, row: number, rows: number}[]}}
 */
export function tiffLayout(bytes) {
  const { width, height, strips } = open(bytes);
  return { width, height, strips };
}

/**
 * The pixels of a TIFF this reader takes: row-major RGBA, four bytes a pixel,
 * upright. `rgba` is a view over `bytes` when the strips are one run in the
 * file, a copy otherwise; a caller that keeps it keeps the file's memory.
 *
 * @param {ArrayBuffer|ArrayBufferView} bytes the whole file
 * @returns {{width: number, height: number, rgba: Uint8Array}}
 */
export function readTiff(bytes) {
  const { u8, width, height, strips } = open(bytes);
  const whole = width * height * 4;
  const run = strips.every((s, i) => i === 0 || s.offset === strips[i - 1].offset + strips[i - 1].length);
  let rgba;
  if (run) rgba = u8.subarray(strips[0].offset, strips[0].offset + whole);
  else {
    rgba = new Uint8Array(whole);
    for (const s of strips) rgba.set(u8.subarray(s.offset, s.offset + s.length), s.row * width * 4);
  }
  for (let i = 3; i < whole; i += 4) if (rgba[i] !== 255) throw new TiffRefusal("alpha");
  return { width, height, rgba };
}
