// @ts-check
/* global document, foundry, game, ui */
/**
 * The Judge's side of the screen: a drawer along the foot of the window with as
 * many panels as the Judge opens, each showing any page of the inserts whole, as
 * tables where the page prints them (`page-view.mjs`). A press works a line and a right press
 * opens its board, small as it is; a table's magnifier pops it out. The window's
 * width says how many panels stand at once, and the side arrows reach the rest. Only the drawer's tab
 * shows while the screen is down. The tab drags along the foot of the window and
 * the pages' upper edge up and down, and the drawer turns round to the players' side.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { loadArt } from "../lib/scene-art.mjs";
import { drawArt, openPlayersSide } from "./art.mjs";
import { PAGES } from "./blocks.mjs";
import { loadLines } from "./pages.mjs";
import { pageView, standBlocks } from "./page-view.mjs";
import { clearPlace, followDrag, LEAST_TALL, mostTall, panelsIn, within } from "./place.mjs";
import { dropHeld, heldModifiers, signed } from "./rolls.mjs";
import { LANG, panelPages, screenUp, seatPlace, setPanelPages, setScreenUp, setSeatPlace } from "./state.mjs";
import { drawnFrom, hearTables } from "./table-press.mjs";
import { drawTables, openTable } from "./table-window.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const loc = makeLoc(LANG);
const T = `modules/${MODULE_ID}/templates/judge-screen`;

/**
 * The words over a page, its number beside them.
 * @param {number} page
 * @returns {string}
 */
const pageLabel = (page) => loc(`page.${page}`);

/** The least a page's type is drawn at for its tables to stand where the page prints them, as a share, and how fast it is brought there. */
const LEAST = 0.7;
const STEP = 0.02;

/** What is dragged: the tab along the foot of the window, and the pages' upper edge. */
const TAB = '[data-action="raise"]';
const EDGE = "[data-edge]";

/** How far an arrow key moves the tab, in pixels, and the edge, as a share of the window's height. */
const NUDGE = Object.freeze({ tab: 16, edge: 0.02 });

/**
 * Draw type smaller until each of these blocks stands in its printed place.
 * @param {HTMLElement} root what carries the type's size
 * @param {Element[]} blocks
 */
function squeeze(root, blocks) {
  root.style.removeProperty("--squeeze");
  for (let share = 1 - STEP; share > LEAST && blocks.some((block) => block.scrollHeight > block.clientHeight + 1); share -= STEP) root.style.setProperty("--squeeze", share.toFixed(2));
}

/** @type {WeakMap<HTMLElement, string>} what each page's type was last sized to; a page drawn again is a new element, and is sized again */
const sizedTo = new WeakMap();

/**
 * What a page's type is sized by, beside its words.
 * @param {HTMLElement} page
 * @returns {string} its size, its fonts, and how many fonts have loaded
 */
function typeRoom(page) {
  const { width, height } = page.getBoundingClientRect();
  const fonts = ["h3", "td", "p"].map((part) => {
    const words = page.querySelector(`[data-block] ${part}`);
    return words ? getComputedStyle(words).fontFamily : "";
  });
  return [width, height, ...fonts, [...document.fonts].filter(({ status }) => status === "loaded").length].join("|");
}

/**
 * Size a page's type, the same for all its tables; a note in a box of its own, which the page prints smaller, has its own size.
 * A page whose room is as it was is left alone.
 * @param {HTMLElement} page
 */
function sizeType(page) {
  if (page.offsetParent === null) return;
  const room = typeRoom(page);
  if (sizedTo.get(page) === room) return;
  sizedTo.set(page, room);
  const blocks = /** @type {HTMLElement[]} */ ([...page.querySelectorAll("[data-block]:has(table)")]);
  const isNote = (/** @type {HTMLElement} */ block) => block.matches(".is-prose:not(:has(h3))");
  squeeze(page, blocks.filter((block) => !isNote(block)));
  for (const note of blocks.filter(isNote)) squeeze(note, [note]);
}

/**
 * A page's blocks, or none where nothing of it is imported.
 * @param {import("./page-view.mjs").BlockView[]} blocks
 */
const drawn = (blocks) => (blocks.some(({ body, head }) => body.length + head.length > 0) ? blocks : []);

/** @returns {HTMLElement[]} the sidebar and its parts: an open tab may stand outside the box of the bar that holds it */
export function sidebarParts() {
  const bar = /** @type {{element?: HTMLElement}} */ (/** @type {unknown} */ (ui.sidebar)).element;
  return bar ? [bar, .../** @type {HTMLElement[]} */ ([...bar.children])] : [];
}

