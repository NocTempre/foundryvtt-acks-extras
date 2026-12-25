// @ts-check
/* global foundry */
/**
 * One table of the screen popped out: a window of its own at reading size, which
 * works as the table on the page does. Each table has one window at most.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { atTypeScale } from "../lib/util.mjs";
import { loadArt } from "../lib/scene-art.mjs";
import { blockOf, pageOf } from "./blocks.mjs";
import { blockView, standBlocks } from "./page-view.mjs";
import { loadLines } from "./pages.mjs";
import { blockLabel } from "./rolls.mjs";
import { drawnFrom, hearTables } from "./table-press.mjs";

/** @typedef {import("./blocks.mjs").Block} Block */

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const T = `modules/${MODULE_ID}/templates/judge-screen`;

/** How much wider than its printed width a table opens, and the least and most it opens at, in pixels. */
const WIDER = 1.8;
const LEAST = 360;
const MOST = 1100;

/**
 * @param {string} id
 * @returns {string}
 */
const windowId = (id) => `acks-extras-judge-screen-${id}`;

/** A table's window. */
class TableWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  /** @override */
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks", "acks2", "acks-extras", "acks-extras-scroll", "acks-extras-judge-screen-table"],
    window: { icon: "fa-solid fa-magnifying-glass-plus", resizable: true },
  };

  /** @override */
  static PARTS = {
    table: { template: `${T}/table.hbs`, templates: [`${T}/block.hbs`, `${T}/row.hbs`] },
  };

  /** @type {Block} */
  #block;

  /** @param {Block} block */
  constructor(block) {
    const width = Math.min(MOST, Math.max(LEAST, Number(block.box[2]) * WIDER));
    super({ id: windowId(block.id), window: { title: blockLabel(block) }, position: { width: atTypeScale(width) } });
    this.#block = block;
  }

  /**
   * @override
   * @returns {Promise<never>}
   */
  async _prepareContext() {
    await Promise.all([loadArt(), loadLines([pageOf(this.#block)])]);
    return /** @type {never} */ ({ block: blockView(this.#block, drawnFrom()) });
  }

  /**
   * @override
   * @param {object} context
   * @param {object} options
   */
  async _onRender(context, options) {
    await super._onRender(/** @type {never} */ (context), /** @type {never} */ (options));
    standBlocks(this.element);
  }

  /**
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    hearTables(element);
  }
}

/** @returns {TableWindow[]} */
const openTables = () => [...foundry.applications.instances.values()].filter((app) => app instanceof TableWindow);

/**
 * Pop a table out, or raise its window.
 * @param {string} id
 */
export function openTable(id) {
  const block = blockOf(id);
  if (!block) return;
  const open = openTables().find((app) => app.id === windowId(id));
  if (open) open.bringToFront();
  else void new TableWindow(block).render({ force: true });
}

/** Draw the open tables again. */
export function drawTables() {
  for (const app of openTables()) void app.render();
}
