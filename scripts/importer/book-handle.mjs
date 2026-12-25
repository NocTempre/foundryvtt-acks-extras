/**
 * A book as the session holds it: a doc-shaped handle that fetches nothing
 * until something needs the file.
 *
 * A handle answers `numPages` and `title` at once (from the book's saved text
 * when one is current, else the registry row, until a live open reports the
 * file's own), carries the book's typography, and stands in `sessionDocs`
 * where a pdf.js document stood, so every reader keeps its `doc.getPage(n)` /
 * `doc.numPages` shape. Its two states:
 *
 *   registered  placed at join; the file has not been asked for.
 *   verified    the book can be read: a live open fingerprinted the file and its
 *               document is still held, or a current saved text was read whole
 *               and its PDF page (where the journal has one) did not answer at
 *               another size, or this seat just parsed it. An idle release
 *               lapses a vouching and a document that can be fetched again.
 *
 * Reads verify before their first page; deletes ask `verified` and never run
 * on a registered handle (`verifiedDoc`). A page's text comes from the saved
 * text (`parsed-book.mjs`) when its pointer is current and from the live pdf.js
 * document otherwise; a GM seat with no current pointer on a staged book makes
 * the saved text first (`prepare`), a player seat never does. The saved text
 * stands on its own fingerprint (its header, this build's stamp, and the
 * registry's identification of the book): the world's text answers on a seat
 * that holds no PDF, and a PDF page that is gone or unreachable refuses
 * nothing. A PDF page that answers at another size than the text was read from
 * refuses the book, whatever document this seat holds. The saved text also
 * holds the image placements of the pages a scene extraction names
 * (`savedPlacements`) and each walled scene's traced walls (`savedWalls`), so a
 * rebuild whose pictures are cached opens no PDF. The raw OCR reads of the
 * pictures whose text the cookbook reads (`savedPictureReads`) are a second
 * file beside the text, so a seat with no PDF reads those entries too.
 *
 * The pixel readers take the live document (`liveDoc`), which comes from the
 * first of: the document the handle holds, the journal's PDF page (`src`), the
 * injected `local` (the PDF this seat holds without asking), else it throws kind
 * `nopdf`, which a reader counts and goes on without. A document whose page
 * count is not the saved text's throws kind `printing`. It opens on the first
 * call, is kept while a hold stands (`holdingLive`), and is released after
 * `IDLE_MS` with no read; a handle with no `src` keeps the document it was
 * given, since nothing can fetch it again.
 *
 * A handle follows its book's journal: when the journal's PDF page is
 * re-pointed (`src` changes) the handle drops its live document, its vouching
 * and its saved text, takes the new path, and reads, verifies and parses that
 * file as a fresh handle would; a handle with no `src` and no document takes
 * the path of a page staged later. Nothing it holds of the old file answers for
 * the new one, and a parse it started before the change is not recorded. It
 * follows a change of the journal and never a difference from it: a file this
 * seat connected on purpose (`adopt`) stays the handle's until the journal
 * moves, and the saved text is the world's whichever file this seat holds.
 *
 * Fetch, open, the local source and the saved-text store are injected, so the
 * handle holds no PDF engine and no Foundry: `open(buffer)` fingerprints and
 * returns `{doc, numPages, title}`, or throws for a file that is another book.
 */
import { releaseDoc } from "./release-doc.mjs";
import { identifyBook } from "./books.mjs";
import { picturesOf } from "./picture-reads.mjs";

/**
 * An error that says what kind of failure it is, which is what the Books tab
 * words: `gone` (the file answers 404), `size` (it answers at another size
 * than its saved text was read from), `wrong` (it fingerprints as another
 * book; set by the open), `nopdf` (no PDF is on this seat or the server),
 * `printing` (this seat's PDF has another page count than the saved text),
 * `fetch` (a request failed in some other way) or `other`.
 */
const failure = (message, kind, extra = {}) => Object.assign(new Error(message), { kind, ...extra });