/** @returns {number} how much of the window's right side the sidebar takes, in pixels */
export function besideSidebar() {
  const edges = sidebarParts().map((part) => part.getBoundingClientRect()).filter(({ width }) => width > 0).map(({ left }) => left);
  return Math.max(0, window.innerWidth - Math.min(window.innerWidth, ...edges));
}

/** @returns {HTMLElement[]} the player list, and the hotbar's parts, whose own box may be wider than they are */
export const footParts = () => /** @type {HTMLElement[]} */ ([...document.querySelectorAll("#players, #hotbar > *")]);

/** @returns {import("./place.mjs").Taken[]} what stands at the foot of the window, where the tab would cover it */
function footTaken() {
  const boxes = footParts().map((part) => part.getBoundingClientRect()).filter(({ width, height }) => width > 0 && height > 0);
  return boxes.map(({ left, right, top }) => ({ left, right, rise: window.innerHeight - top }));
}

/** The drawer. */
class JudgeScreen extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    id: "acks-extras-judge-screen",
    // no-scroll: a drawer along the foot of the window, whose pages stand whole in their panels
    classes: ["acks-ui", "acks-extras", "acks-extras-judge-screen"],
    window: { frame: false, positioned: false },
    actions: {
      raise: JudgeScreen.#onRaise,
      players: JudgeScreen.#onPlayers,
      round: JudgeScreen.#onRound,
      turn: JudgeScreen.#onTurn,
      enlarge: JudgeScreen.#onEnlarge,
      magnify: JudgeScreen.#onMagnify,
      dropPick: JudgeScreen.#onDropPick,
      along: JudgeScreen.#onAlong,
      open: JudgeScreen.#onOpen,
      shut: JudgeScreen.#onShut,
    },
  };

  /** @override */
  static PARTS = {
    bar: { template: `${T}/bar.hbs` },
    pages: { template: `${T}/pages.hbs`, templates: [`${T}/block.hbs`, `${T}/row.hbs`] },
  };

  /** @type {number | null} The panel brought forward, or null. */
  #forward = null;

  /** The first of the open panels in view. */
  #first = 0;

  /** Whether this window shows the players' side in place of the pages. */
  #isTurned = false;

  /** @type {import("./state.mjs").SeatPlace} What a drag under way has moved, over what the seat keeps. */
  #held = {};

  /** Where the bar stands with no hand on it, as last found with the screen down. */
  #clear = { left: 0, lift: 0 };

  /**
   * @override
   * @returns {Promise<never>}
   */
  async _prepareContext() {
    const up = screenUp();
    this.#isTurned &&= up;
    const shown = up && !this.#isTurned ? panelPages() : [];
    if (shown.length > 0) await Promise.all([loadArt(), loadLines(shown)]);
    const picks = heldModifiers();
    const from = drawnFrom();
    const panels = shown.map((page, panel) => ({
      panel,
      page,
      label: pageLabel(page),
      isForward: this.#forward === panel,
      pages: PAGES.map((value) => ({ value, label: pageLabel(value), selected: value === page })),
      blocks: drawn(pageView(page, from)),
    }));
    return /** @type {never} */ ({
      up,
      forward: this.#forward !== null,
      single: shown.length === 1,
      picks: picks.map(({ key, name, figure }) => ({ key, label: `${name} ${signed(figure)}`, aria: loc("dropPick", { name }) })),
      isTurned: this.#isTurned,
      isSized: this.#forward === null && panels.some(({ blocks }) => blocks.length > 0),
      panels,
    });
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(/** @type {never} */ (context), /** @type {never} */ (options));
    this.element.addEventListener("pointerdown", this.#onPress.bind(this));
    this.element.addEventListener("keydown", this.#onKey.bind(this));
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(/** @type {never} */ (context), /** @type {never} */ (options));
    standBlocks(this.element);
    this.fit();
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    for (const table of element.querySelectorAll("[data-page]")) hearTables(/** @type {HTMLElement} */ (table));
    for (const select of element.querySelectorAll("select[data-panel]")) {
      select.addEventListener("change", (event) => {
        const field = /** @type {HTMLSelectElement} */ (event.currentTarget);
        const panel = Number(field.dataset["panel"]);
        void setPanelPages(panelPages().map((page, i) => (i === panel ? Number(field.value) : page)));
      });
    }
  }

  /** Fit the drawer to the window, its type and the players' side with it. */
  fit() {
    if (!this.rendered) return;
    this.#stand();
    for (const page of this.element.querySelectorAll("[data-page]")) sizeType(/** @type {HTMLElement} */ (page));
    const tall = drawArt(besideSidebar(), this.#isTurned);
    if (this.#isTurned) liftInterface(screenUp() ? Math.max(tall, this.element.offsetHeight) : null);
  }

  /** Keep clear of the sidebar, stand where the seat has the drawer, and tell the interface how high that is so the hotbar and the player list sit above it. */
  #stand() {
    const beside = besideSidebar();
    const room = window.innerWidth - beside;
    const { left, tall } = { ...seatPlace(), ...this.#held };
    this.element.style.setProperty("right", `${beside}px`);
    for (const name of ["--acks-extras-drawer", "--acks-extras-drawer-one"]) {
      if (tall === undefined) this.element.style.removeProperty(name);
      else this.element.style.setProperty(name, `${100 * tall}vh`);
    }
    this.#place(panelsIn(room, (tall ?? 0) * window.innerHeight));
    liftInterface(null);
    this.#standBar(room, left);
    if (screenUp() && !this.#isTurned && this.#forward === null) liftInterface(this.element.offsetHeight);
    const edge = this.element.querySelector(EDGE);
    edge?.setAttribute("aria-valuemax", String(Math.round(100 * mostTall(room, window.innerHeight))));
    edge?.setAttribute("aria-valuenow", String(Math.round(100 * this.#tall())));
  }

  /**
   * Stand the bar where a hand left it, inside the window, or else where it covers nothing.
   * @param {number} room the drawer's width
   * @param {number | undefined} left
   */
  #standBar(room, left) {
    const bar = /** @type {HTMLElement | null} */ (this.element.querySelector("[data-part-bar]"));
    if (!bar) return;
    // Its width where it has all the room there is, since it folds in less.
    bar.style.margin = "0";
    const wide = bar.offsetWidth;
    if (!screenUp()) this.#clear = clearPlace(wide, room, footTaken());
    bar.style.marginInlineStart = `${within(left ?? this.#clear.left, 0, room - wide)}px`;
    if (!screenUp() && left === undefined) bar.style.marginBlockEnd = `${this.#clear.lift}px`;
  }

  /** @returns {number} how high the pages in view are drawn, as a share of the window's height */
  #tall() {
    const page = /** @type {HTMLElement | null} */ (this.element.querySelector("[data-open]:not([hidden]) [data-page]"));
    return (page?.offsetHeight ?? 0) / window.innerHeight;
  }

  /**
   * Move the tab or the edge, before the seat keeps it.
   * @param {Element} handle
   * @returns {(x: number, y: number) => void} told how far from where it stands now, in pixels
   */
  #mover(handle) {
    const room = window.innerWidth - besideSidebar();
    if (handle.matches(EDGE)) {
      const tall = this.#tall();
      return (_x, y) => {
        this.#held = { tall: within(tall - y / window.innerHeight, LEAST_TALL, mostTall(room, window.innerHeight)) };
        this.#stand();
      };
    }
    const bar = handle.closest("[data-part-bar]")?.getBoundingClientRect();
    const [left, wide] = [bar?.left ?? 0, bar?.width ?? 0];
    return (x) => {
      this.#held = { left: within(left + x, 0, room - wide) };
      this.#stand();
    };
  }

  /** Have the seat keep what was moved. */
  async #keep() {
    await setSeatPlace(this.#held);
    this.#held = {};
    this.fit();
  }

  /** @param {PointerEvent} event */
  #onPress(event) {
    const handle = /** @type {Element} */ (event.target).closest(`${TAB}, ${EDGE}`);
    if (event.button !== 0 || !handle) return;
    followDrag(this.element, event, {
      move: this.#mover(handle),
      end: () => {
        void this.#keep();
      },
    });
  }

  /**
   * The arrow keys move the tab or the edge that has the focus.
   * @param {KeyboardEvent} event
   */
  #onKey(event) {
    const handle = /** @type {Element} */ (event.target).closest(`${TAB}, ${EDGE}`);
    if (!handle || event.ctrlKey || event.altKey || event.metaKey) return;
    const [keys, step] = handle.matches(EDGE) ? [["ArrowUp", "ArrowDown"], NUDGE.edge * window.innerHeight] : [["ArrowLeft", "ArrowRight"], NUDGE.tab];
    const way = keys.indexOf(event.key);
    if (way === -1) return;
    // The map would move by the same key.
    event.preventDefault();
    event.stopPropagation();
    const by = way === 0 ? -step : step;
    this.#mover(handle)(by, by);
    void this.#keep();
  }

  /**
   * Show the panels in view and hide the rest. The arrow at a side that hides none is greyed.
   * @param {number} room how many stand at once
   */
  #place(room) {
    const panels = /** @type {NodeListOf<HTMLElement>} */ (this.element.querySelectorAll("[data-open]"));
    const last = Math.max(0, panels.length - room);
    this.#first = Math.min(this.#first, last);
    const [from, count] = this.#forward === null ? [this.#first, room] : [this.#forward, 1];
    for (const [i, panel] of panels.entries()) panel.hidden = i < from || i >= from + count;
    this.element.querySelector("[data-part-pages]")?.classList.toggle("is-single", Math.min(count, panels.length) === 1);
    for (const arrow of /** @type {NodeListOf<HTMLButtonElement>} */ (this.element.querySelectorAll("[data-action='along']"))) {
      arrow.hidden = this.#forward !== null;
      arrow.disabled = Number(arrow.dataset["by"]) < 0 ? this.#first === 0 : this.#first === last;
    }
  }

  /** @this {JudgeScreen} */
  static async #onRaise() {
    this.#forward = null;
    await setScreenUp(!screenUp());
  }

  static #onPlayers() {
    void openPlayersSide();
  }

  /**
   * Show the players' side on this window alone, or the pages again.
   * @this {JudgeScreen}
   */
  static #onRound() {
    this.#isTurned = !this.#isTurned;
    void this.render();
  }

  /**
   * @this {JudgeScreen}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onTurn(_event, target) {
    const panel = Number(target.dataset["panel"]);
    const pages = panelPages();
    const at = PAGES.indexOf(Number(pages[panel])) + Number(target.dataset["by"]);
    pages[panel] = Number(PAGES[(at + PAGES.length) % PAGES.length]);
    await setPanelPages(pages);
  }

  /**
   * @this {JudgeScreen}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #onAlong(_event, target) {
    this.#first = Math.max(0, this.#first + Number(target.dataset["by"]));
    this.fit();
  }

  /**
   * Open one more panel at the end, on the first page no panel shows, and bring it into view.
   * @this {JudgeScreen}
   */
  static async #onOpen() {
    const pages = panelPages();
    this.#forward = null;
    this.#first = pages.length;
    await setPanelPages([...pages, Number(PAGES.find((page) => !pages.includes(page)) ?? PAGES[0])]);
  }

  /**
   * @this {JudgeScreen}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static async #onShut(_event, target) {
    const pages = panelPages();
    if (pages.length === 1) return;
    this.#forward = null;
    await setPanelPages(pages.toSpliced(Number(target.dataset["panel"]), 1));
  }

  /**
   * @this {JudgeScreen}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #onEnlarge(_event, target) {
    const panel = Number(target.dataset["panel"]);
    this.#forward = this.#forward === panel ? null : panel;
    void this.render({ parts: ["pages"] });
  }

  /**
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #onMagnify(_event, target) {
    openTable(target.dataset["id"] ?? "");
  }

  /**
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  static #onDropPick(_event, target) {
    dropHeld(target.dataset["key"] ?? "");
  }
}

/** @type {JudgeScreen | null} */
let drawer = null;

/**
 * Lift the hotbar and the player list over what stands along the foot of this
 * window; null leaves them as they are.
 * @param {number | null} height in pixels
 */
export function liftInterface(height) {
  if (height === null) {
    if (!screenUp()) liftInterface(0);
    return;
  }
  document.body.classList.toggle("acks-extras-screen-up", height > 0);
  document.body.style.setProperty("--acks-extras-screen-height", `${height}px`);
}

/** Draw the drawer, or draw it again; a player's window has none. */
export function drawScreen() {
  if (!game.user.isGM) return;
  drawTables();
  const isNew = drawer === null;
  drawer ??= new JudgeScreen();
  const draw = drawer.render({ force: true });
  if (isNew) void draw.then(fitScreen);
}

/** Draw what a pick changes: the bar's chips and the lines it marks. */
export function drawPicks() {
  drawTables();
  if (drawer?.rendered) void drawer.render();
}

/** Fit the drawer to the window again. */
export function fitScreen() {
  drawer?.fit();
}
