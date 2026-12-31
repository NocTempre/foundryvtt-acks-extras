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
 * one opens clear of the sidebar's tabs and of the windows already open (`window-place.mjs`).
 *
 * A window names its opening size by class (`acks-extras-win--form`); the px
 * of each name are the style control board's (styles/lib-parts.css). One that
 * names none, a question sized by its words most often, opens at the narrowest
 * named width that holds it.
 */
import { MODULE_ID } from "./constants.mjs";
import { atTypeScale } from "./util.mjs";
import { isLoose, moveByPage, takeFrame } from "./window-frame.mjs";
import { spotFor } from "./window-place.mjs";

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
  // The page's width is settled before the window's place is.
  Hooks.on("renderApplicationV2", holdPage);
  Hooks.on("renderApplicationV2", stayOnScreen);
  Hooks.on("ready", followSidebar);
}

/**
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {unknown} _context
 * @param {{isFirstRender?: boolean, window?: {resizable?: boolean, minimizable?: boolean}, position?: {width?: number | "auto", height?: number | "auto", left?: number | "auto" | null, top?: number | "auto" | null}} | undefined} options  the render options; core's type lacks the frame's `resizable`
 */
function askForCorner(app, _context, options) {
  if (!options?.isFirstRender || !app.hasFrame || !(isModuleWindow(app) || isCompendiumWindow(app))) return;
  if (isModuleWindow(app)) {
    takeFrame(app, options);
    notePlace(app, options);
  } else for (const its of [app.options.window, options.window]) if (its) its.resizable = true;
  openAtSize(app, options);
}

/** @type {WeakMap<object, {left: number, top: number}>} Where each window was last put by `stepAside`; one that stands anywhere else was moved by a hand. */
const put = new WeakMap();

/** @type {(app: foundry.applications.api.ApplicationV2.Any) => {left?: unknown, top?: unknown}} The place a window's kind states for it: where it would open, unless another stands there. */
const homeOf = (app) => /** @type {typeof foundry.applications.api.ApplicationV2} */ (app.constructor).DEFAULT_OPTIONS.position ?? {};

/** @type {WeakSet<object>} The windows whose place this opening leaves open: neither a caller nor a hand has set one. */
const unplaced = new WeakSet();

/**
 * Note whether a window opens with a place of its own. Read ahead of the render, which writes the middle of the screen into the same position.
 *
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {{position?: {left?: number | "auto" | null, top?: number | "auto" | null}}} options
 */
function notePlace(app, options) {
  const last = put.get(app);
  const [left, top] = [options.position?.left ?? app.position.left, options.position?.top ?? app.position.top];
  if (typeof left !== "number" || [last ?? {}, homeOf(app)].some((spot) => left === spot.left && top === spot.top)) unplaced.add(app);
  else unplaced.delete(app);
}

/**
 * Move a window, and remember the place as one no hand chose.
 *
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {{left: number, top?: number}} spot
 */
function stepAside(app, spot) {
  app.setPosition(spot);
  const { left, top } = app.position;
  if (typeof left === "number" && typeof top === "number") put.set(app, { left, top });
}

/** @type {(app: foundry.applications.api.ApplicationV2.Any) => boolean} Does a window stand open, in this browser window, at its full size? */
const stands = ({ hasFrame, element }) => hasFrame && element.isConnected && element.ownerDocument === document && !element.matches(".minimized, .minimizing, .maximizing");

/** @type {(app: foundry.applications.api.ApplicationV2.Any) => number} The height of a window's title bar. */
const barOf = ({ element }) => element.querySelector(".window-header")?.getBoundingClientRect().height ?? 0;

/** @type {(app: foundry.applications.api.ApplicationV2.Any) => number} The width a title bar's buttons take at its end, where no hand can drag the window. */
function buttonsOf({ element }) {
  const lefts = [...element.querySelectorAll(":scope > .window-header > .header-control")].map((one) => one.getBoundingClientRect()).filter(({ width }) => width > 0).map(({ left }) => left);
  return lefts.length ? element.getBoundingClientRect().right - Math.min(...lefts) : 0;
}

/**
 * What `measure` answers once the moves under way in `root` have run their course: each is set to its end and put back, with nothing drawn between.
 * @template T
 * @param {Element | null} root
 * @param {() => T} measure
 * @returns {T}
 */