/** The kind a failed response is: a 404 is the file gone, anything else a request that failed. */
const httpKind = (status) => (status === 404 ? "gone" : "fetch");

/** A fresh buffer of bytes a source handed over (a buffer, a typed array or a blob), which a caller may let pdf.js detach; null for none. */
async function toBuffer(bytes) {
  if (!bytes) return null;
  if (typeof bytes.arrayBuffer === "function") return bytes.arrayBuffer();
  if (ArrayBuffer.isView(bytes)) return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  return bytes instanceof ArrayBuffer ? bytes.slice(0) : null;
}

/** How long a live document stays open after its last read, in milliseconds. Longer than the slowest page render. */
export const IDLE_MS = 120_000;

/** Open `holdingLive` scopes; no handle releases its live document while one stands. */
let holds = 0;

/**
 * Run `run` with every handle's live document kept open, so a bulk run
 * (the import chain, a repair) opens each book once. The scopes nest; the
 * idle grace starts when the outermost one ends.
 */
export async function holdingLive(run) {
  holds++;
  try {
    return await run();
  } finally {
    holds--;
  }
}

/** Whether a `holdingLive` scope stands. */
export const liveHeld = () => holds > 0;

/** A book's handle in `sessionDocs`: the doc-shaped surface described in the file header. */
export class BookHandle {
  #bookId;
  #src;
  #numPages;
  #title;
  #open;
  #fetch;
  #local;
  #doc = null;
  #opening = null;
  #verified = false;
  #vouched = false;
  #verifying = null;
  #verifyingPrepares = true;
  #refusal = null;
  #parsed;
  #saved = null;
  #savedPictures = null;
  #badText = null;
  #localMiss = false;
  #nopdf = null;
  #noParse = false;
  #timer = null;
  #gone = false;
  #idleMs;
  #epoch = 0;
  #seen;
  #row;
  #onChange;

  /**
   * @param {object} o
   * @param {string} o.bookId the registry id
   * @param {string|null} o.src a fetchable path of the file; null for a file only this seat holds, or a book with no PDF page
   * @param {number} o.numPages the registry row's page count, until saved text or a live open reports the file's
   * @param {string} o.title the registry row's label, until saved text or a live open reports the file's
   * @param {(buffer: ArrayBuffer) => Promise<{doc: object, numPages: number, title: string}>} o.open
   *   opens and fingerprints the bytes; rejects for another book
   * @param {typeof fetch} [o.fetchImpl]
   * @param {number} [o.idleMs] how long the live document outlives its last read
   * @param {import("./parsed-book.mjs").ParsedBooks|null} [o.parsed] the saved-text store; with none every read opens the PDF
   * @param {((bookId: string) => Promise<ArrayBuffer|Uint8Array|Blob|null>)|null} [o.local] the book's bytes where this seat holds the PDF and may read it without asking (a bridge, a remembered address, a folder already granted); null for none. A miss is remembered until an idle release.
   * @param {((bookId: string) => void)|null} [o.onChange] told, after the handle has recorded it, that the book's refusal was set, cleared or changed in kind
   */
  constructor({ bookId, src = null, numPages = 0, title = "", open, fetchImpl = (...args) => globalThis.fetch(...args), idleMs = IDLE_MS, parsed = null, local = null, onChange = null }) {
    this.#onChange = onChange;
    this.#idleMs = idleMs;
    this.#bookId = bookId;
    this.#src = src;
    this.#numPages = numPages;
    this.#title = title;
    this.#open = open;
    this.#fetch = fetchImpl;
    this.#local = local;
    this.#parsed = parsed;
    this.#seen = parsed?.shelfSrc(bookId) ?? null;
    this.#row = { numPages, title };
  }

  /** Marks a handle where a plain document would not carry one. */
  get isBookHandle() {
    return true;
  }

  get bookId() {
    return this.#bookId;
  }

  get src() {
    return this.#src;
  }

