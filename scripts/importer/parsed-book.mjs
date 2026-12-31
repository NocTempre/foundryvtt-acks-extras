/**
 * A book's text layer, parsed once and saved: the file a seat reads instead of
 * opening the PDF, whichever seat connected the book.
 *
 * One JSON file per book, written by `FilePicker.upload` under the
 * shelf directory, holds what `pageItems` consumes from pdf.js: per page its
 * size and its text runs, after `textRuns` (empty runs and coincident
 * duplicates gone, the word-space boundary kept as `sp`), at full precision,
 * for the pages a scene extraction names the boxes of their placed images, and for
 * each walled scene extraction its traced walls. Furniture, typography and
 * `fuseRuns` still run when the page is read, so a change to `extract.mjs`
 * never invalidates the text; only a change to `textRuns`, to this shape
 * (`PARSE_SCHEMA`) or to the pdf.js build (its version rides the stamp) does.
 * A saved trace is a tracer's output, so it is read only for the extraction inputs
 * and the tracer version it was made from (`wallTraceInputs`); any other is
 * traced live, and the text is read from the file as before.
 *
 *   header  {book, stamp, src, bytes, numPages, title, fonts, placements, walls}
 *           (`src` is the journal's PDF page when the parse was made with one,
 *           else null; a reader does not compare it)
 *   page    [width, height, runs]
 *   run     [str, x, y, width, height, font, sp]   x, y the text matrix's
 *           translation (pdf.js's own origin), font an index into `fonts`
 *   placements  {"<page>": [{x, y, w, h}]}   top-origin page points, as
 *           `placementsOfPage` gives them without the image's name. A page
 *           absent from the map was not saved and is read live; `[]` is a page
 *           saved with no image on it.
 *   walls   {"<scene id>": {inputs, walls, digest}}   `traceWalls` or
 *           `traceStoreys` output in page points, with `inputs` the
 *           `wallTraceInputs` string of the extraction it was traced from. A scene
 *           absent from the map was not traced (its render or trace failed, or
 *           it was not walled then) and is traced live.
 *
 * The file carries no time and no seat, so two seats parsing one PDF write the
 * same bytes under different names where their canvases render alike; a trace
 * is read off a rendered page, so the walls are as alike as the renders.
 * Foundry overwrites no non-media file and deletes none, so every attempt is
 * named uniquely and a stale file stays. A record's journal can be deleted with
 * its files left standing, and a scan of the shelf takes such a book back from
 * them (`takeBack`).
 *
 * What makes a file the book's current text is a pointer on the book's journal
 * (`{stamp, file, src, bytes, numPages, title}`), current while it is complete,
 * its stamp is this build's, and either the journal has no PDF page or its `src`
 * is that page's. A journal with no PDF page is a text-only record, and its
 * pointer's `src` may be null. The pointer is written after the file is up; a
 * peer's pointer that became current while an unforced run parsed is kept and
 * nothing is uploaded. Only a GM seat parses (`canParse`), never a form; any
 * seat reads a current file, and a player seat with none opens the PDF.
 *
 * The text a book prints inside its pictures is read by OCR on a seat that holds
 * the PDF, so the same pointer may carry a second file beside the text: the raw
 * reads of every page the book's cookbook `ocr` instructions need
 * (`savePictures`; the shapes are in `picture-reads.mjs`). The text stands
 * alone and never waits for it. Pictures belong to the text file they were saved
 * beside: a parse writes a pointer that holds none, `follow` keeps them (the
 * same bytes), and a pointer's `pictures` answers only while it names that
 * pointer's own `file`.
 *
 * Fetch, upload, open and the journal are injected, so this holds no Foundry
 * and no PDF engine beyond the version stamp.
 */
import { version } from "../../vendor/pdfjs/pdf.mjs";
import { placementsOfPage, textRuns, traceExtractionWalls } from "./extract.mjs";
import { wallTraceInputs } from "./wall-trace.mjs";
import { releaseDoc } from "../lib/pdf.mjs";
import { progressBar } from "../lib/progress.mjs";
import { BOOKS } from "./books.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { locOr } from "../lib/util.mjs";
import { SavedPictures, ocrPictureExtractions, picturesOf, pictureKey } from "./picture-reads.mjs";

/** The failures of a picture read that mean this seat has no usable PDF: the save stops, and what the world holds stands. */
const NO_PDF_KINDS = new Set(["nopdf", "printing", "gone", "fetch"]);

