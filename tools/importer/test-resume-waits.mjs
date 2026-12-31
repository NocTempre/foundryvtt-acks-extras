// @ts-check
/**
 * A paused import waits for the PDFs it started with: a book's place is asked whether its file still opens, Resume is
 * grey while one does not, and lights as the book is connected. The first PDF opened may be for a picture's text. No Foundry, no PDF; the window's base is a mock.
 *
 * Usage: node tools/importer/test-resume-waits.mjs
 */
import assert from "node:assert/strict";
import { passed, testAsync } from "../suite.mjs";
import { GlobalWorkerOptions } from "../../vendor/pdfjs/pdf.mjs";
import { wirePdfjs } from "../../scripts/lib/pdf.mjs";
import { openPinned } from "../../scripts/importer/ocr.mjs";
import { REGISTRY } from "../../scripts/lib/books.mjs";
import { PdfPlaces } from "../../scripts/importer/pdf-place.mjs";

/** @typedef {import("../../scripts/importer/pdf-place.mjs").Place} Place */

const pdf = new Blob(["%PDF"]);
const lostFile = /** @type {Blob} */ (/** @type {unknown} */ ({ slice: () => ({ arrayBuffer: () => Promise.reject(new Error("gone")) }) }));
const picked = (/** @type {() => Promise<Blob>} */ getFile) => ({ kind: "handle", handle: { getFile } });
globalThis.fetch = (url) => Promise.resolve(new Response(null, { status: String(url).endsWith("there.pdf") ? 200 : 404 }));

/** @type {(seat: {held?: boolean, src?: string, bridged?: Blob, place?: Place, granted?: boolean}) => PdfPlaces} */
const placesOf = ({ held = false, src = "", bridged, place, granted = true }) => new PdfPlaces({
  sessions: new Map([["alpha", { doc: { isLive: held, src } }]]),
  bridged: () => Promise.resolve(bridged ?? null),
  remembered: () => Promise.resolve(new Map(place ? [["alpha", place]] : [])),
  granted: () => Promise.resolve(granted),
});

await testAsync("a resumed step that reads a picture's text before any page has a worker for its PDF", async () => {
  wirePdfjs();
  await assert.rejects(openPinned(new TextEncoder().encode("no PDF")));
  assert.match(GlobalWorkerOptions.workerSrc, /^file:.*\/vendor\/pdfjs\/pdf\.worker\.mjs$/u);
});

await testAsync("a place answers only where its file opens now", async () => {
  /** @type {[string, Parameters<typeof placesOf>[0], boolean][]} */
  const cases = [
    ["nothing kept", {}, false],
    ["held open", { held: true }, true],
    ["staged", { src: "there.pdf" }, true],
    ["staged and gone", { src: "gone.pdf" }, false],
    ["staged and gone, remembered", { src: "gone.pdf", place: { kind: "url", url: "there.pdf" } }, true],
    ["an address", { place: { kind: "url", url: "there.pdf" } }, true],
    ["an address and gone", { place: { kind: "url", url: "gone.pdf" } }, false],
    ["kept across a reload", { bridged: pdf }, true],
    ["kept, and its bytes lost", { bridged: lostFile }, false],
    ["a picked file", { place: picked(() => Promise.resolve(pdf)) }, true],
    ["a picked file moved", { place: picked(() => Promise.reject(new Error("moved"))) }, false],
    ["a picked file the browser asks about", { place: picked(() => Promise.resolve(pdf)), granted: false }, false],
    ["a file known by name alone", { place: { kind: "file" } }, false],
  ];
  for (const [what, seat, opens] of cases) {
    const places = placesOf(seat);
    assert.equal(await places.answers("alpha"), opens, what);
    assert.equal(places.isEmpty("alpha"), !opens, what);
  }
});

const hooks = /** @type {Map<string, () => void>} */ (new Map());
let writes = 0;
let renders = 0;
const saved = { id: "run", state: "paused", user: "gm", books: [{ id: "alpha", pdf: true }], steps: ["one"], step: "one", done: [], failed: {}, ran: 0 };

