// @ts-check
/* global document, foundry, game, ui */
/**
 * The Judge's side of the screen: a drawer along the foot of the window with as
 * many panels as the Judge opens, each showing any page of the inserts whole, as
 * tables where the page prints them (`page-view.mjs`). A press works a line and a right press
 * opens its board, small as it is; a table's magnifier pops it out. The window's
 * width says how many panels stand at once, and the side arrows reach the rest. Only the drawer's tab
 * shows while the screen is down.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { loadArt } from "../lib/scene-art.mjs";
import { openPlayersSide } from "./art.mjs";
import { PAGES } from "./blocks.mjs";
import { loadLines } from "./pages.mjs";
import { pageView, standBlocks } from "./page-view.mjs";
import { dropHeld, heldModifiers, signed } from "./rolls.mjs";
import { LANG, panelPages, screenUp, setPanelPages, setScreenUp } from "./state.mjs";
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

/** The least a table's type is drawn at to stand where the page prints it, as a share, and how fast it is brought there. */
const LEAST = 0.7;
const STEP = 0.03;

/** The least width a panel is given while more than one stands, in pixels: two of them at 1080p, three at 1440p. */
const PANEL_ROOM = 720;

/**
 * Draw a table's type smaller until it stands in its printed place.
 * @param {HTMLElement} block
 */
function squeeze(block) {
  const table = block.querySelector("table");
  if (!table || block.offsetParent === null) return;
  table.style.removeProperty("--squeeze");
  for (let share = 1; share > LEAST && block.scrollHeight > block.clientHeight + 1; share -= STEP) table.style.setProperty("--squeeze", String(share));
}

/**
 * A page's blocks, or none where nothing of it is imported.
 * @param {import("./page-view.mjs").BlockView[]} blocks
 */
const drawn = (blocks) => (blocks.some(({ body, head }) => body.length + head.length > 0) ? blocks : []);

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
      turn: JudgeScreen.#onTurn,
      enlarge: JudgeScreen.#onEnlarge,
      magnify: JudgeScreen.#onMagnify,
      dropPick: JudgeScreen.#onDropPick,
      along: JudgeScreen.#onAlong,
      open: JudgeScreen.#onOpen,
      close: JudgeScreen.#onClose,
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

  /**
   * @override
   * @returns {Promise<never>}
   */
  async _prepareContext() {
    const up = screenUp();
    const shown = up ? panelPages() : [];
    if (up) await Promise.all([loadArt(), loadLines(shown)]);
    const picks = heldModifiers();
    const from = drawnFrom();
    return /** @type {never} */ ({
      up,
      forward: this.#forward !== null,
      single: shown.length === 1,
      picks: picks.map(({ key, name, figure }) => ({ key, label: `${name} ${signed(figure)}`, aria: loc("dropPick", { name }) })),
      panels: shown.map((page, panel) => ({
        panel,
        page,
        label: pageLabel(page),
        isForward: this.#forward === panel,
        pages: PAGES.map((value) => ({ value, label: pageLabel(value), selected: value === page })),
        blocks: drawn(pageView(page, from)),
      })),
    });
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

  /** Keep clear of the sidebar, and tell the interface how high the drawer stands so the hotbar and the player list sit above it. */
  fit() {
    if (!this.rendered) return;
    const beside = /** @type {{element?: HTMLElement}} */ (/** @type {unknown} */ (ui.sidebar)).element?.offsetWidth ?? 0;
    this.element.style.setProperty("right", `${beside}px`);
    this.#place(Math.max(1, Math.floor((window.innerWidth - beside) / PANEL_ROOM)));
    for (const block of this.element.querySelectorAll("[data-block]")) squeeze(/** @type {HTMLElement} */ (block));
    const pages = /** @type {HTMLElement | null} */ (this.element.querySelector("[data-part-pages]"));
    liftInterface(screenUp() && this.#forward === null ? pages?.offsetHeight ?? 0 : null);
  }

  /**
   * Show the panels in view and hide the rest, with an arrow on each side where any are hidden.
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
      arrow.hidden = last === 0 || this.#forward !== null;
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
  static async #onClose(_event, target) {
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
  drawer ??= new JudgeScreen();
  void drawer.render({ force: true });
}

/** Draw what a pick changes: the bar's chips and the lines it marks. */
export function drawPicks() {
  drawTables();
  if (drawer?.rendered) void drawer.render();
}

/** Fit the drawer to the window again. */
export const fitScreen = () => drawer?.fit();
