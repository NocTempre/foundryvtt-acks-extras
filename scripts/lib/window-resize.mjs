// @ts-check
/**
 * Every window this module opens with a frame has a drag corner. Core gives one only to a
 * window that asks, so the ask is made here once, with the frame itself
 * (`window-frame.mjs`). A window is this module's by a class it declares, the
 * declaration that also joins it to a scroll contract (styles/lib.css). See
 * docs/lib/DECISIONS.md, "The drag corner is asked for once". Core's compendium
 * window, which asks for none, gets one here too.
 *
 * A window of this module that grows stays on the screen, asked for here once too, and
 * one opens clear of the sidebar's tabs.
 *
 * A window names its opening size by class (`acks-extras-win--form`); the px
 * of each name are the style control board's (styles/lib-parts.css). One that
 * names none, a question sized by its words most often, opens at the narrowest
 * named width that holds it.
 */
import { MODULE_ID } from "./constants.mjs";
import { atTypeScale } from "./util.mjs";
import { isLoose, moveByPage, takeFrame } from "./window-frame.mjs";

/** The class that names a size, its name captured. */
const SIZE_CLASS = /^acks-extras-win--(?<size>[a-z]+)$/u;

/** The named widths, narrowest first. */
const WIDTHS = Object.freeze(["slim", "prompt", "form", "board", "sheet", "wide"]);

/** The sizes that are heights; every other name is a width. */
const HEIGHTS = new Set(["low", "tall"]);

/**
 * Did this application declare a class of this module? `options.classes` is
 * read and not the root's class list, which also holds what a render added.
 *
 * @param {{ options?: { classes?: string[] } } | null | undefined} app
 * @returns {boolean}
 */
export function isModuleWindow(app) {
  const classes = app?.options?.classes;
  if (!Array.isArray(classes)) return false;
  return classes.some((c) => c === MODULE_ID || c.startsWith(`${MODULE_ID}-`));
}

/**
 * Is this core's window over a compendium's contents?
 *
 * @param {{ options?: { classes?: string[] } } | null | undefined} app
 * @returns {boolean}
 */
const isCompendiumWindow = (app) => {
  const classes = app?.options?.classes;
  return Array.isArray(classes) && classes.includes("compendium-directory");
};

/**
 * A named size of the control board in px, at the seat's type size.
 *
 * @param {string} size
 * @returns {number | undefined} undefined where the board holds no such size
 */
export function windowSize(size) {
  const px = Number.parseFloat(getComputedStyle(document.body).getPropertyValue(`--acks-extras-win-${size}`));
  return Number.isFinite(px) ? atTypeScale(px) : undefined;
}

/**
 * The size names a window's classes carry, by the edge each one sets.
 *
 * @param {{ options?: { classes?: string[] } } | null | undefined} app
 * @returns {{width?: string, height?: string}}
 */
export function sizeNames(app) {
  /** @type {{width?: string, height?: string}} */
  const names = {};
  for (const name of app?.options?.classes ?? []) {
    const size = SIZE_CLASS.exec(name)?.groups?.["size"];
    if (size) names[HEIGHTS.has(size) ? "height" : "width"] = size;
  }
  return names;
}

/**
 * The narrowest named width that holds `px`, the widest where none does.
 *
 * @param {number} px
 * @returns {number} `px` itself where the board holds no sizes
 */
function namedWidthFor(px) {
  const widths = WIDTHS.flatMap((name) => windowSize(name) ?? []);
  return widths.find((width) => width >= px) ?? widths.at(-1) ?? px;
}

/**
 * Open a window that names no width at a named one. Its content is measured as
 * it stands, and it keeps its middle. A width a caller states for this render is kept.
 *
 * @param {foundry.applications.api.ApplicationV2.Any} app
 */
function widenToNamed(app) {
  const { width, left } = app.position;
  if (sizeNames(app).width || (typeof width === "number" && width !== app.options.position.width)) return;
  const drawn = app.element.offsetWidth;
  const named = drawn ? namedWidthFor(drawn) : drawn;
  if (named === drawn) return;
  app.setPosition({ width: named, ...(typeof left === "number" ? { left: Math.max(0, left - (named - drawn) / 2) } : {}) });
}

