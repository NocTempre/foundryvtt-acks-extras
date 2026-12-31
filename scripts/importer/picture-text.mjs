/**
 * The `ocr` op: text a book prints inside a picture, read at import from the
 * Judge's own copy and handed to the executor's own ops as text runs. The
 * picture is the one the page places at the extraction's `box`. Every box and
 * run is in reference samples (the extraction's `size`): a copy whose picture
 * decodes at another size has its boxes scaled to cut and its reads divided back.
 * The crop padding, the scale (`picture-reads.mjs`) and the line derivation are
 * fixed because the extraction's corrections are fitted on them. A page is read once
 * per document; its engine closes when idle and on `closePictureReads`. A page
 * the world already holds the raw reads of (`savedPictureReads` on the book's
 * handle) is seeded from them before any PDF is opened, so a seat with no PDF
 * reads it; a seat whose saved reads lack the page reads its PDF.
 */
import { openPinned, pictureAtBox, scaledPicture, createReader } from "./ocr.mjs";
import { LANG_PREFIX } from "./constants.mjs";
import { progressBar } from "../lib/progress.mjs";
import { SCALE, BOX_PAD, pictureReadInputs } from "./picture-reads.mjs";

// The read's fixed geometry (the scale, and the padding of a cut box) is declared
// with the saved reads' inputs, which carry it.
export { SCALE, BOX_PAD };

/** How long a read engine may sit unused before it and the pinned copy are closed, in milliseconds. */
export const IDLE_MS = 30_000;

/** The box `{x0, x1, y0, y1}` of an extraction as the `[x, y, w, h]` the reader cuts, padded. */
export const sampleBox = ({ x0, x1, y0, y1 }) => [x0 - BOX_PAD, y0 - BOX_PAD, x1 - x0 + 2 * BOX_PAD, y1 - y0 + 2 * BOX_PAD];

/* ------------------------------------------------------------------ the read */

/** The picture's actual samples per reference sample on each axis, for a copy that holds it at the reference size. */
const AS_REFERENCE = Object.freeze({ x: 1, y: 1 });

/**
 * One box's read in the shape the corrections and an author's stored read use:
 * `{ box, psm, origin, k, lines: [{ bbox, words }] }`, with `origin` and each
 * `bbox` divided by `per` back into reference samples times `k`.
 */
function boxReadOf(spec, read, k, per) {
  const same = per.x === 1 && per.y === 1;
  const bboxOf = (b) => (same ? b : { x0: b.x0 / per.x, y0: b.y0 / per.y, x1: b.x1 / per.x, y1: b.y1 / per.y });
  return {
    box: spec.box,
    psm: spec.psm,
    origin: same ? read.origin : [read.origin[0] / per.x, read.origin[1] / per.y],
    k,
    lines: read.lines.map((line) => ({ bbox: bboxOf(line.bbox), words: line.words.map((w) => w.text) })),
  };
}

/**
 * A page's picture in grey and scaled once, `{ samples, scaled }`; `scaled.per`
 * is its actual samples per reference sample on each axis. Throws as
 * `pictureAtBox` does.
 *
 * @param {object} pinned a document opened by `openPinned`
 * @param {number} page
 * @param {{w: number, h: number}} size the reference picture's width and height in samples
 * @param {{x: number, y: number, w: number, h: number}} box where the page places it
 */
export async function pictureScaled(pinned, page, size, box) {
  const pdfPage = await pinned.getPage(page);
  try {
    const samples = await pictureAtBox(pdfPage, box).catch((error) => {
      throw new Error(`p.${page}: ${error.message}`);
    });
    const per = { x: samples.width / size.w, y: samples.height / size.h };
    return { samples, scaled: { ...scaledPicture(samples, SCALE), per } };
  } finally {
    pdfPage.cleanup?.();
  }
}

/**
 * Every box of an extraction read in order from one scaled picture, one
 * `{ box, psm, origin, k, lines }` per `picture.read` entry; `onBox` is called after each.
 *
 * @param {{readBox: Function}} reader a reader from `createReader`
 * @param {object} scaled `scaledPicture`'s result
 * @param {{read: {box: object, psm: number}[]}} picture a page's extraction
 * @param {(done: number) => void} [onBox]
 */
export async function readBoxReads(reader, scaled, picture, onBox) {
  const out = [];
  const per = scaled.per ?? AS_REFERENCE;
  for (const spec of picture.read) {
    const [x, y, w, h] = sampleBox(spec.box);
    const cut = [x * per.x, y * per.y, w * per.x, h * per.y];
    out.push(boxReadOf(spec, await reader.readBox(scaled, cut, { psm: spec.psm }), scaled.k, per));
    onBox?.(out.length);
  }
  return out;
}

/* ---------------------------------------------------------------- the runs */

/** The matches of a correction in a text, `g` forced. */
function matchesOf(text, find, flags) {
  return [...text.matchAll(new RegExp(find, flags.includes("g") ? flags : `${flags}g`))];
}

