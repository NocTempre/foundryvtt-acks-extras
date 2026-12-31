// @ts-check
/**
 * A press outlives the redraw its own cursor set off. Pressing a control blurs
 * the field typed in, the field's change draws the window again, and the
 * control under the pointer is replaced before the release: no `click` fires
 * and the press does nothing. `installPressKept` has every window of this
 * module wait for the press before it puts a redraw in place; a part a window
 * draws by hand on a change waits through `afterPress`.
 *
 * A redraw waits for a job of many writes in the same way: `drawnOnce`.
 */
import { elementOf } from "./util.mjs";
import { isModuleWindow } from "./window-resize.mjs";

/** @typedef {HTMLElement & {value: string}} ChangedField  A form control a change was made on. */

/** @typedef {EventTarget & {ownerDocument?: EventTarget}} PressRoot  A window's element, or a part of it. */

/**
 * The control a pointer or change event was dispatched on: the events this
 * module binds are only fired on elements.
 * @param {Event} event
 * @returns {ChangedField | null}
 */
function targetOf(event) {
  return /** @type {ChangedField | null} */ (event.target);
}

/**
 * Follow the presses on a root's controls, and answer what runs a step at once
 * with no press under way and, with one, on the task after its end, when the
 * browser has sent the click to the control still in place. A press can end
 * unseen, under a native menu: the first move with no button down ends it too.
 * A drop down is no such control, since its list can swallow the release.
 *
 * Nodes are told by `closest`, never by `instanceof`.
 * @param {PressRoot} root
 * @param {string} [controls] the selector a pressed control matches
 * @returns {(step: () => void) => void}
 */
export function afterPress(root, controls = "button, [data-action]") {
  /** @type {(() => void)[]} */
  let waiting = [];
  /** @type {AbortController | null} */
  let press = null;
  const release = () => {
    press?.abort();
    press = null;
    const steps = waiting;
    waiting = [];
    for (const step of steps) setTimeout(step, 0);
  };
  root.addEventListener("pointerdown", (event) => {
    const on = targetOf(event);
    if (!on?.closest(controls) || on.closest("select")) return;
    press?.abort();
    press = new AbortController();
    const { signal } = press;
    const doc = root.ownerDocument ?? root;
    for (const type of ["pointerup", "pointercancel"]) doc.addEventListener(type, release, { capture: true, signal });
    doc.addEventListener("pointermove", (move) => {
      if (/** @type {PointerEvent} */ (move).buttons === 0) release();
    }, { capture: true, signal });
  }, true);
  return (step) => {
    if (press) waiting.push(step);
    else step();
  };
}

/**
 * Write each field on its `change`, for a window whose presses read what was
 * typed for themselves: a change made while a control is pressed is written
 * after the press, and one with no press under way (a Tab away, Enter) at
 * once. A detached field still reads its value.
 * @param {PressRoot} root the window element
 * @param {(field: ChangedField) => void} write the change's write
 * @param {string} [controls] the selector a pressed control matches
 */
export function writeOnChange(root, write, controls) {
  const calm = afterPress(root, controls);
  root.addEventListener("change", (event) => {
    const field = targetOf(event);
    if (field) {
      calm(() => {
        write(field);
      });
    }
  });
}

/** @typedef {{_renderHTML: (context: object, options: object) => unknown}} DrawnWindow */

/** @type {WeakMap<DrawnWindow, DrawnWindow["_renderHTML"]>} each window's own draw, so one opened again is not wrapped twice */
const ownDraw = new WeakMap();

/**
 * Have a window's redraws wait for a press anywhere in it. The change is
 * written at once, so what is pressed reads it. The step is taken on the
 * instance, since each window class is mixed with its own copy of the method.
 * @param {DrawnWindow} app
 * @param {PressRoot} root  the window's element, which outlives its redraws
 */
export function keepPress(app, root) {
  const draw = ownDraw.get(app) ?? app._renderHTML;
  ownDraw.set(app, draw);
  const calm = afterPress(root, "*");
  app._renderHTML = async function _renderHTML(context, options) {
    const drawn = await draw.call(this, context, options);
    /** @type {Promise<void>} */
    const pressEnds = new Promise((resolve) => {
      calm(resolve);
    });
    await pressEnds;
    return drawn;
  };
}

/** @typedef {{rendered: boolean, render: (options?: unknown, more?: unknown) => Promise<unknown>}} HeldWindow */

/** @type {WeakMap<HeldWindow, {jobs: number, asked: boolean}>} the windows waiting for a job, and whether one was asked to draw */
const waitingWindows = new WeakMap();

/** @type {(app: HeldWindow) => void} Have a window note a redraw asked of it and not draw; one asked to open or come forward still does. */
function holdDraws(app) {
  const held = waitingWindows.get(app);
  if (held) {
    held.jobs += 1;
    return;
  }
  const state = { jobs: 1, asked: false };
  waitingWindows.set(app, state);
  const draw = app.render;
  app.render = function render(options, more) {
    if (options === true || /** @type {{force?: boolean} | undefined} */ (options)?.force) return draw.call(this, options, more);
    state.asked = true;
    return Promise.resolve(this);
  };
}

/** @type {(app: HeldWindow) => void} End one job's hold; the last one draws the window whole, if it was asked to and is still open. */
function letDraw(app) {
  const held = waitingWindows.get(app);
  if (!held) return;
  held.jobs -= 1;
  if (held.jobs > 0) return;
  waitingWindows.delete(app);
  // The instance's own step comes off, and the class's method shows again.
  Reflect.deleteProperty(app, "render");
  if (held.asked && app.rendered) app.render().catch(console.error);
}

/**
 * Run a job of many writes to one document with the windows open on it drawn
 * once, after the last write, and not after each.
 * @template T
 * @param {{apps?: object}} doc
 * @param {() => Promise<T>} job
 * @returns {Promise<T>}
 */
export async function drawnOnce(doc, job) {
  const open = /** @type {HeldWindow[]} */ (Object.values(doc.apps ?? {}));
  for (const app of open) holdDraws(app);
  try {
    return await job();
  } finally {
    for (const app of open) letDraw(app);
  }
}

/** Keep each press across the redraws of every window of this module. Called once, at `init`. */
export function installPressKept() {
  Hooks.on("renderApplicationV2", (app, element, _context, options) => {
    const root = elementOf(element);
    // Core's method is protected, and the wrap is this file's to make.
    if (root && options.isFirstRender && isModuleWindow(app)) keepPress(/** @type {DrawnWindow} */ (/** @type {unknown} */ (app)), root);
  });
}