  /**
   * Whether this seat holds a PDF it can read from: a document it holds, or a
   * path to fetch one from. A handle with neither answers from the world's
   * saved text alone, and a pixel read of it asks `local` once and then counts
   * the picture as needing the PDF.
   */
  get hasFile() {
    return !!this.#doc || !!this.#src;
  }

  /**
   * Take the journal's path when the journal has moved to one that is not this
   * handle's. A handle whose journal has not moved, one holding a file this seat
   * picked (no `src`, a document), a book whose journal has no PDF page, and a
   * journal that moved to the path the handle already holds (a staging adopts
   * the new path before it writes the journal) keep what they have; a handle
   * with no `src` and no document takes the new path. Runs at the head of every
   * read, so a stale handle is corrected before it serves a page, a placement
   * or a verdict.
   */
  #follow() {
    const now = this.#parsed?.shelfSrc(this.#bookId) ?? null;
    if (now === this.#seen) return;
    this.#seen = now;
    if (!now || now === this.#src || (!this.#src && this.#doc)) return;
    const doc = this.#doc;
    this.#epoch++;
    this.#src = now;
    this.#doc = null;
    this.#opening = null;
    this.#verifying = null;
    this.#verified = false;
    this.#vouched = false;
    this.#numPages = this.#row.numPages;
    this.#title = this.#row.title;
    this.#saved = null;
    this.#savedPictures = null;
    this.#badText = null;
    this.#localMiss = false;
    this.#nopdf = null;
    this.#noParse = false;
    this.#refusal = null;
    clearTimeout(this.#timer);
    this.#timer = null;
    releaseDoc(doc).catch(() => {});
  }

  /** The book's current saved text's pointer, unless its file was found unusable this window. */
  #pointer() {
    const pointer = this.#parsed?.pointer(this.#bookId);
    return pointer && pointer.file !== this.#badText ? pointer : null;
  }

  /** The saved text's page count while one is current, else the file's once a live open reported it, else the registry row's. */
  get numPages() {
    return this.#pointer()?.numPages ?? this.#numPages;
  }

  get title() {
    return this.#pointer()?.title ?? this.#title;
  }

  /**
   * Whether the book is known to be readable and to be this book: the only
   * state a delete may rest on. A held live document, or a vouching that has
   * not lapsed.
   */
  get verified() {
    return this.#verified || this.#vouched;
  }

  /**
   * Why the file could not be verified, as the Error of the last refusal, or
   * null. Only a check made by a read, a repair or a re-read sets it, so a
   * handle nothing has touched answers null; the next check that passes clears it.
   * The error carries `refusedSrc`, the path it was recorded against, and the
   * handle follows its journal first, so a journal that moved on holds none.
   */
  get refusal() {
    this.#follow();
    return this.#refusal;
  }

  /**
   * Record or clear the refusal, then tell `onChange` where it changed what a row would say.
   * Recording one lapses the vouching, the verified mark and the saved text read, so the next
   * `verify` asks again and a refused file never licenses a delete.
   */
  #setRefusal(next) {
    const was = this.#refusal;
    this.#refusal = next;
    if (next) {
      this.#verified = false;
      this.#vouched = false;
      this.#saved = null;
      this.#savedPictures = null;
    }
    if (!!was === !!next && was?.kind === next?.kind && was?.refusedSrc === next?.refusedSrc) return;
    try {
      this.#onChange?.(this.#bookId);
    } catch (err) {
      console.warn(`acks-extras | ${this.#bookId}: a refusal listener failed`, err);
    }
  }

  /** Whether a live pdf.js document is held now. */
  get isLive() {
    return !!this.#doc;
  }