/**
 * A page's text runs from its box reads: each box's lines are corrected in list
 * order, then become one run per line in the picture's reference samples.
 * Returns `{ runs, boxText, hits, spans }`; `hits[j]` is correction j's match count
 * and `spans[j]` how many of them cross a line break, which a correction may not.
 *
 * @param {object[]} boxReads `readBoxReads`'s result, or an author's read
 * @param {{corrections?: object[]}} picture a page's extraction
 */
export function pictureRuns(boxReads, picture) {
  const corrections = picture.corrections ?? [];
  const runs = [];
  const boxText = [];
  const hits = corrections.map(() => 0);
  const spans = corrections.map(() => 0);
  boxReads.forEach((read, i) => {
    let text = read.lines.map((line) => line.words.join(" ")).join("\n");
    corrections.forEach((c, j) => {
      if (c.box !== i) return;
      const flags = c.flags ?? "";
      const found = matchesOf(text, c.find, flags);
      hits[j] = found.length;
      spans[j] = found.filter((m) => m[0].includes("\n")).length;
      text = text.replace(new RegExp(c.find, flags), c.to);
    });
    boxText.push(text);
    if (!read.lines.length) return;
    const [ox, oy] = read.origin;
    const heights = read.lines.map(({ bbox }) => bbox.y1 - bbox.y0).sort((a, b) => a - b);
    const mid = heights.length >> 1;
    const h = (heights.length % 2 ? heights[mid] : (heights[mid - 1] + heights[mid]) / 2) / read.k;
    text.split("\n").forEach((str, j) => {
      const { x0, y0, x1, y1 } = read.lines[Math.min(j, read.lines.length - 1)].bbox;
      runs.push({ str: `${str} `, x: (ox + x0) / read.k, y: (oy + (y0 + y1) / 2) / read.k, w: (x1 - x0) / read.k, h });
    });
  });
  return { runs, boxText, hits, spans };
}

/* ------------------------------------------------------------- per document */

/** Per document: the pages read and the engine that reads them. Weakly held, so a closed book frees its lines. */
const STATES = new WeakMap();

/** The states whose engine is open, for `closePictureReads`. */
const OPEN = new Set();

/** Where the browser finds pdf.js's image decoders; Node reads none. */
const wasmUrl = () => (typeof globalThis.window === "undefined" ? null : new URL("../../vendor/pdfjs/wasm/", import.meta.url).href);

function stateOf(doc) {
  if (!STATES.has(doc)) STATES.set(doc, { pages: new Map(), queue: Promise.resolve(), engine: null, timer: null, token: 0 });
  return STATES.get(doc);
}

/** Close a state's engine and pinned copy; the corrected lines stay. */
async function teardown(st) {
  clearTimeout(st.timer);
  st.timer = null;
  OPEN.delete(st);
  const engine = st.engine;
  st.engine = null;
  if (!engine) return;
  const { pinned, reader } = await engine.catch(() => ({}));
  await reader?.terminate().catch(() => {});
  await pinned?.loadingTask?.destroy().catch(() => {});
}

/** Run `task` with the state's engine, one task at a time, and start its idle timer after. */
function withEngine(doc, st, task) {
  const run = st.queue.then(async () => {
    st.token++;
    clearTimeout(st.timer);
    st.engine ??= (async () => ({ pinned: await openPinned(await doc.getData(), { wasmUrl: wasmUrl() }), reader: await createReader() }))();
    OPEN.add(st);
    try {
      return await task(await st.engine);
    } catch (error) {
      // An engine that failed to start is not kept: the next read starts it again.
      if (st.engine) await st.engine.then(() => null, () => (st.engine = null));
      throw error;
    } finally {
      const token = st.token;
      st.timer = setTimeout(() => {
        st.queue = st.queue.then(() => (st.token === token ? teardown(st) : null));
      }, IDLE_MS);
      st.timer.unref?.();
    }
  });
  st.queue = run.catch(() => {});
  return run;
}

/**
 * Store a page's box reads for a document as if it had been read, so no engine
 * starts; the compiler seeds an author's read and `readPictureText` the world's
 * saved one.
 *
 * @param {object} doc the document the read is for
 * @param {number} page
 * @param {object} picture the page's extraction, which the corrected lines are computed from
 * @param {object[]} boxReads `readBoxReads`'s shape
 */
export function seedPictureRead(doc, page, picture, boxReads) {
  stateOf(doc).pages.set(page, { picture, result: Promise.resolve({ ...pictureRuns(boxReads, picture), boxReads }) });
}

/**
 * Seed a page from the world's saved raw reads before any PDF is opened: a
 * document that answers `savedPictureReads` (the book's handle) is asked for the
 * page's reads made with this extraction's inputs, and a page already held for this
 * extraction is left. Seeding is an optimisation, so an ask that fails or answers
 * nothing leaves the page to be read from the PDF.
 */
async function seedSavedRead(doc, page, picture) {
  if (typeof doc?.savedPictureReads !== "function" || stateOf(doc).pages.get(page)?.picture === picture) return;
  let boxReads = null;
  try {
    boxReads = await doc.savedPictureReads(page, pictureReadInputs(picture));
  } catch {
    return;
  }
  // A read that began while the ask ran holds the page already.
  if (boxReads && stateOf(doc).pages.get(page)?.picture !== picture) seedPictureRead(doc, page, picture, boxReads);
}

