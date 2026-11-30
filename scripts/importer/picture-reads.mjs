/**
 * What a book's saved picture reads are made of, kept free of the OCR engine so
 * the saved-text store and the book handle can use it without loading one.
 *
 * A picture's text is read by OCR on a seat that holds the PDF
 * (`picture-text.mjs`); the raw reads of every page the book's cookbook `ocr`
 * instructions need are saved beside the book's text, so a seat with no PDF
 * imports those entries from the world's copy. The file and the pointer's
 * `pictures` block:
 *
 *   file      {book, stamp, text, bytes, pages}
 *   pages     {"<page>": {inputs, boxReads}}   `boxReads` as `readBoxReads` makes
 *             them, before any correction; `inputs` is `pictureReadInputs` of the
 *             extraction the read was made with
 *   pointer   pictures: {file, text, keys}   `keys` lists `pictureKey` of each
 *             saved page, a list so a rewrite of the pointer replaces it whole
 *
 * Pictures are bound to the text file they were saved beside: a pointer's
 * `pictures` answers only while its `text` is the pointer's own `file`, and the
 * file's header must name the same text. Every parse uploads under a fresh name,
 * so no re-parse can inherit the pictures of another file, whatever a journal
 * update does to keys the new pointer does not carry.
 */
import { hash36 } from "./printed-name.mjs";

/** The integer scale a picture is read at. */
export const SCALE = 2;

/** Source samples added on every side of a box before it is cut. */
export const BOX_PAD = 4;

/**
 * Bumped with the OCR engine or the pinned pixel path (`ocr.mjs`): it is part of
 * every read's inputs, so a read made by another engine is not served.
 */
export const PICTURE_READ_VERSION = 1;

/**
 * Everything of a page's extraction that decides its raw read, as one string: the
 * read version, the scale and padding, the picture's size and each box with its
 * mode. The corrections are not in it: they are applied after the read, so a
 * extraction edited only there is still served the saved read.
 *
 * @param {{size: {w: number, h: number}, read: {box: object, psm: number}[]}} picture a page's extraction
 */
export const pictureReadInputs = (picture) =>
  JSON.stringify([
    PICTURE_READ_VERSION,
    SCALE,
    BOX_PAD,
    picture?.size?.w ?? null,
    picture?.size?.h ?? null,
    (picture?.read ?? []).map(({ box, psm }) => [box?.x0 ?? null, box?.x1 ?? null, box?.y0 ?? null, box?.y1 ?? null, psm ?? null]),
  ]);

/** The pointer's short key of one saved page: the page and a hash of the inputs it was read with. */
export const pictureKey = (page, inputs) => `${page}:${hash36(inputs)}`;

/**
 * The pages a book's cookbook reads through OCR: every page an `ocr`
 * instruction of its entries names and the file has a picture extraction for,
 * ascending, with the extraction and its `pictureReadInputs`. Empty for a book
 * with no such instruction, and for a cookbook not yet loaded.
 *
 * @param {object|null} cookbook a book's loaded cookbook file
 * @returns {{page: number, picture: object, inputs: string}[]}
 */
export function ocrPictureExtractions(cookbook) {
  const pages = new Set();
  for (const entry of Object.values(cookbook?.entries ?? {})) {
    for (const instr of Object.values(entry?.fields ?? {})) {
      if (instr?.op === "ocr" && Number.isInteger(Number(instr.page))) pages.add(Number(instr.page));
    }
  }
  return [...pages]
    .sort((a, b) => a - b)
    .filter((page) => cookbook?.pictures?.[page])
    .map((page) => ({ page, picture: cookbook.pictures[page], inputs: pictureReadInputs(cookbook.pictures[page]) }));
}

/**
 * The pictures block of a pointer when it answers for that pointer's text:
 * well formed and saved beside the pointer's own `file`. Null otherwise, so a
 * pointer with none, or one carried over to another text file, has no pictures.
 */
export function picturesOf(pointer) {
  const pictures = pointer?.pictures;
  if (!pictures || typeof pictures.file !== "string" || !pictures.file || !Array.isArray(pictures.keys)) return null;
  return pictures.text === pointer.file ? pictures : null;
}

/** A book's saved picture reads, read back: the raw reads of a page for the extraction inputs that made them. */
export class SavedPictures {
  #json;

  /**
   * @param {object} json the parsed file
   * @param {object} [expect] the pointer (and book) the file must answer; a mismatch throws
   */
  constructor(json, expect = null) {
    if (!json || typeof json.pages !== "object" || !json.pages) throw new Error("not saved picture reads");
    for (const [key, from] of [["book", "book"], ["stamp", "stamp"], ["bytes", "bytes"], ["text", "file"]]) {
      if (expect && from in expect && json[key] !== expect[from]) throw new Error(`saved picture reads' ${key} is not the pointer's`);
    }
    this.#json = json;
  }

  /**
   * The raw box reads of a page, or null when this file holds none for it or
   * holds one made from other inputs. A copy, so a caller's edit never reaches
   * the next reader.
   *
   * @param {number} page
   * @param {string} inputs `pictureReadInputs` of the extraction asking
   * @returns {object[]|null}
   */
  reads(page, inputs) {
    const entry = Object.hasOwn(this.#json.pages, page) ? this.#json.pages[page] : null;
    if (!entry || entry.inputs !== inputs || !Array.isArray(entry.boxReads)) return null;
    return structuredClone(entry.boxReads);
  }
}