  /**
   * Hand the handle a document a caller already opened and fingerprinted
   * (`src` is the path it was fetched from, null for a picked file), so a
   * connect or a staging leaves the handle verified and holding it.
   * @param {{doc: object, numPages: number, title: string, src?: string|null}} opened
   */
  adopt({ doc, numPages, title, src = null }) {
    if (this.#doc && this.#doc !== doc) releaseDoc(this.#doc).catch(() => {});
    this.#doc = doc;
    this.#numPages = numPages;
    this.#title = title;
    this.#src = src;
    this.#nopdf = null;
    this.#verified = true;
    this.#setRefusal(null);
    this.#gone = false;
    this.#arm();
    return this;
  }

  /**
   * The error a document of `numPages` pages earns against the current saved
   * text (kind `printing`: it is another printing, whose pictures would not sit
   * where the text says), or null when no text is current or the count fits.
   */
  #printing(numPages) {
    const pointer = this.#pointer();
    if (!pointer || !Number.isInteger(numPages) || numPages === pointer.numPages) return null;
    return failure(`${this.#bookId}: this PDF has ${numPages} pages and the saved text ${pointer.numPages}`, "printing", { pages: numPages, expected: pointer.numPages });
  }

  /**
   * The error of a book with no PDF to open: the journal's own failure
   * (`failed`) where no saved text stands, since the file is then what is
   * missing, else kind `nopdf`, with the failure as its `cause`.
   */
  #noPdf(failed) {
    if (failed && !this.#pointer()) return failed;
    return failure(`${this.#bookId}: no file to open, no PDF is on this seat`, "nopdf", failed ? { cause: failed } : {});
  }