/**
 * The progress bar a real read shows, one step a box; null where there is no UI
 * or no strings to label it (a Node run).
 */
function readBar(page, boxes) {
  if (!globalThis.ui?.notifications || !globalThis.game?.i18n) return null;
  return progressBar(game.i18n.format(`${LANG_PREFIX}.ui.progressPictureText`, { page }), boxes);
}

/**
 * A page's corrected lines, `{ runs, boxText, hits, spans, boxReads }`, read at
 * first ask, shared by every entry on the page and cached for the document; a
 * failed read is not cached.
 *
 * @param {object} doc the session's document, which hands back its own bytes through `getData()`
 * @param {number} page
 * @param {object} picture the page's extraction
 * @param {object} [o]
 * @param {boolean} [o.fresh] read the PDF again although the page is held, and hold the new read
 * @param {number} [o.pages] the page count the PDF must have; another count rejects with kind `printing`
 */
export function pictureReadFor(doc, page, picture, { fresh = false, pages = null } = {}) {
  const st = stateOf(doc);
  const held = st.pages.get(page);
  if (!fresh && held?.picture === picture) return held.result;
  const bar = readBar(page, picture.read.length);
  const result = withEngine(doc, st, async ({ pinned, reader }) => {
    if (pages != null && pinned.numPages !== pages) {
      throw Object.assign(new Error(`this PDF has ${pinned.numPages} pages and the saved text ${pages}`), { kind: "printing", pages: pinned.numPages, expected: pages });
    }
    const { scaled } = await pictureScaled(pinned, page, picture.size, picture.box);
    const boxReads = await readBoxReads(reader, scaled, picture, () => bar?.step());
    return { ...pictureRuns(boxReads, picture), boxReads };
  }).finally(() => bar?.finish());
  st.pages.set(page, { picture, result });
  result.catch(() => {
    if (st.pages.get(page)?.result !== result) return;
    // A failed fresh read puts back the read it was to replace.
    if (fresh && held) st.pages.set(page, held);
    else st.pages.delete(page);
  });
  return result;
}

/**
 * A page's raw box reads, as `readBoxReads` makes them and the world saves them
 * (`picture-reads.mjs`), read from the PDF the document holds. Rejects with the
 * document's own `nopdf` where it holds none. The store's `readPicture` is this.
 *
 * @param {object|null} doc the session's document; null for a book not open on this seat
 * @param {number} page
 * @param {object} picture the page's extraction
 * @param {object} [o] `pictureReadFor`'s options
 * @returns {Promise<object[]>}
 */
export async function pictureBoxReads(doc, page, picture, o = {}) {
  if (!doc) throw Object.assign(new Error("no file to open, the book is not open on this seat"), { kind: "nopdf" });
  return (await pictureReadFor(doc, page, picture, o)).boxReads;
}

/** Close every open engine and pinned copy; what was read stays cached. */
export async function closePictureReads() {
  await Promise.all([...OPEN].map((st) => (st.queue = st.queue.then(() => teardown(st)))));
}

/* ---------------------------------------------------------------- the op */

/** Delete the value at a dotted path of an object, when it is there. */
function deletePath(obj, path) {
  const keys = path.split(".");
  let at = obj;
  for (const key of keys.slice(0, -1)) {
    at = at?.[key];
    if (!at || typeof at !== "object") return;
  }
  delete at[keys.at(-1)];
}

/**
 * Execute an `ocr` instruction `{ op: "ocr", page, then, unread? }`: `then` runs over
 * the page's corrected lines as its text runs. `unread`, on a `value` only, lists
 * parse paths deleted after the run, each recorded as a miss and echoed as
 * `result.unread`. Throws when the page has no extraction. A page is first seeded
 * from the world's saved reads where the document has them, so with a saved read
 * and no PDF on the seat it still reads; with neither it rejects with the
 * document's `nopdf`.
 *
 * @param {object} instr the instruction
 * @param {object} ctx the executor's context for the field
 * @param {object} picture the page's extraction (`bookCookbook.pictures[page]`)
 * @param {Function} run the executor's `execInstruction`
 */
export async function readPictureText(instr, ctx, picture, run) {
  if (!picture) throw new Error(`no picture extraction for p.${instr.page}`);
  if (!instr.then?.op) throw new Error("an ocr instruction needs a then");
  await seedSavedRead(ctx.doc, instr.page, picture);
  const { runs } = await pictureReadFor(ctx.doc, instr.page, picture);
  const result = await run({ ...instr.then, page: instr.page }, { ...ctx, claims: null, getPage: async () => ({ items: runs }) });
  if (instr.then.op !== "value" || !instr.unread?.length) return result;
  for (const path of instr.unread) {
    if (result && typeof result === "object") deletePath(result, path);
    ctx.misses.push({ field: ctx.field, unread: path });
  }
  if (result && typeof result === "object") result.unread = [...instr.unread];
  return result;
}
