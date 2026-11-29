/**
 * Saving a connected book's text to the world, and the one write that gives a
 * book with no PDF page its record. Foundry, the journal and the PDF engine are
 * injected, so this holds none of them.
 *
 * `createTextSaver` is the queue a GM seat runs after it connects a book by any
 * route: one book at a time, started after the connect has returned and never
 * waited for by it. A job parses the book this seat holds into the world's text
 * (`ParsedBooks.prepare`) unless the world already has a current text of equal
 * fit, then asks for the book's picture reads (`ParsedBooks.savePictures`), which
 * run on a queue of their own so one book's OCR never holds another's text. A
 * connect never replaces a current text, except when the stored one does not
 * fit the registry's fingerprint and the connected file does; Read again is the
 * replacement. A book whose journal has a PDF page is made from that page, by its
 * first read or by the staging that wrote the page, never from this seat's copy,
 * whose length may differ from the page's.
 *
 * `putRecord` writes a pointer onto a book's record, making the record with the
 * pointer in the same create where none exists. The record's id is derived from
 * the book, so two seats creating at once collide on it: the one that is refused
 * updates the record its peer made, and the book ends with one record and one
 * pointer.
 */

/** The failure of a book this seat holds no PDF of: nothing to save, and nothing to say. */
const holdsNothing = (err) => err?.kind === "nopdf";

/**
 * The queue that saves connected books' text to the world, one book at a time,
 * then asks for each book's picture reads.
 *
 * @param {object} o
 * @param {import("./parsed-book.mjs").ParsedBooks} o.parsed the saved-text store
 * @param {(bookId: string) => Promise<ArrayBuffer|Uint8Array>} o.bytesOf the bytes of the PDF this seat holds for the book; rejects with kind `nopdf` where it holds none
 * @param {(bookId: string, numPages: number, title: string) => object|null} o.misfit the registry's fingerprint check (`fingerprintProblems`): null when the file fits
 * @param {(drained: {saved: string[], kept: {bookId: string, pages: number, held: number}[], failed: {bookId: string, error: Error}[]}) => void} o.report told once when the queue has drained with something to say
 * @param {(bookId: string, error: Error) => void} o.pictureFailed told when saving a book's picture reads failed; the text is untouched
 * @returns {{save: (bookId: string, connected?: {numPages?: number|null, title?: string|null}) => Promise<void>, pictures: (bookId: string, o?: {force?: boolean}) => Promise<object|null>}}
 */
export function createTextSaver({ parsed, bytesOf, misfit, report, pictureFailed }) {
  const pending = new Map();
  let run = null;
  let pictureTail = Promise.resolve();

  /** One book's job: the text, by the fit rule. Resolves what was done: `saved`, `kept` (with the held page count when the file's differs) or nothing. */
  async function job(bookId, { numPages, title }) {
    await parsed.settled(bookId);
    if (!parsed.canParse(bookId)) return {};
    const current = parsed.pointer(bookId);
    // A journal with a PDF page is made from that page: the first read does it, or the staging that wrote the page.
    if (parsed.src(bookId)) return {};
    if (!current) {
      const { fresh } = await parsed.prepare(bookId, { getBytes: () => bytesOf(bookId) });
      return fresh ? { saved: true } : {};
    }
    const connected = Number.isInteger(numPages);
    if (connected && misfit(bookId, current.numPages, current.title) && !misfit(bookId, numPages, title)) {
      const { fresh } = await parsed.prepare(bookId, { getBytes: () => bytesOf(bookId), force: true });
      return fresh ? { saved: true } : {};
    }
    return connected && numPages !== current.numPages ? { kept: { bookId, pages: numPages, held: current.numPages } } : {};
  }

  async function drain() {
    const drained = { saved: [], kept: [], failed: [] };
    while (pending.size) {
      const [bookId, connected] = pending.entries().next().value;
      pending.delete(bookId);
      try {
        const done = await job(bookId, connected);
        if (done.saved) drained.saved.push(bookId);
        if (done.kept) drained.kept.push(done.kept);
        // Whether the text was just saved or already stood: a book whose text a peer saved may still lack its picture reads.
        pictures(bookId);
      } catch (error) {
        if (!holdsNothing(error)) drained.failed.push({ bookId, error });
      }
    }
    if (drained.saved.length || drained.kept.length || drained.failed.length) report(drained);
  }

  /**
   * Save the book's picture reads beside its text (`ParsedBooks.savePictures`).
   * Never rejects: a failure is told to `pictureFailed` and the text stands.
   * Unforced runs wait their turn, on a queue of their own that runs one book's
   * reads at a time; a forced one (Read again) starts at once.
   */
  function pictures(bookId, { force = false } = {}) {
    const start = () =>
      Promise.resolve()
        .then(() => parsed.savePictures(bookId, { force }))
        .catch((error) => {
          pictureFailed(bookId, error);
          return null;
        });
    if (force) return start();
    const turn = pictureTail.then(start);
    pictureTail = turn.then(() => {}, () => {});
    return turn;
  }

  /**
   * Queue a book's text for saving on this GM seat; a seat that may not make
   * text, and a form, queue nothing. A book queued twice is saved once, with the
   * later connect's page count and title.
   *
   * @param {string} bookId
   * @param {object} [connected] what the file just connected reports of itself
   * @returns {Promise<void>} resolves when the queue has drained; the caller does not wait for it
   */
  function save(bookId, { numPages = null, title = null } = {}) {
    if (!parsed.canParse(bookId)) return Promise.resolve();
    pending.set(bookId, { numPages, title });
    run ??= start();
    return run;
  }

  /** One run of the queue; a book queued after its loop saw the queue empty, before the run is cleared, starts the next. */
  function start() {
    const turn = Promise.resolve()
      .then(drain)
      .catch((error) => console.warn("acks-extras | the saved-text queue stopped", error))
      .finally(() => {
        run = null;
        if (pending.size) run = start();
      });
    return turn;
  }

  return { save, pictures };
}

/**
 * Write a pointer onto a book's record, making the record with the pointer in
 * one create where the book has none. A refused create means a peer made the
 * record with this id first (the id is derived from the book): the record is
 * waited for, a bounded while, since the peer's create may not have reached this
 * client, and then updated. A refusal with no record to be found is the
 * create's own failure and is rethrown.
 *
 * @param {object} o
 * @param {() => object|null} o.find the book's record in this client's world now (any record the book has)
 * @param {() => Promise<void>} o.create create the record with the pointer in it
 * @param {(record: object) => Promise<void>} o.update write the pointer onto a record
 * @param {number} [o.tries] how many times the peer's record is looked for after a refusal
 * @param {number} [o.waitMs] how long between those looks
 * @returns {Promise<void>}
 */
export async function putRecord({ find, create, update, tries = 10, waitMs = 200 }) {
  const held = find();
  if (held) return update(held);
  try {
    return await create();
  } catch (error) {
    let peer = find();
    for (let i = 0; !peer && i < tries; i++) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
      peer = find();
    }
    if (!peer) throw error;
    return update(peer);
  }
}