/**
 * Open a window at the size its classes name; without a frame its height is its page's, and the named one its least. A size given to this render, by
 * a caller or by a module that remembers windows, is kept.
 *
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {{position?: {width?: number | "auto", height?: number | "auto"}}} options
 */
function openAtSize(app, options) {
  const names = sizeNames(app);
  for (const edge of /** @type {const} */ (["width", "height"])) {
    if (edge === "height" && isLoose(app)) continue;
    const px = names[edge] && windowSize(names[edge]);
    const stated = app.options.position[edge];
    if (!px || !options.position || (typeof options.position[edge] === "number" && options.position[edge] !== stated)) continue;
    options.position[edge] = px;
    app.options.position[edge] = px;
  }
}

/**
 * Ask for the corner and the named size on a window's first render, and keep the window on the screen from then on. Core builds the handle
 * once, from the application's option, while it builds the frame, and the
 * frame update then reads the render options first. `preRender` runs ahead of
 * both, so it sets both. A frameless window has no corner to ask for.
 */
export function installWindowResize() {
  Hooks.on("preRenderApplicationV2", askForCorner);
  Hooks.on("renderApplicationV2", stayOnScreen);
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {unknown} _context
 * @param {{isFirstRender?: boolean, window?: {resizable?: boolean, minimizable?: boolean}, position?: {width?: number | "auto", height?: number | "auto"}} | undefined} options  the render options; core's type lacks the frame's `resizable`
 */
function askForCorner(app, _context, options) {
  if (!options?.isFirstRender || !app.hasFrame || !(isModuleWindow(app) || isCompendiumWindow(app))) return;
  if (isModuleWindow(app)) takeFrame(app, options);
  else for (const its of [app.options.window, options.window]) if (its) its.resizable = true;
  openAtSize(app, options);
}

/**
 * Open a window left of the sidebar's tabs where the screen has the room: core centers it, and a wide one would lie
 * over them. A place a caller states for this render is kept.
 *
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {number | "auto" | null | undefined} stated
 */
function clearOfSidebar(app, stated) {
  const tabs = document.querySelector("#sidebar-tabs")?.getBoundingClientRect();
  if (!tabs?.width || typeof stated === "number") return;
  const { left, right, width } = app.element.getBoundingClientRect();
  if (right > tabs.left && left < tabs.left && width <= tabs.left) app.setPosition({ left: tabs.left - width });
}

/** What a window's edge can pass the screen's by, in px, from rounding and not from growth. */
const ROUNDING = 0.5;

/**
 * Keep a window on the screen as it grows. Core holds a window inside the
 * screen each time it positions it, and caps its height there, but a window
 * sized by its content grows with a tab or a redraw and is not positioned
 * again. Where that leaves an edge past the screen, core is asked to position
 * it once more, which moves it up. A minimized window, one on its way to or
 * from that, and one in a browser window of its own are left to core.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {unknown} _element
 * @param {unknown} _context
 * @param {{isFirstRender?: boolean, position?: {left?: number | "auto" | null}} | undefined} options
 */
function stayOnScreen(app, _element, _context, options) {
  if (!options?.isFirstRender || !app.hasFrame || !isModuleWindow(app)) return;
  widenToNamed(app);
  clearOfSidebar(app, options.position?.left);
  const root = app.element;
  if (isLoose(app)) {
    moveByPage(app);
    const { height } = sizeNames(app);
    if (height) root.style.minHeight = `min(${windowSize(height)}px, var(--acks-extras-win-cap))`;
  }
  new ResizeObserver(() => {
    if (!root.isConnected || root.ownerDocument !== document || root.matches(".minimized, .minimizing, .maximizing")) return;
    const { bottom, right } = root.getBoundingClientRect();
    const { clientHeight, clientWidth } = document.documentElement;
    if (bottom > clientHeight + ROUNDING || right > clientWidth + ROUNDING) app.setPosition();
  }).observe(root);
}
