// @ts-check
/**
 * Which windows of the module have a frame. A document's sheet shows an object of the game, a window that wears
 * `acks-extras-holder` holds objects in play or shows how they stand, and every other window is a question, a reference, a tool or a setting.
 * The style control board (`styles/lib-parts.css`) says of each kind whether it is framed; one that is not takes
 * `acks-extras-loose`, keeps only its close button, is not sized, and moves by any space that takes no press.
 */
import { MODULE_ID } from "./constants.mjs";
import { isElement } from "./util.mjs";

/** The class of a window over objects in play that is no document's sheet. */
const HOLDER = `${MODULE_ID}-holder`;
/** The class a window without a frame takes, which the board's frame rules are keyed on. */
const LOOSE = `${MODULE_ID}-loose`;

/** What takes a press of its own; the title bar is Foundry's to drag by. */
const PRESSED = "button, input, select, textarea, label, a, summary, multi-select, file-picker, prose-mirror, [contenteditable], [draggable=true], [data-action], .window-header";
/** How far the pointer goes before a press is a drag, in px. */
const DRAGS = 4;

/** @typedef {foundry.applications.api.ApplicationV2.Any} App */

/**
 * @param {App} app
 * @returns {"object" | "holder" | "other"}
 */
export function kindOf(app) {
  if (app instanceof foundry.applications.api.DocumentSheetV2) return "object";
  return app.options.classes.includes(HOLDER) ? "holder" : "other";
}

/**
 * @param {App} app
 * @returns {boolean} whether the window has no frame, once `takeFrame` has run
 */
export const isLoose = (app) => app.options.classes.includes(LOOSE);

/**
 * Give a window the frame the board sets for its kind, ahead of its first render, which builds the frame from both options.
 * @param {App} app
 * @param {{window?: {resizable?: boolean, minimizable?: boolean}}} options the render options
 */
export function takeFrame(app, options) {
  const set = getComputedStyle(document.body).getPropertyValue(`--acks-extras-frame-${kindOf(app)}`).trim();
  const framed = set !== "none";
  if (!framed && !isLoose(app)) app.options.classes.push(LOOSE);
  for (const its of [app.options.window, options.window]) if (its) Object.assign(its, { resizable: framed }, framed ? {} : { minimizable: false });
}

/**
 * Does a press land on a space that takes none itself, a scroll bar left out?
 * @param {MouseEvent} event
 * @returns {boolean}
 */
function onFreeSpace(event) {
  const on = event.target;
  if (event.button !== 0 || !isElement(on) || on.closest(PRESSED)) return false;
  const box = on.getBoundingClientRect();
  const isBar = on.scrollHeight > on.clientHeight && (event.clientX > box.left + on.clientLeft + on.clientWidth || event.clientY > box.top + on.clientTop + on.clientHeight);
  return !isBar && !["pointer", "grab"].includes(getComputedStyle(on).cursor);
}

/**
 * Move a window by any free space in it. Its words are still there to copy: a second press picks a word, a third the
 * paragraph, and one with Shift picks up to there.
 * @param {App} app
 */
export function moveByPage(app) {
  const root = app.element;
  let drag = new AbortController();
  root.addEventListener("mousedown", (event) => {
    if (!onFreeSpace(event)) return;
    if (event.detail > 1 || event.shiftKey) {
      drag.abort();
      return;
    }
    // No words are picked by the drag, and a field typed in is left as by any press beside it.
    event.preventDefault();
    const { activeElement } = root.ownerDocument;
    root.ownerDocument.getSelection()?.removeAllRanges();
    if (activeElement && root.contains(activeElement)) /** @type {HTMLElement} */ (activeElement).blur();
  });
  root.addEventListener("pointerdown", (event) => {
    if (!onFreeSpace(event)) return;
    const { left, top } = app.position;
    drag.abort();
    drag = new AbortController();
    const { signal } = drag;
    root.addEventListener("pointermove", (move) => {
      const x = move.clientX - event.clientX;
      const y = move.clientY - event.clientY;
      if (!root.hasPointerCapture(event.pointerId)) {
        if (Math.hypot(x, y) < DRAGS) return;
        root.setPointerCapture(event.pointerId);
      }
      app.setPosition({ left: left + x, top: top + y });
    }, { signal });
    const stop = drag.abort.bind(drag);
    for (const end of ["pointerup", "pointercancel"]) root.ownerDocument.addEventListener(end, stop, { signal });
  });
}