/**
 * The shape of a saved book, bumped with the shape or with `textRuns` or
 * `placementsOfPage`; part of the stamp. 2 added `placements` and 3 `walls`: a
 * file of an older schema is read by no seat and its book is parsed again on
 * the next GM read. The tracer has its own version (`WALL_TRACE_VERSION`).
 */
export const PARSE_SCHEMA = 3;

/** What a saved book is stamped with: this schema over this pdf.js build. A file with any other stamp is not read. */
export const PARSE_STAMP = `p${PARSE_SCHEMA}-${version}`;

/**
 * A font id as it is saved. pdf.js numbers a font by the document that loaded
 * it (`g_d3_f1`), a counter that runs on across every open in a page, so the
 * same file read twice names its fonts differently. The id is only ever
 * compared within one document, so the document number goes and the load
 * order, which is the same on every open that reads pages in order, stays.
 */
export const fontId = (name) => (typeof name === "string" ? name.replace(/^(g_)?d\d+_/, "$1") : name);

/**
 * Parse every page of an open document into the saved form. Pages are read in
 * order from this open and no other, since the font ids depend on the order
 * fonts load.
 *
 * @param {object} doc a freshly opened pdf.js document
 * @param {object} o
 * @param {string} o.book the registry id
 * @param {string|null} o.src the path the file is served from; null for a book with no PDF page
 * @param {number} o.bytes the file's size in bytes
 * @param {string} o.title the document's own title
 * @param {number[]} [o.placementPages] the 1-based pages whose image placements are saved; a page the document lacks is skipped
 * @param {{id: string, extraction: object}[]} [o.wallScenes] the walled scene extractions whose walls are traced and saved, in the same open and after the pages' text
 * @param {typeof traceExtractionWalls} [o.trace] the tracer, given the open document and an extraction
 * @param {string} [o.stamp]
 * @param {(page: number, total: number) => void} [o.onPage] called after each page is read
 * @returns {Promise<object>} the saved book, ready for `JSON.stringify`
 */
export async function parseDocument(doc, { book, src, bytes, title, placementPages = [], wallScenes = [], trace = traceExtractionWalls, stamp = PARSE_STAMP, onPage = null }) {
  const fonts = [];
  const fontIx = new Map();
  const indexOf = (name) => {
    const id = fontId(name) ?? "";
    if (!fontIx.has(id)) fontIx.set(id, fonts.push(id) - 1);
    return fontIx.get(id);
  };
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    const runs = textRuns(await page.getTextContent());
    pages.push([
      vp.width,
      vp.height,
      runs.map((it) => [it.str, it.transform[4], it.transform[5], it.width, it.height, indexOf(it.fontName), it.spaceBefore === true ? 1 : 0]),
    ]);
    page.cleanup?.();
    onPage?.(n, doc.numPages);
  }
  // After every page's text, so the order fonts load in, and the names they get, are the text pass's alone.
  const placements = {};
  for (const n of [...new Set(placementPages)].filter((n) => Number.isInteger(n) && n >= 1 && n <= doc.numPages).sort((a, b) => a - b)) {
    try {
      const page = await doc.getPage(n);
      placements[n] = (await placementsOfPage(page)).map(({ x, y, w, h }) => ({ x, y, w, h }));
      page.cleanup?.();
    } catch (err) {
      // A page whose operators cannot be read is left out, and a read of it opens the PDF.
      console.warn(`acks-extras | ${book}: the images of page ${n} could not be saved`, err);
    }
  }
  // Last: a render loads fonts, and the text pass's font names depend on what loaded before them.
  const walls = {};
  for (const { id, extraction } of [...wallScenes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    try {
      const traced = await trace(doc, extraction);
      if (traced?.walls?.length) walls[id] = { inputs: wallTraceInputs(extraction), walls: traced.walls, digest: traced.digest };
      else console.warn(`acks-extras | ${book}: the walls of ${id} could not be ${traced ? "found" : "rendered"}, so they are not saved`);
    } catch (err) {
      // A scene whose trace throws is left out, and a rebuild of it traces live and says why.
      console.warn(`acks-extras | ${book}: the walls of ${id} could not be saved`, err);
    }
  }
  return { book, stamp, src, bytes, numPages: doc.numPages, title, fonts, pages, placements, walls };
}

/** One saved page, answering the two calls `pageItems` makes of a pdf.js page. */
class SavedPage {
  #fonts;
  #entry;

  constructor(entry, fonts) {
    this.#entry = entry;
    this.#fonts = fonts;
  }