  /** The bytes `local` holds for the book, or null; a miss or a throw is remembered, and `local` is not asked again, until an idle release. */
  async #localBytes() {
    if (!this.#local || this.#localMiss) return null;
    let buffer = null;
    try {
      buffer = await toBuffer(await this.#local(this.#bookId));
    } catch {
      buffer = null;
    }
    if (!buffer) {
      this.#localMiss = true;
      this.#arm();
    }
    return buffer;
  }

  /**
   * The live pdf.js document, from the first source that has one: the document
   * held, else the journal's PDF page fetched, opened and fingerprinted, else
   * the bytes `local` holds, else a rejection of kind `nopdf` (or the page's own
   * `gone` / `fetch` failure where no saved text stands). The same promise
   * answers every caller while it opens; a failure is not remembered, except
   * the `nopdf` of a book whose saved text stands and a `local` miss, which are
   * until an idle release, so a bulk run asks the server once. Rejects with
   * kind `printing` for a document whose page count is not the saved text's,
   * and with the refusal while one of kind `size` stands over a current text,
   * whatever document is held.
   */
  live() {
    this.#follow();
    if (this.#refusal?.kind === "size" && this.#pointer()) return Promise.reject(this.#refusal);
    if (this.#doc) {
      const wrong = this.#printing(this.#doc.numPages);
      if (wrong) return Promise.reject(wrong);
      this.#arm();
      return Promise.resolve(this.#doc);
    }
    if (this.#nopdf && this.#pointer()) return Promise.reject(this.#nopdf);
    if (!this.#opening) {
      const opening = this.#fetchAndOpen().finally(() => {
        if (this.#opening === opening) this.#opening = null;
      });
      this.#opening = opening;
    }
    return this.#opening;
  }

  async #fetchAndOpen() {
    const src = this.#src;
    let buffer = null;
    let failed = null;
    if (src) {
      try {
        buffer = await this.#bytes(src);
      } catch (err) {
        failed = err;
      }
    }
    buffer ??= await this.#localBytes();
    if (!buffer) {
      const err = this.#noPdf(failed);
      if (err.kind === "nopdf" && this.#src === src) {
        this.#nopdf = err;
        this.#arm();
      }
      throw err;
    }
    const { doc, numPages, title } = await this.#open(buffer);
    // A document adopted while this one opened is the one held.
    if (this.isLive && !this.#gone) {
      await releaseDoc(doc);
      return this.live();
    }
    if (this.#gone || this.#src !== src) {
      await releaseDoc(doc);
      throw new Error(`${this.#bookId}: the handle ${this.#gone ? "was destroyed" : "was re-pointed"} while it opened`);
    }
    const wrong = this.#printing(numPages);
    if (wrong) {
      await releaseDoc(doc);
      throw wrong;
    }
    this.#doc = doc;
    this.#numPages = numPages;
    this.#title = title;
    this.#verified = true;
    this.#arm();
    return doc;
  }

  /**
   * Whether the book is readable and is this book. Settled in this order, and
   * never throws:
   *
   *   1. a GM seat with no current saved text on a staged book makes it
   *      (`prepare`), which fetches, fingerprints and parses the file, so what
   *      it leaves is verified; a failure is remembered until a release and the
   *      read opens the PDF instead;
   *   2. a current saved text is checked where the journal has a PDF page: one
   *      HEAD of it, unless a vouching stands, so a held document alone never
   *      skips it. A page that answers at another size than the text was read
   *      from refuses the book, whatever document is held; a 404 or a request
   *      that fails refuses nothing. Then the text is read once and must be this
   *      book's (its header, and the registry's identification of it); a file
   *      that cannot be read is remembered until a release, and the book is
   *      settled as one with no saved text;
   *   3. with no saved text a held document stands, else the PDF is opened live
   *      and fingerprinted, and a book with no PDF anywhere is refused (kind
   *      `nopdf`).
   *
   * `prepare: false` skips step 1, so the check fetches and fingerprints the
   * file and writes nothing: no upload, no pointer. A check made before a
   * confirm asks this way, and the first read after the answer makes the text.
   *
   * A concurrent call shares the first's run, except a call that may prepare
   * waits out a run that could not.
   *
   * @param {object} [o]
   * @param {boolean} [o.prepare=true] whether a GM seat with no saved text may make it
   */
  verify({ prepare = true } = {}) {
    this.#follow();
    if (prepare && this.#verifying && !this.#verifyingPrepares) {
      return this.#verifying.then(() => this.verify({ prepare }));
    }
    if (!this.#verifying) {
      this.#verifyingPrepares = prepare;
      const verifying = this.#verify(prepare)
        .then((verified) => {
          if (verified) this.#setRefusal(null);
          return verified;
        })
        .finally(() => {
          if (this.#verifying === verifying) this.#verifying = null;
        });
      this.#verifying = verifying;
    }
    return this.#verifying;
  }

  async #verify(prepare) {
    const epoch = this.#epoch;
    try {
      let pointer = this.#pointer();
      if (!pointer && prepare && this.#canPrepare()) {
        const made = await this.#prepare(epoch);
        pointer = made?.pointer && made.pointer.file !== this.#badText ? made.pointer : null;
        if (made?.fresh && epoch === this.#epoch) this.#vouch();
      }
      // Re-pointed while it ran: what it learned is of the old file, so ask again of the new.
      if (epoch !== this.#epoch) return await this.#verify(prepare);
      if (pointer) return await this.#checkText(pointer, epoch, prepare);
      if (this.verified) {
        this.#arm();
        return true;
      }
      await this.live();
      return true;
    } catch (err) {
      if (epoch !== this.#epoch) return this.#verify(prepare);
      return this.#refuse(err);
    }
  }

  /**
   * The check of a current saved text (step 2 of `verify`): the journal's PDF
   * page asked once for its size unless a vouching stands, then the text read
   * and judged. A vouching follows, so the next read in the window asks nothing.
   */
  async #checkText(pointer, epoch, prepare) {
    const page = this.#parsed.shelfSrc(this.#bookId);
    if (page && !this.#vouched) {
      const length = await this.#headLength(page);
      if (epoch !== this.#epoch) return this.#verify(prepare);
      if (length != null && length !== pointer.bytes) {
        return this.#refuse(failure(`${this.#bookId}: ${page} is ${length} bytes, its saved text was read from ${pointer.bytes}`, "size", { length, bytes: pointer.bytes, src: page }));
      }
    }
    const saved = await this.#text();
    if (epoch !== this.#epoch) return this.#verify(prepare);
    if (!saved) {
      this.#badText = pointer.file;
      return this.#verify(prepare);
    }
    this.#vouch();
    return true;
  }

  /**
   * Make the book's text again although a current one is saved, and leave the
   * handle as a verified one holds it: the refusal cleared and the new text read
   * on the next page. The handle follows the journal first. A staged book is
   * made from the journal's PDF page, fetched fresh, and the parse refuses bytes
   * that are of any other path; a book with no PDF page is made from the
   * document this seat holds, else from `local`. A page that cannot be found
   * (404) refuses the book where no current text stands, and one that is
   * another book refuses it; any other failure (a request, an upload, the
   * pointer, a journal that moved while it ran, no PDF on this seat) leaves the
   * handle as it was, with the old text still current, and a page that is gone
   * with the text current keeps the text. Rejects with the failure, whose `kind`
   * says which.
   *
   * @returns {Promise<{pointer: object, fresh: boolean}>}
   */
  async reread() {
    this.#follow();
    if (!this.#parsed || !this.#parsed.canParse(this.#bookId)) {
      throw new Error(`${this.#bookId}: this seat does not make saved text`);
    }
    const staged = this.#parsed.shelfSrc(this.#bookId);
    const epoch = this.#epoch;
    try {
      const made = await this.#parsed.prepare(this.#bookId, {
        force: true,
        src: staged,
        getBytes: async () => {
          if (staged) {
            try {
              return await this.#bytes(staged);
            } catch (err) {
              err.kind ??= "fetch";
              throw err;
            }
          }
          const buffer = this.#doc ? await toBuffer(await this.#doc.getData()) : await toBuffer(await this.#local?.(this.#bookId));
          if (!buffer) throw failure(`${this.#bookId}: no PDF is on this seat to read it from`, "nopdf");
          return buffer;
        },
      });
      // A journal that moved while it ran made the file another book's text; the next read asks the new path.
      if (epoch === this.#epoch) {
        this.#setRefusal(null);
        this.#noParse = false;
        this.#saved = null;
        this.#savedPictures = null;
        this.#badText = null;
        this.#nopdf = null;
        this.#vouch();
      }
      return made;
    } catch (err) {
      if ((err.wrongBook || (err.kind === "gone" && !this.#pointer())) && epoch === this.#epoch) this.#refuse(err);
      throw err;
    }
  }

  /** Remember why the book was refused, and against which path, so a read rejects with it; answers false. */
  #refuse(err) {
    console.warn(`acks-extras | ${this.#bookId} could not be verified`, err);
    if (err && typeof err === "object") {
      err.kind ??= err.wrongBook ? "wrong" : "other";
      err.refusedSrc = this.#src;
    }
    this.#setRefusal(err);
    return false;
  }

  #canPrepare() {
    return !!this.#parsed && !!this.#src && !this.#noParse && this.#parsed.canParse(this.#bookId) && this.#parsed.shelfSrc(this.#bookId) === this.#src;
  }

  async #prepare(epoch) {
    try {
      // A text found unusable is made again; one merely absent is made once.
      return await this.#parsed.prepare(this.#bookId, { getBytes: () => this.#bytes(), src: this.#src, force: this.#badText !== null });
    } catch (err) {
      console.warn(`acks-extras | ${this.#bookId}: its text could not be saved, so reads open the PDF`, err);
      if (epoch === this.#epoch) this.#noParse = true;
      return null;
    }
  }

  async #bytes(src = this.#src) {
    const resp = await this.#fetch(src);
    if (!resp?.ok) throw failure(`${this.#bookId}: could not read ${src} (${resp?.status})`, httpKind(resp?.status), { status: resp?.status });
    return resp.arrayBuffer();
  }

  /**
   * The size one HEAD of the journal's PDF page reports, or null when the
   * request failed, the page answered with an error, or the host reports no
   * `content-length`: none of those refuses a book whose text stands.
   */
  async #headLength(src) {
    let resp = null;
    try {
      resp = await this.#fetch(src, { method: "HEAD" });
    } catch {
      return null;
    }
    const length = resp?.ok ? resp.headers?.get?.("content-length") : null;
    return length != null && length !== "" ? Number(length) : null;
  }

  #vouch() {
    this.#vouched = true;
    this.#arm();
  }

  /**
   * A page: the saved text's when its pointer is current, else the live
   * document's, opened on first use. Rejects when the book cannot be verified
   * and when neither source can be read. A saved text that cannot be read is
   * remembered until a release, and the live document answers.
   */
  async getPage(n) {
    if (!(await this.verify())) throw this.#refusal ?? new Error(`${this.#bookId}: the file could not be verified`);
    const saved = await this.#text();
    return saved ? saved.getPage(n) : (await this.live()).getPage(n);
  }

  /**
   * The saved placements of one page, or null when none are current or the
   * saved text lacks the page, and the caller then opens the PDF. Verifies the
   * book first, as a page read does, and rejects when it cannot be verified.
   * @param {number} n 1-based
   * @returns {Promise<{x: number, y: number, w: number, h: number}[]|null>}
   */
  async savedPlacements(n) {
    if (!(await this.verify())) throw this.#refusal ?? new Error(`${this.#bookId}: the file could not be verified`);
    const saved = await this.#text();
    return saved?.placements(n) ?? null;
  }

  /**
   * The saved wall trace of one scene, or null when none is current, the saved
   * text holds none for the scene, or the one it holds was made from other
   * inputs, and the caller then traces from the PDF. Verifies the book first,
   * as a page read does, and rejects when it cannot be verified.
   * @param {string} id the scene's cookbook id
   * @param {string} inputs `wallTraceInputs` of the extraction asking
   * @returns {Promise<{walls: object[], digest: object}|null>}
   */
  async savedWalls(id, inputs) {
    if (!(await this.verify())) throw this.#refusal ?? new Error(`${this.#bookId}: the file could not be verified`);
    const saved = await this.#text();
    return saved?.walls(id, inputs) ?? null;
  }

  /**
   * The raw OCR box reads the world saved for one page, or null when none are
   * current, the saved file lacks the page, or the one it holds was read with
   * other inputs, and the caller then reads the PDF. Verifies the book first, as a
   * page read does, and rejects when it cannot be verified. The reads are not
   * tied to this seat's file: whichever seat made them, a seat with no PDF is
   * served.
   * @param {number} page
   * @param {string} inputs `pictureReadInputs` of the extraction asking
   * @returns {Promise<object[]|null>}
   */
  async savedPictureReads(page, inputs) {
    if (!(await this.verify())) throw this.#refusal ?? new Error(`${this.#bookId}: the file could not be verified`);
    const saved = await this.#pictures();
    return saved?.reads(page, inputs) ?? null;
  }

  /** Whether a saved book is the book this handle stands for: the registry's identification of its page count and title names no other. */
  #fits(saved) {
    const who = identifyBook(saved.numPages, saved.title);
    return !who || who === this.#bookId;
  }

  /**
   * The saved text, read once while the pointer stays the same; null when none
   * is current or it cannot be read or is another book's, in which case its file
   * is remembered as unusable until a release.
   */
  #text() {
    const pointer = this.#pointer();
    if (!pointer) return Promise.resolve(null);
    if (this.#saved?.file === pointer.file) return this.#saved.promise;
    const epoch = this.#epoch;
    const promise = this.#parsed
      .read(this.#bookId, pointer)
      .then((saved) => {
        if (!this.#fits(saved)) throw failure(`${this.#bookId}: ${pointer.file} is the text of another book`, "wrong");
        return saved;
      })
      .catch((err) => {
        console.warn(`acks-extras | ${this.#bookId}: its saved text could not be used, so it is read as a book with none`, err);
        if (epoch === this.#epoch) this.#badText = pointer.file;
        return null;
      });
    this.#saved = { file: pointer.file, promise };
    return promise;
  }

  /**
   * The saved picture reads, read once while the pointer names the same
   * pictures file; null when none are current or the file cannot be read, which
   * is remembered until a release like any answer. Keyed by the pictures file, so
   * reads a peer seat saves after this one read the text are picked up.
   */
  #pictures() {
    const pointer = this.#pointer();
    const file = picturesOf(pointer)?.file;
    if (!file) return Promise.resolve(null);
    if (this.#savedPictures?.file === file) return this.#savedPictures.promise;
    const promise = this.#parsed.readPictures(this.#bookId, pointer).catch((err) => {
      console.warn(`acks-extras | ${this.#bookId}: its saved picture reads could not be used, so its pictures are read from the PDF`, err);
      return null;
    });
    this.#savedPictures = { file, promise };
    return promise;
  }

  /**
   * A fresh copy of the file's bytes: from the document held, else fetched from
   * `src`, else from `local`. Rejects with kind `nopdf` where this seat has
   * none (or the page's own failure where no saved text stands).
   */
  async getData() {
    this.#follow();
    if (this.#doc) return this.#doc.getData();
    let failed = null;
    if (this.#src) {
      try {
        return new Uint8Array(await this.#bytes(this.#src));
      } catch (err) {
        failed = err;
      }
    }
    const buffer = await this.#localBytes();
    if (buffer) return new Uint8Array(buffer);
    throw this.#noPdf(failed);
  }

  /** (Re)start the idle clock. It runs while something can lapse: a document that can be fetched again, a vouching, or a remembered miss of `local`. */
  #arm() {
    clearTimeout(this.#timer);
    this.#timer = null;
    if (!((this.#doc && this.#src) || this.#vouched || this.#localMiss || this.#nopdf)) return;
    this.#timer = setTimeout(() => this.#idle(), this.#idleMs);
    this.#timer.unref?.();
  }

  #idle() {
    this.#timer = null;
    if (liveHeld() || this.#opening) return this.#arm();
    this.#release();
  }

  // A fingerprint vouches for the file as it was when the live document opened,
  // and a HEAD and a read of the text for the book as they answered. Once the
  // idle grace passes nothing holds them, so the vouching lapses: the next read
  // or delete asks again and finds the file gone or changed instead of resting
  // on a stale answer. The saved text, a remembered failure to make or read it
  // and a remembered miss of `local` go with it. A document nothing can fetch
  // again (a picked file, no `src`) is kept, and stays verified.
  #release() {
    const adopted = !this.#src && !!this.#doc;
    const doc = adopted ? null : this.#doc;
    if (!adopted) {
      this.#doc = null;
      this.#verified = false;
    }
    this.#vouched = false;
    this.#saved = null;
    this.#savedPictures = null;
    this.#badText = null;
    this.#localMiss = false;
    this.#nopdf = null;
    this.#noParse = false;
    releaseDoc(doc).catch(() => {});
  }

  /** Release everything; the handle opens nothing again. */
  async destroy() {
    this.#gone = true;
    clearTimeout(this.#timer);
    this.#timer = null;
    const doc = this.#doc;
    this.#doc = null;
    this.#vouched = false;
    this.#saved = null;
    this.#savedPictures = null;
    await releaseDoc(doc);
  }
}

/**
 * The pdf.js document behind a session document: a handle's live document
 * (opened now if it is not), any other document as it is. Pixel and
 * operator-list readers take it before they touch a page.
 */
export const liveDoc = (doc) => (doc?.isBookHandle ? doc.live() : Promise.resolve(doc));

/**
 * Whether a session document may rest a delete on: a handle only once verified.
 * A document that is no handle (a file this seat opened and fingerprinted
 * itself) is.
 */
export const verifiedDoc = (doc) => (doc?.isBookHandle ? doc.verified : !!doc);

/**
 * Verify a session document before a read: a handle settles it as `verify(options)`
 * does, any other document is already open. Never throws.
 */
export const verifyDoc = (doc, options) => (doc?.isBookHandle ? doc.verify(options) : Promise.resolve(!!doc));
