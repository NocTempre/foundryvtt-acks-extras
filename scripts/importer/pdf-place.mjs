// @ts-check
/**
 * Whether a book's PDF still opens from where this seat keeps it. The rest of the importer takes a remembered or a
 * staged place at its word until a page is read; an import asks here before it goes on, since a read without the PDF
 * leaves entries out.
 */

/** @typedef {{kind: string, url?: string, handle?: {getFile: () => Promise<Blob>}}} Place where a seat remembers a book */

/**
 * @typedef {object} Seat
 * @property {ReadonlyMap<string, {doc: {isLive?: boolean, src?: string|null}}>} sessions  the open books: whether the document is held, and the staged file's path
 * @property {(bookId: string) => Promise<Blob|null>} bridged  the bytes kept across a reload
 * @property {() => Promise<ReadonlyMap<string, Place>>} remembered  the remembered places
 * @property {(bookId: string) => Promise<boolean>} granted  whether the browser lets a remembered file be read unasked
 */

/** @type {(url: string) => Promise<boolean>} */
async function served(url) {
  try {
    const resp = await fetch(url);
    await resp.body?.cancel();
    return resp.ok;
  } catch {
    return false;
  }
}

/** @type {(blob: Blob) => Promise<boolean>} */
const reads = (blob) => blob.slice(0, 1).arrayBuffer().then(() => true, () => false);

/** The places of this seat's PDFs, asked in the order a read looks. */
export class PdfPlaces {
  #seat;

  /**
   * The books whose place was empty when last asked.
   * @type {Set<string>}
   */
  #empty = new Set();

  /** @param {Seat} seat */
  constructor(seat) {
    this.#seat = seat;
  }

  /**
   * Whether the book's place was found empty, and nothing was connected since.
   * @param {string} bookId
   */
  isEmpty(bookId) {
    return this.#empty.has(bookId) && !this.#holds(bookId);
  }

  /**
   * Whether a PDF of the book opens for a read now.
   * @type {(bookId: string) => Promise<boolean>}
   */
  answers = async (bookId) => {
    const opens = await this.#asks(bookId);
    if (opens) this.#empty.delete(bookId);
    else this.#empty.add(bookId);
    return opens || this.#holds(bookId);
  };

  /** @type {(bookId: string) => boolean} */
  #holds(bookId) {
    return this.#seat.sessions.get(bookId)?.doc.isLive ?? false;
  }

  /** @type {(bookId: string) => Promise<boolean>} */
  async #asks(bookId) {
    const seat = this.#seat;
    if (this.#holds(bookId)) return true;
    const src = seat.sessions.get(bookId)?.doc.src;
    if (src && (await served(src))) return true;
    const bridged = await seat.bridged(bookId);
    if (bridged) return reads(bridged);
    const place = (await seat.remembered()).get(bookId);
    if (place?.url) return served(place.url);
    if (!place?.handle || !(await seat.granted(bookId))) return false;
    // A file moved or deleted rejects here.
    return place.handle.getFile().then(reads, () => false);
  }
}