  getViewport() {
    return { width: this.#entry[0], height: this.#entry[1] };
  }

  /** Fresh items on every call: `textRuns` marks the items it is handed. */
  async getTextContent() {
    return {
      items: this.#entry[2].map(([str, x, y, width, height, font, sp]) => ({
        str,
        transform: [1, 0, 0, 1, x, y],
        width,
        height,
        fontName: this.#fonts[font],
        ...(sp ? { spaceBefore: true } : {}),
      })),
    };
  }

  /** A saved page holds text only; pixel readers take the live document. */
  getOperatorList() {
    throw new Error("a saved page holds no operator list");
  }

  render() {
    throw new Error("a saved page cannot be rendered");
  }
}

/** A saved book read back: the doc-shaped surface `pageItems` and `footerProfile` use, over the text alone. */
export class SavedBook {
  #json;

  /**
   * @param {object} json the parsed file
   * @param {object} [expect] the pointer (and book) the file must answer; a mismatch throws
   */
  constructor(json, expect = null) {
    if (!json || !Array.isArray(json.pages) || !Array.isArray(json.fonts)) throw new Error("not a saved book");
    if (json.pages.length !== json.numPages) throw new Error("a saved book's page count does not match its pages");
    // `src` is not compared: a text saved with no PDF page names none, and the file stands on its own header.
    for (const key of ["book", "stamp", "bytes", "numPages"]) {
      if (expect && key in expect && json[key] !== expect[key]) throw new Error(`a saved book's ${key} is not the pointer's`);
    }
    this.#json = json;
  }

  get numPages() {
    return this.#json.numPages;
  }

  get title() {
    return this.#json.title;
  }

  /**
   * The saved placements of a page, or null when this file does not hold the
   * page's (an older extraction set, a page that could not be read). A copy, so a
   * caller's edit never reaches the next reader.
   * @param {number} n 1-based
   * @returns {{x: number, y: number, w: number, h: number}[]|null}
   */
  placements(n) {
    const boxes = this.#json.placements?.[n];
    return Array.isArray(boxes) ? boxes.map((b) => ({ ...b })) : null;
  }

  /**
   * The saved trace of a scene, or null when this file holds none for it or
   * holds one made from other inputs. A copy, so a caller's edit never reaches
   * the next reader.
   * @param {string} id the scene's cookbook id
   * @param {string} inputs the `wallTraceInputs` of the extraction asking
   * @returns {{walls: object[], digest: object}|null}
   */
  walls(id, inputs) {
    const all = this.#json.walls;
    const entry = all && Object.hasOwn(all, id) ? all[id] : null;
    if (!entry || entry.inputs !== inputs || !Array.isArray(entry.walls)) return null;
    return structuredClone({ walls: entry.walls, digest: entry.digest });
  }

  /** @param {number} n 1-based */
  async getPage(n) {
    const entry = this.#json.pages[n - 1];
    if (!entry) throw new Error(`page ${n} is not in the saved book`);
    return new SavedPage(entry, this.#json.fonts);
  }
}

/**
 * What a run is called in the list of running jobs.
 * @param {string} bookId
 * @returns {string}
 */
const readingLabel = (bookId) =>
  locOr(`${LANG_PREFIX}.ui.progressReadBook`, "{book}").replace("{book}", /** @type {Record<string, {label: string}>} */ (BOOKS)[bookId]?.label ?? bookId);

/**
 * The saved books of a world: which one is current for a book, how it is
 * read, and how it is made.
 */
export class ParsedBooks {
  #stamp;
  #fetch;
  #isGM;
  #formOf;
  #srcOf;
  #placementPagesOf;
  #wallScenesOf;
  #traceWalls;
  #cookbookOf;
  #docOf;
  #pointerOf;
  #writePointer;
  #upload;
  #open;
  #attempt;
  #flights = new Map();
  #pictureFlights = new Map();
  #progress = new Map();
  #onChange;

