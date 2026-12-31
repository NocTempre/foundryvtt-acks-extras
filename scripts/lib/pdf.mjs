// @ts-check
/**
 * Opening a PDF in the vendored pdf.js and letting it go. The worker is wired
 * only where the module boots in Foundry; under Node pdf.js keeps its fake one.
 */

/**
 * The vendored pdf.js folder, absolute, from where this file was served. A
 * host may answer a module file's request with a redirect to another origin.
 * A worker's script may not follow one, and a path relative to the page is no
 * specifier pdf.js's main-thread fallback can import; an absolute URL on the
 * serving origin passes both, and pdf.js wraps a cross-origin one itself.
 */
const VENDOR = new URL("../../vendor/pdfjs/", import.meta.url);

/** @typedef {{numPages: number, getMetadata: () => Promise<{info?: {Title?: string}}>}} PdfDoc an open pdf.js document, as much of it as this file reads */
/** @typedef {{promise: Promise<PdfDoc>, destroy: () => Promise<void>}} PdfTask */
/** @typedef {{loadingTask?: {destroy?: () => unknown}, destroy?: () => unknown}} Releasable */

/**
 * Where the wasm image decoders live (openjpeg/jbig2/qcms). JPEG2000 images
 * decode only through these; without them a page render that needs one hangs.
 * Browser-only (the module sets it at boot); the offline tools never decode
 * pixels.
 * @type {string|null}
 */
let wasmUrl = null;

/**
 * Points pdf.js at its vendored worker script and wasm decoders. The module
 * calls it at boot; Node never does, and keeps pdf.js's fake worker. The
 * library itself is fetched by the first PDF opened.
 */
export function wirePdfjs() {
  wasmUrl = new URL("wasm/", VENDOR).href;
}

/**
 * The pdf.js library, pointed at its worker. Every open takes the library from
 * here: in a browser the first `getDocument` of a page throws where no worker
 * is named, whichever reader makes it.
 */
export async function pdfjs() {
  const lib = await import("../../vendor/pdfjs/pdf.mjs");
  if (wasmUrl) /** @type {{workerSrc: string}} */ (lib.GlobalWorkerOptions).workerSrc = new URL("pdf.worker.mjs", VENDOR).href;
  return lib;
}

/**
 * Open a PDF from its bytes.
 * @param {ArrayBuffer|Uint8Array} data
 * @returns {Promise<{doc: PdfDoc, numPages: number, title: string}>}
 */
export async function openPdf(data) {
  const { getDocument } = await pdfjs();
  const task = /** @type {(source: object) => PdfTask} */ (getDocument)({
    data: new Uint8Array(data),
    useSystemFonts: true,
    // Errors only: pdf.js warns about image headers it then corrects itself.
    verbosity: 0,
    ...(wasmUrl ? { wasmUrl } : {}),
  });
  // A file that will not open still holds its worker until the task ends.
  const doc = await task.promise.catch(async (/** @type {unknown} */ error) => {
    await task.destroy();
    throw error;
  });
  const meta = await doc.getMetadata().catch(() => null);
  return { doc, numPages: doc.numPages, title: meta?.info?.Title ?? "" };
}

/**
 * Releasing a pdf.js document. The document proxy has no `destroy`; its
 * loading task does, and ends the worker's copy of the file. So a release is
 * made through the task, and a stand-in with a `destroy` of its own (a
 * `BookHandle`, a test document) is released through that. Every site
 * that lets go of a document calls this, never `doc.destroy?.()`, which is a
 * silent no-op on a real proxy.
 *
 * @param {object|null|undefined} doc a pdf.js document, a handle, or nothing
 * @returns {Promise<void>} settles when the release has; a missing document is a no-op
 */
export async function releaseDoc(doc) {
  const held = /** @type {Releasable|null|undefined} */ (doc);
  if (held?.loadingTask?.destroy) await held.loadingTask.destroy();
  else await held?.destroy?.();
}