function atRest(root, measure) {
  const moves = (root?.getAnimations({ subtree: true }) ?? []).map((move) => ({ move, at: move.currentTime, end: move.effect?.getComputedTiming().endTime })).filter(({ end }) => typeof end === "number" && Number.isFinite(end));
  for (const { move, end = null } of moves) move.currentTime = end;
  try {
    return measure();
  } finally {
    for (const { move, at } of moves) move.currentTime = at;
  }
}

/** @returns {number} the left edge of the sidebar's tabs as they stand once it has folded or unfolded, or the screen's right one where they are not drawn */
function sidebarEdge() {
  const tabs = atRest(document.querySelector("#sidebar"), () => document.querySelector("#sidebar-tabs")?.getBoundingClientRect());
  return tabs?.width ? tabs.left : document.documentElement.clientWidth;
}

/**
 * How large a window stands once it is open: a size it was given may land after the render hook, when it still measures its least.
 *
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {{width?: unknown, height?: unknown} | undefined} given the render's own position
 * @returns {{width: number, height: number}}
 */
function openedSize({ element, position }, given) {
  const { clientWidth, clientHeight } = document.documentElement;
  /** @type {(drawn: number, most: number, ...stated: unknown[]) => number} */
  const largest = (drawn, most, ...stated) => Math.max(drawn, Math.min(most, Math.max(0, ...stated.filter((px) => typeof px === "number"))));
  return { width: largest(element.offsetWidth, clientWidth, position.width, given?.width), height: largest(element.offsetHeight, clientHeight * CAP, position.height, given?.height) };
}

/**
 * Move a window left of the sidebar's tabs where it lies over them. One a hand put here keeps counting as such.
 *
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {boolean} [ours] move only a window no hand has placed
 */
function clearTabs(app, ours = false) {
  const last = put.get(app);
  const placed = last?.left === app.position.left && last.top === app.position.top;
  const edge = sidebarEdge();
  const { left, right, width } = app.element.getBoundingClientRect();
  if ((ours && !placed) || right <= edge + ROUNDING || left >= edge || left <= 0) return;
  const spot = { left: Math.max(0, edge - width) };
  if (placed) stepAside(app, spot);
  else app.setPosition(spot);
}

/**
 * Open a window left of the sidebar's tabs and clear of the windows already open, as far as the screen has the room: core
 * opens each at the middle or at the place its kind states, one over the other. A question stands over the window it is about, and clear of other questions alone.
 *
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {{width?: unknown, height?: unknown} | undefined} given the render's own position
 */
function openClear(app, given) {
  if (!unplaced.has(app)) return;
  const others = [...foundry.applications.instances.values()].filter((one) => one !== app && stands(one) && (!isLoose(app) || isLoose(one))).toSorted((a, b) => a.position.zIndex - b.position.zIndex).map((one) => {
    const { left, top, width, height } = one.element.getBoundingClientRect();
    return { left, top, width, height, bar: barOf(one), buttons: buttonsOf(one) };
  });
  const { width, height } = openedSize(app, given);
  const { clientWidth, clientHeight } = document.documentElement;
  stepAside(app, spotFor({ width, height, bar: barOf(app), buttons: buttonsOf(app) }, { width: sidebarEdge(), height: clientHeight, across: clientWidth, tools: document.querySelector("#scene-controls")?.getBoundingClientRect().right }, others, homeOf(app)));
}

/** Move this module's windows left as the sidebar unfolds under them, so its tabs stay in reach. */
function followSidebar() {
  const sidebar = document.querySelector("#sidebar");
  if (!sidebar) return;
  let was = sidebarEdge();
  new ResizeObserver(() => {
    const edge = sidebarEdge();
    const unfolds = edge < was;
    was = edge;
    if (!unfolds) return;
    for (const app of foundry.applications.instances.values()) {
      if (isModuleWindow(app) && stands(app)) clearTabs(app);
    }
  }).observe(sidebar);
}

/** The class of a window that is dragged no smaller than all of its page, or than the highest of its few tabs. */
const PAGE_CLASS = "acks-extras-least--page";

/** The most of the screen's height a window takes, as the board's `--acks-extras-win-cap` has it. */
const CAP = 0.92;

/**
 * How high a window stands at `width`, with the highest of its tabs open. The styles it changes are the caller's to put back.
 *
 * @param {HTMLElement} root
 * @param {number} width
 * @returns {number}
 */