  /**
   * @param {object} o
   * @param {() => boolean} o.isGM whether this seat is a GM's
   * @param {(bookId: string) => boolean} [o.formOf] whether the book is a form, which is read by field and never saved
   * @param {(bookId: string) => string|null} o.srcOf the path of the journal's PDF page now; null when the book has no PDF page this seat may read
   * @param {(bookId: string) => number[]} [o.placementPagesOf] the pages whose image placements a parse saves, read when a parse starts (the extractions load after this is built)
   * @param {(bookId: string) => {id: string, extraction: object}[]} [o.wallScenesOf] the walled scene extractions whose traced walls a parse saves, read when a parse starts
   * @param {typeof traceExtractionWalls} [o.traceWalls] the tracer a parse runs on each, over the open document
   * @param {(bookId: string) => object|null} [o.cookbookOf] the book's loaded cookbook file, read when a save starts; the pages its `ocr` instructions name are the pictures to save, and none (or no cookbook) means the book has none
   * @param {(bookId: string) => object|null} [o.docOf] the book's session document on this seat, which the pictures are read from; none given, no picture is saved
   * @param {(bookId: string) => object|null} o.pointerOf the pointer stored on the book's journal; null where this seat may not read the record
   * @param {(bookId: string, pointer: object) => Promise<void>} o.writePointer store a pointer on the book's journal
   * @param {(name: string, text: string) => Promise<string>} o.upload put a file under the saved-books directory; resolves its path
   * @param {(bookId: string, buffer: ArrayBuffer) => Promise<{doc: object, numPages: number, title: string}>} o.open open and fingerprint the bytes; rejects for another book
   * @param {() => string} o.attempt a token no other attempt shares, for the file name
   * @param {typeof fetch} [o.fetchImpl]
   * @param {string} [o.stamp]
   * @param {(bookId: string, kind: "state"|"progress") => void} [o.onChange] told when a run starts or ends ("state") and after each page it reads ("progress")
   */
  constructor({ isGM, formOf = () => false, srcOf, placementPagesOf = () => [], wallScenesOf = () => [], traceWalls = traceExtractionWalls, cookbookOf = () => null, docOf = null, pointerOf, writePointer, upload, open, attempt, fetchImpl = (...args) => globalThis.fetch(...args), stamp = PARSE_STAMP, onChange = null }) {
    this.#onChange = onChange;
    this.#isGM = isGM;
    this.#formOf = formOf;
    this.#srcOf = srcOf;
    this.#placementPagesOf = placementPagesOf;
    this.#wallScenesOf = wallScenesOf;
    this.#traceWalls = traceWalls;
    this.#cookbookOf = cookbookOf;
    this.#docOf = docOf;
    this.#pointerOf = pointerOf;
    this.#writePointer = writePointer;
    this.#upload = upload;
    this.#open = open;
    this.#attempt = attempt;
    this.#fetch = fetchImpl;
    this.#stamp = stamp;
  }

  get stamp() {
    return this.#stamp;
  }

  /** Whether a pointer is complete and this build's: the part of "current" that needs no journal. */
  #wellFormed(pointer) {
    return (
      !!pointer &&
      pointer.stamp === this.#stamp &&
      typeof pointer.file === "string" &&
      !!pointer.file &&
      pointer.numPages > 0 &&
      pointer.bytes > 0
    );
  }

