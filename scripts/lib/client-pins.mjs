// @ts-check
/* global document, foundry */
/**
 * The marks a page of this client carries, on every page the client draws in:
 * its look, and core's own mark on a detached page.
 */

/**
 * The detached browser windows core lists, less any that has closed.
 *
 * @returns {(Window & typeof globalThis)[]}
 */
function detachedWindows() {
  /** @type {(Window & typeof globalThis)[]} */
  const open = [];
  for (const { window: win } of foundry.applications.detached.windows.values()) {
    if (!win.closed) open.push(/** @type {Window & typeof globalThis} */ (win));
  }
  return open;
}

/**
 * Every page this client draws in: the main document, then the document of
 * each detached browser window core lists, less any that has closed.
 *
 * @returns {Document[]}
 */
export function clientPages() {
  return [document, ...detachedWindows().map((win) => win.document)];
}

/**
 * Mark every page as drawn in the `core` look, or release the mark: the
 * `data-acks-look` attribute on `<html>`, and the `acks-lib-sheet-theme`
 * class on `<body>`, which holds while the attribute does not.
 *
 * @param {boolean} core
 */
export function pinLook(core) {
  for (const page of clientPages()) {
    if (core) page.documentElement.setAttribute("data-acks-look", "core");
    else page.documentElement.removeAttribute("data-acks-look");
    // A page still loading has no body yet, which the DOM's types do not allow for.
    const body = /** @type {HTMLElement | null} */ (page.body);
    body?.classList.toggle("acks-lib-sheet-theme", !core);
  }
}

/** Each detached `<body>` already under watch for core's mark. */
const watched = /** @type {WeakSet<HTMLElement>} */ (new WeakSet());

/**
 * Keep core's own `detached` class on the `<body>` of every detached page.
 * Core puts it there as the page opens and writes the main page's whole
 * `class` over it at each interface pass, which takes it off, and core's
 * rules for a detached page with it. Each `<body>` is watched once, by an
 * observer of its own window, and the class goes back when a write leaves it
 * out. The class is tested for before it is written: a write to `class`
 * queues a record whether or not it changed the value, so an unconditional
 * one would answer its own record without end.
 */
export function keepDetachedMarks() {
  for (const win of detachedWindows()) {
    const body = /** @type {HTMLElement | null} */ (win.document.body);
    if (!body || watched.has(body)) continue;
    watched.add(body);
    const mark = () => {
      if (!body.classList.contains("detached")) body.classList.add("detached");
    };
    mark();
    new win.MutationObserver(mark).observe(body, { attributes: true, attributeFilter: ["class"] });
  }
}