function pageHeight(root, width) {
  Object.assign(root.style, { width: `${width}px`, height: "auto" });
  const pages = [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('.window-content .tab[data-group="primary"]:not(nav *)'))];
  const open = pages.find((page) => page.classList.contains("active"))?.dataset["tab"];
  if (!open) return root.offsetHeight;
  // Several parts can make up one page.
  const show = (/** @type {string | undefined} */ shown) => {
    for (const page of pages) page.classList.toggle("active", page.dataset["tab"] === shown);
    return root.offsetHeight;
  };
  const highest = Math.max(...pages.map((page) => show(page.dataset["tab"])));
  show(open);
  return highest;
}

/**
 * Tell the style sheet how wide a window opens and how high its page stands at that width. A page higher than the
 * screen takes the next named width that holds it, where its columns stand side by side; where none does, the one it
 * stands lowest at. Measured at each draw, since a page grows with what it lists.
 *
 * @param {foundry.applications.api.ApplicationV2.Any} app
 */
function holdPage(app) {
  if (!app.hasFrame || !app.options.classes.includes(PAGE_CLASS)) return;
  const { element: root } = app;
  if (root.matches(".minimized, .minimizing, .maximizing")) return;
  const { width: name } = sizeNames(app);
  const least = name && windowSize(name);
  if (!least) return;
  const { width, height, maxHeight } = root.style;
  const { innerWidth, innerHeight } = globalThis;
  root.style.setProperty("--acks-extras-page-width", "0px");
  root.style.setProperty("--acks-extras-page-height", "0px");
  root.style.maxHeight = "none";
  const sizes = [least, ...WIDTHS.flatMap((each) => windowSize(each) ?? []).filter((px) => px > least)].map((px) => Math.min(px, innerWidth));
  let best = { px: 0, high: Infinity };
  for (const px of sizes) {
    const high = pageHeight(root, px);
    if (high < best.high) best = { px, high };
    if (high <= innerHeight * CAP) break;
  }
  root.style.setProperty("--acks-extras-page-width", `${best.px}px`);
  root.style.setProperty("--acks-extras-page-height", `${best.high}px`);
  Object.assign(root.style, { width, height, maxHeight });
  if (best.px > root.offsetWidth || best.px > (Number(app.position.width) || 0)) app.setPosition({ width: best.px });
}

/** What a window's edge can pass the screen's by, in px, from rounding and not from growth. */
const ROUNDING = 0.5;

/** The parts of a window whose page can come to scroll. */
const PAGES = ".window-content, .window-content [data-application-part], .window-content .tab.active";

/**
 * Measure a window again when its page is filled after the draw was measured, as one that shows outlines first is, and
 * no longer fits: at once, so no page is drawn cut, and as the frame ends. Once a frame at most; measuring adds and removes nothing, so it calls for no other. A window about to
 * be dragged is measured once more, since what filled it may have grown it and not made it scroll.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 */
function holdLatePage(app) {
  const root = app.element;
  let waiting = false;
  const look = () => {
    if (root.isConnected && [...root.querySelectorAll(PAGES)].some((page) => page.scrollHeight > page.clientHeight + 1)) holdPage(app);
  };
  new MutationObserver(() => {
    if (waiting) return;
    waiting = true;
    look();
    requestAnimationFrame(() => {
      waiting = false;
      look();
    });
  }).observe(root, { childList: true, subtree: true });
  root.addEventListener("pointerdown", ({ target }) => {
    if (/** @type {Element} */ (target).matches(".window-resize-handle")) holdPage(app);
  }, { capture: true });
}

/**
 * Keep a window on the screen as it grows. Core holds a window inside the
 * screen each time it positions it, and caps its height there, but a window
 * sized by its content grows with a tab or a redraw and is not positioned
 * again. Where that leaves an edge past the screen, core is asked to position
 * it once more, which moves it up. A minimized window, one on its way to or
 * from that, and one in a browser window of its own are left to core. One that grows where it was
 * placed for the user also keeps clear of the sidebar's tabs; one sized by its corner is the user's.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {unknown} _element
 * @param {unknown} _context
 * @param {{isFirstRender?: boolean, position?: {width?: unknown, height?: unknown}} | undefined} options
 */
function stayOnScreen(app, _element, _context, options) {
  if (!options?.isFirstRender || !app.hasFrame || !isModuleWindow(app)) return;
  widenToNamed(app);
  openClear(app, options.position);
  const root = app.element;
  if (app.options.classes.includes(PAGE_CLASS)) holdLatePage(app);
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
    clearTabs(app, true);
  }).observe(root);
  root.addEventListener("pointerdown", ({ target }) => {
    if (/** @type {Element} */ (target).matches(".window-resize-handle")) put.delete(app);
  }, { capture: true });
}