  /**
   * The pointer for a book when it is current: this build's stamp, complete,
   * readable by this seat, and either the journal has no PDF page or the
   * pointer's `src` is the page's now. A re-staged book or an older build
   * answers null, and a form never has one.
   */
  pointer(bookId) {
    if (this.#formOf(bookId)) return null;
    const pointer = this.#pointerOf(bookId);
    if (!this.#wellFormed(pointer)) return null;
    const src = this.#srcOf(bookId);
    return !src || pointer.src === src ? pointer : null;
  }

  /** The path of the journal's PDF page now; null when the book has none this seat may read. A handle follows it when its own path goes stale. */
  shelfSrc(bookId) {
    return this.#srcOf(bookId);
  }

  /** Whether this seat may make a saved book: a GM seat, for a book that is not a form. */
  canParse(bookId) {
    return !!this.#isGM() && !this.#formOf(bookId);
  }

  /** Whether a book can have saved text at all, on any seat: it is not a form. */
  savable(bookId) {
    return !this.#formOf(bookId);
  }

  /**
   * The pointer the book's journal holds, current or not; null when none was
   * ever written or this seat may not read the record. A stored pointer that
   * `pointer` refuses is a stale one.
   */
  stored(bookId) {
    return this.#pointerOf(bookId) ?? null;
  }

  /** The path the journal's PDF page names now; null when the book has none this seat may read. */
  src(bookId) {
    return this.#srcOf(bookId) ?? null;
  }

  /**
   * The page a run on this seat has reached and the book's page count, or null
   * while none has read a page, and for a run of a file that is no longer the
   * journal's PDF page (the guard at the run's end refuses its result).
   */
  progress(bookId) {
    const reached = this.#progress.get(bookId);
    if (!reached || reached.src !== this.#srcOf(bookId)) return null;
    return { page: reached.page, total: reached.total };
  }

  #changed(bookId, kind) {
    try {
      this.#onChange?.(bookId, kind);
    } catch (err) {
      console.warn("acks-extras | a saved-book listener failed", err);
    }
  }

  /** Whether a run is making this book's text now, from any caller on this seat. */
  reading(bookId) {
    return this.#flights.has(bookId);
  }

  /** Resolves once no run of this seat is making the book's text, whatever the runs' outcome. */
  async settled(bookId) {
    while (this.#flights.has(bookId)) await this.#flights.get(bookId).promise.catch(() => {});
  }

  /**
   * Carry a current text over to a file the journal's PDF page newly names,
   * without parsing: a stored pointer that is complete, this build's, and was
   * read from as many bytes as the new file has is rewritten with the page's
   * `src` and returned, its saved pictures kept (the same bytes). A pointer already naming `src` is returned as it stands.
   * Answers null where a parse is needed: this seat may not make text, the page
   * does not name `src`, no usable pointer is stored, or the sizes differ.
   *
   * @param {string} bookId
   * @param {object} o
   * @param {string} o.src the path the journal's PDF page names now
   * @param {number} o.bytes the new file's size in bytes
   * @returns {Promise<object|null>} the pointer now current, or null
   */
  async follow(bookId, { src, bytes }) {
    if (!this.canParse(bookId) || !src || this.#srcOf(bookId) !== src) return null;
    const stored = this.#pointerOf(bookId);
    if (!this.#wellFormed(stored) || stored.bytes !== bytes) return null;
    if (stored.src === src) return stored;
    const pointer = { ...stored, src };
    await this.#writePointer(bookId, pointer);
    return pointer;
  }

  /**
   * Take back a text saved on the server for a book whose record is gone: a
   * record's journal can be deleted and no file is. The newest of the book's
   * texts of this build's stamp that reads as its own becomes the pointer of a
   * text-only record, with the newest picture reads saved beside that text. A
   * file that does not read is passed over.
   *
   * @param {string} bookId
   * @param {string[]} paths the served paths of the directory the saved files are in
   * @returns {Promise<object|null>} the pointer written; null where this seat makes no text, the book has a current
   *   text or a PDF page, or none of the files is its
   */
  async takeBack(bookId, paths) {
    if (!this.canParse(bookId) || this.#srcOf(bookId) || this.pointer(bookId)) return null;
    const saved = this.#savedFiles(bookId, paths);
    const texts = await this.#newestFirst(saved.texts);
    const pictures = texts.length ? await this.#newestFirst(saved.pictures) : [];
    const header = { book: bookId, stamp: this.#stamp };
    for (const file of texts) {
      const json = await this.#savedJson(file, (read) => new SavedBook(read, header));
      const pointer = json && { stamp: this.#stamp, file, src: null, bytes: json.bytes, numPages: json.numPages, title: json.title };
      if (!this.#wellFormed(pointer)) continue;
      for (const path of pictures) {
        const reads = await this.#savedJson(path, (read) => new SavedPictures(read, { ...pointer, book: bookId }));
        if (!reads) continue;
        pointer.pictures = { file: path, text: file, keys: Object.entries(reads.pages).map(([page, { inputs }]) => pictureKey(page, inputs)) };
        break;
      }
      // The reads took time: a record a peer made meanwhile stands.
      if (this.#srcOf(bookId) || this.pointer(bookId)) return null;
      await this.#writePointer(bookId, pointer);
      return pointer;
    }
    return null;
  }

  /**
   * The book's saved files of this build among `paths`, told by the names they
   * are uploaded under: a text is `<book>-<stamp>-<attempt>.json`, its picture
   * reads `<book>-<stamp>-pictures-<attempt>.json`.
   */
  #savedFiles(bookId, paths) {
    const found = { texts: [], pictures: [] };
    const lead = `${bookId}-${this.#stamp}-`;
    for (const path of paths) {
      const name = decodeURIComponent(path.slice(path.lastIndexOf("/") + 1));
      if (!name.startsWith(lead) || !name.endsWith(".json")) continue;
      found[name.startsWith(`${lead}pictures-`) ? "pictures" : "texts"].push(path);
    }
    return found;
  }

  /** Paths by when the server says their files were written, newest first; a single one is not asked about. */
  async #newestFirst(paths) {
    if (paths.length < 2) return paths;
    const dated = await Promise.all(paths.map(async (path) => {
      const head = await this.#fetch(path, { method: "HEAD" }).catch(() => null);
      return { path, at: Date.parse(head?.headers?.get("last-modified") ?? "") || 0 };
    }));
    return dated.sort((a, b) => b.at - a.at).map(({ path }) => path);
  }

  /** A saved file's JSON once `check` has accepted it, or null for one that does not answer or is not what its name says. */
  async #savedJson(path, check) {
    try {
      const resp = await this.#fetch(path);
      if (!resp?.ok) throw new Error(`could not read it (${resp?.status})`);
      const json = await resp.json();
      check(json);
      return json;
    } catch (err) {
      console.debug(`acks-extras | ${path} was passed over`, err);
      return null;
    }
  }

  /** Fetch a saved file, once more where the request itself was cut off: a seat with no PDF has nothing else to read. */
  async #fetchSaved(/** @type {string} */ file) {
    return this.#fetch(file).catch(() => this.#fetch(file));
  }

  /**
   * Read the saved book a pointer names. Rejects when the file is gone or is
   * not the book the pointer says, and the reader then opens the PDF.
   */
  async read(bookId, pointer = this.pointer(bookId)) {
    if (!pointer) throw new Error(`${bookId}: no saved text is current`);
    const resp = await this.#fetchSaved(pointer.file);
    if (!resp?.ok) throw new Error(`${bookId}: could not read ${pointer.file} (${resp?.status})`);
    return new SavedBook(await resp.json(), { ...pointer, book: bookId });
  }

  /** Whether the pointer's saved pictures cover every page of `extractions`, as made with the inputs the extractions carry now. */
  #picturesCover(pointer, extractions) {
    const keys = picturesOf(pointer)?.keys ?? [];
    return extractions.every(({ page, inputs }) => keys.includes(pictureKey(page, inputs)));
  }

  /**
   * Whether the book's saved pictures are complete: its cookbook reads no
   * picture through OCR, or the current text's pointer carries reads of every
   * page it needs made with the extractions' inputs now. False where no text is
   * current. Nothing is fetched.
   */
  picturesCurrent(bookId) {
    const extractions = this.#extractions(bookId);
    if (!extractions.length) return true;
    const pointer = this.pointer(bookId);
    return !!pointer && this.#picturesCover(pointer, extractions);
  }

  /** Whether a run of this seat is saving this book's picture reads now. */
  savingPictures(bookId) {
    return this.#pictureFlights.has(bookId);
  }

  /**
   * Read the saved picture reads a pointer names. Rejects when the pointer
   * carries none for its own text file, or the file is gone or is not the book's
   * (the text it was saved beside, the book, the stamp and the byte count must be
   * the pointer's).
   */
  async readPictures(bookId, pointer = this.pointer(bookId)) {
    const pictures = picturesOf(pointer);
    if (!pictures) throw new Error(`${bookId}: no saved picture reads are current`);
    const resp = await this.#fetchSaved(pictures.file);
    if (!resp?.ok) throw new Error(`${bookId}: could not read ${pictures.file} (${resp?.status})`);
    return new SavedPictures(await resp.json(), { ...pointer, book: bookId });
  }

  /**
   * Save the raw OCR reads of the pages the book's cookbook `ocr` instructions
   * need, so a seat with no PDF imports those entries from the world's copy. A
   * GM seat that holds the PDF makes them, after the text is current: the
   * reads go up as one file beside the text, and the pointer is rewritten with
   * `pictures` once it is up. A failure here never touches the text or the
   * pointer's other fields. What is wrong with the seat or the book resolves
   * with `skipped` saying why; a failed upload or pointer write rejects, and the
   * caller catches it.
   *
   * One run per book at a time; a second caller takes the first's result. Unforced,
   * a book whose saved pictures are current is not read again, and a page already
   * saved with the extraction's inputs is carried, so only a page that is new or
   * whose extraction changed is read. `force` reads every page from the PDF again
   * (a Read again), carrying a saved page only where its fresh read fails. A
   * forced call that finds an unforced run in flight starts after it. A pointer
   * that moved while the run read (another text file, or no longer current)
   * adopts nothing and the uploaded file stays unreferenced; an unforced run whose
   * pictures a peer completed meanwhile keeps the peer's.
   *
   * @param {string} bookId
   * @param {object} [o]
   * @param {boolean} [o.force] read every page again although the pictures are current
   * @returns {Promise<{pointer: object|null, fresh: boolean, skipped: string|null}>} `fresh` says this run wrote the pointer; `skipped` is `not-gm`, `no-ocr` (no instruction needs a picture), `no-text` (no current text), `current`, `no-pdf` (this seat has none, or another printing), `unread` (no page could be read) or `moved`
   */
  savePictures(bookId, { force = false } = {}) {
    let flight = this.#pictureFlights.get(bookId);
    if (flight && force && !flight.force) {
      const after = flight.promise.catch(() => {});
      flight = this.#flyPictures(bookId, after.then(() => this.#savePictures(bookId, true)), true);
    } else if (!flight) {
      flight = this.#flyPictures(bookId, this.#savePictures(bookId, force), force);
    }
    return flight.promise;
  }

  /** Record a picture save as the book's picture flight until it settles. */
  #flyPictures(bookId, run, force) {
    const flight = { force, promise: null };
    flight.promise = run.finally(() => {
      if (this.#pictureFlights.get(bookId) === flight) this.#pictureFlights.delete(bookId);
    });
    this.#pictureFlights.set(bookId, flight);
    return flight;
  }

  /** The pages the book's cookbook reads through OCR, each with its picture extraction and the inputs a read of it is keyed by. */
  #extractions(bookId) {
    return ocrPictureExtractions(this.#cookbookOf(bookId));
  }

  /**
   * The raw box reads of a page from the PDF this seat holds, read afresh whatever the
   * session already holds for the page, since a held read may be of another file.
   * Rejects with kind `nopdf` where the seat holds none, and `printing` where the PDF's
   * page count is not `pages`. The OCR engine is imported on the first read.
   */
  async #readPicture(bookId, page, picture, o) {
    return (await import("./picture-text.mjs")).pictureBoxReads(this.#docOf(bookId), page, picture, o);
  }

  async #savePictures(bookId, force) {
    const skip = (pointer, skipped) => ({ pointer: pointer ?? null, fresh: false, skipped });
    if (!this.canParse(bookId)) return skip(null, "not-gm");
    const extractions = this.#extractions(bookId);
    if (!extractions.length || !this.#docOf) return skip(this.pointer(bookId), "no-ocr");
    await this.settled(bookId);
    // A copy: a journal update may merge into the object it handed out, and a moved pointer is told by comparing with this.
    const current = this.pointer(bookId);
    if (!current) return skip(null, "no-text");
    const pointer = structuredClone(current);
    if (!force && this.#picturesCover(pointer, extractions)) return skip(pointer, "current");
    const held = await this.readPictures(bookId, pointer).catch(() => null);
    const pages = {};
    let read = 0;
    let stopped = false;
    for (const { page, picture, inputs } of extractions) {
      const carried = held?.reads(page, inputs) ?? null;
      if (carried && !force) {
        pages[page] = { inputs, boxReads: carried };
        continue;
      }
      try {
        pages[page] = { inputs, boxReads: await this.#readPicture(bookId, page, picture, { fresh: true, pages: pointer.numPages }) };
        read++;
      } catch (err) {
        if (carried) pages[page] = { inputs, boxReads: carried };
        if (NO_PDF_KINDS.has(err?.kind)) {
          stopped = true;
          break;
        }
        console.warn(`acks-extras | ${bookId}: the picture of page ${page} could not be read, so it is not saved`, err);
      }
    }
    if (!read) return skip(pointer, stopped ? "no-pdf" : "unread");
    // Another text file, or none current, means the reads were made against a file the pointer no longer names.
    const before = this.pointer(bookId);
    if (before?.file !== pointer.file) return skip(before, "moved");
    if (!force && this.#picturesCover(before, extractions)) return skip(before, "current");
    const file = await this.#upload(
      `${bookId}-${this.#stamp}-pictures-${this.#attempt()}.json`,
      JSON.stringify({ book: bookId, stamp: this.#stamp, text: pointer.file, bytes: pointer.bytes, pages }),
    );
    // The upload took time: the pointer is read again, so a follow's new `src` is kept and a moved pointer adopts nothing.
    const now = this.pointer(bookId);
    if (now?.file !== pointer.file) return skip(now, "moved");
    if (!force && this.#picturesCover(now, extractions)) return skip(now, "current");
    const keys = Object.entries(pages).map(([page, { inputs }]) => pictureKey(page, inputs));
    const written = { ...now, pictures: { file, text: now.file, keys } };
    await this.#writePointer(bookId, written);
    return { pointer: written, fresh: true, skipped: null };
  }

  /**
   * Make a book's saved text: fetch the PDF (or take the caller's bytes), open
   * and fingerprint it, parse every page, upload the file, then write the
   * pointer. One run per book at a time; a second caller takes the first's
   * result. A book whose pointer is already current is not parsed again, unless
   * `force` asks for a fresh run: the old file stays where it is and the
   * pointer moves only once the new one is up, so a failed run leaves the book
   * as it was. A forced call that finds an unforced run in flight starts after
   * it rather than taking its result. An unforced run whose pointer became
   * current while it parsed (a peer's) uploads nothing and answers that pointer
   * with `fresh: false`.
   *
   * @param {string} bookId
   * @param {object} [o]
   * @param {() => Promise<ArrayBuffer>} [o.getBytes] the file's bytes where the caller holds them, else the journal's PDF page is fetched; a book with no PDF page needs them (the run rejects with kind `nopdf` otherwise)
   * @param {string|null} [o.src] the path those bytes are of; the parse refuses unless it is the journal's PDF page now, since a pointer names the file of the page and a parse of another file would be served as its text. Null claims no path.
   * @param {boolean} [o.force] parse again although the pointer is current
   * @returns {Promise<{pointer: object, fresh: boolean}>} `fresh` says this run opened and fingerprinted the file and wrote the pointer
   */
  prepare(bookId, { getBytes = null, src = null, force = false } = {}) {
    let flight = this.#flights.get(bookId);
    if (flight && force && !flight.force) {
      const after = flight.promise.catch(() => {});
      flight = this.#fly(bookId, after.then(() => this.#prepare(bookId, getBytes, src, true)), true);
    } else if (!flight) {
      flight = this.#fly(bookId, this.#prepare(bookId, getBytes, src, force), force);
    }
    return flight.promise;
  }

  /** Record a run as the book's flight until it settles; `reading` answers from it. */
  #fly(bookId, run, force) {
    const flight = { force, promise: null };
    flight.promise = run.finally(() => {
      if (this.#flights.get(bookId) === flight) {
        this.#flights.delete(bookId);
        this.#progress.delete(bookId);
        this.#changed(bookId, "state");
      }
    });
    this.#flights.set(bookId, flight);
    this.#changed(bookId, "state");
    return flight;
  }

  async #prepare(bookId, getBytes, bytesSrc, force = false) {
    if (!this.canParse(bookId)) throw new Error(`${bookId}: this seat does not make saved text`);
    const current = force ? null : this.pointer(bookId);
    if (current) return { pointer: current, fresh: false };
    const src = this.#srcOf(bookId);
    if (bytesSrc && bytesSrc !== src) throw new Error(`${bookId}: the bytes are of ${bytesSrc}, not of the shelf's ${src}`);
    if (!getBytes && !src) throw Object.assign(new Error(`${bookId}: there is no PDF to make its text from`), { kind: "nopdf" });
    const buffer = await (getBytes ?? (() => this.#fetchBytes(src)))();
    // The open hands the buffer to pdf.js, which detaches it.
    const bytes = buffer.byteLength;
    const { doc, numPages, title } = await this.#open(bookId, buffer);
    let saved;
    // The Books tab's row shows the pages too; this is the line a run that had to make the text first waits behind.
    const bar = progressBar(readingLabel(String(bookId)), numPages, { toast: false });
    try {
      saved = await parseDocument(doc, {
        book: bookId,
        src,
        bytes,
        title,
        placementPages: this.#placementPagesOf(bookId) ?? [],
        wallScenes: this.#wallScenesOf(bookId) ?? [],
        trace: this.#traceWalls,
        stamp: this.#stamp,
        onPage: (page, total) => {
          this.#progress.set(bookId, { page, total, src });
          bar.step();
          this.#changed(bookId, "progress");
        },
      });
    } finally {
      bar.finish();
      await releaseDoc(doc);
    }
    // A book re-staged while it parsed is another file: the pointer would name a parse of the old one.
    if (this.#srcOf(bookId) !== src) throw Object.assign(new Error(`${bookId}: its file changed while it was parsed`), { kind: "moved" });
    // A text a peer made current meanwhile stands, and nothing is uploaded.
    const peer = force ? null : this.pointer(bookId);
    if (peer) return { pointer: peer, fresh: false };
    const file = await this.#upload(`${bookId}-${this.#stamp}-${this.#attempt()}.json`, JSON.stringify(saved));
    const pointer = { stamp: this.#stamp, file, src, bytes, numPages, title };
    await this.#writePointer(bookId, pointer);
    return { pointer, fresh: true };
  }

  async #fetchBytes(src) {
    const resp = await this.#fetch(src);
    if (!resp?.ok) throw new Error(`could not read ${src} (${resp?.status})`);
    return resp.arrayBuffer();
  }
}