/** A part of the strip, as far as the window writes it. */
const newPart = () => {
  const attributes = /** @type {Map<string, string>} */ (new Map());
  return {
    dataset: {},
    textContent: "",
    setAttribute: (/** @type {string} */ name, /** @type {string} */ value) => attributes.set(name, value),
    getAttribute: (/** @type {string} */ name) => attributes.get(name) ?? null,
    toggleAttribute: (/** @type {string} */ name, /** @type {boolean} */ on) => on || attributes.delete(name),
    replaceChildren: () => null,
  };
};
/** @typedef {ReturnType<typeof newPart>} Part */
const parts = /** @type {Map<string, Part>} */ (new Map());
/** @type {(selector: string) => Part} */
const partOf = (selector) => {
  const part = parts.get(selector) ?? newPart();
  parts.set(selector, part);
  return part;
};
const strip = { querySelector: partOf };

class Window {
  rendered = false;
  element = {
    querySelector: (/** @type {string} */ selector) => {
      if (selector === "[data-run]") return strip;
      return selector === "[data-progress-jobs]" ? partOf(selector) : null;
    },
    querySelectorAll: () => [],
  };

  _prepareTabs() { return {}; }
  _prepareContext() { return Promise.resolve({}); }
  _onRender() { return Promise.resolve(); }
  _onClose() { this.rendered = false; }
  async render() {
    renders++;
    await this._prepareContext();
    this.rendered = true;
    await this._onRender();
  }
}

Object.assign(globalThis, {
  Hooks: { on: (/** @type {string} */ name, /** @type {() => void} */ fn) => hooks.set(name, fn).size, off: (/** @type {string} */ name) => hooks.delete(name), once: () => 0 },
  foundry: { applications: { api: { ApplicationV2: Window, HandlebarsApplicationMixin: (/** @type {typeof Window} */ Base) => Base } } },
  game: {
    user: { isGM: true, id: "gm" },
    users: { get: () => ({ name: "GM", active: true }) },
    i18n: { localize: (/** @type {string} */ key) => key, format: (/** @type {string} */ key, /** @type {object} */ data) => `${key} ${JSON.stringify(data)}` },
    settings: { get: (/** @type {string} */ _scope, /** @type {string} */ key) => (key === "importRun" ? saved : null), set: () => Promise.resolve(writes++) },
  },
});

await testAsync("Resume waits for the PDF, lights as it is connected, and asks again at the press", async () => {
  const { ImportManagerApp, installImportManager } = await import("../../scripts/importer/apps/import-manager.mjs");
  const { initCookbook } = await import("../../scripts/importer/importing/state.mjs");
  const seat = { opens: false };
  initCookbook({ sessionDocs: new Map([["alpha", {}]]), pdfBooks: () => Promise.resolve(new Set(["alpha"])), pdfAnswers: () => Promise.resolve(seat.opens) });
  installImportManager({ steps: [], api: { BOOKS: { alpha: { label: "Alpha" } }, rebuildOptions: () => [], adventureShelf: () => Promise.resolve([]) } });
  const app = /** @type {Window} */ (/** @type {unknown} */ (new ImportManagerApp()));
  const resume = partOf("[data-action=resumeRun]");
  const grey = () => resume.getAttribute("aria-disabled") === "true";
  await app.render();
  assert.ok(grey() && partOf("[data-run-line]").textContent.includes("Alpha"), "grey, and the book is named");
  const drawn = renders;
  seat.opens = true;
  hooks.get("acksExtras.bookOpened")?.();
  await new Promise((resolve) => {
    setTimeout(resolve, 5);
  });
  assert.ok(!grey(), "the book connected lights it");
  assert.equal(renders, drawn, "with no render, which would drop what the Books tab says");
  seat.opens = false;
  const { resumeRun } = /** @type {{actions: {resumeRun: (this: Window, event: object, target: Part) => Promise<void>}}} */ (/** @type {unknown} */ (ImportManagerApp.DEFAULT_OPTIONS)).actions;
  await resumeRun.call(app, { type: "click" }, resume);
  assert.ok(grey() && writes === 0, "a press after the file has gone starts nothing");
  app._onClose();
  assert.equal(hooks.has("acksExtras.bookOpened"), false, "a closed window listens no more");
});

await testAsync("a paused import does not wait for a book switched off since", async () => {
  const { booksMissing } = await import("../../scripts/importer/importing/run-owed.mjs");
  const { initCookbook } = await import("../../scripts/importer/importing/state.mjs");
  const off = "omega";
  Object.assign(REGISTRY, { [off]: { off: true } });
  initCookbook({ sessionDocs: new Map() });
  assert.deepEqual(await booksMissing({ books: [{ id: off, pdf: true }, { id: "alpha", pdf: false }] }), ["alpha"]);
  Reflect.deleteProperty(REGISTRY, off);
});

console.log(`test-resume-waits: ${passed} cases passed`);
