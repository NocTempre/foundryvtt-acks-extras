// @ts-check
/* global foundry, game */
/**
 * The sheet frame: the one vocabulary every actor sheet of this module draws
 * with — a title band in the window header, an art row of rail cells around
 * the portrait, a tab strip with a fold, and a folded card of pins — stated
 * once here and in `styles/lib-frame.css`, `templates/lib/frame/` and
 * `frame-model.mjs`. The character sheet is its first consumer; the Full
 * Monster sheet, the Follower Card and the roster draw with the same classes.
 *
 * `FrameMixin` is the Foundry half: the fold (a user flag, the window resized
 * to the card), the band moved into the header, the view-only actions kept
 * live on a read-only seat, the menu under a rail cell (`openFrameMenu`, which the Follower Card also calls), and the pins on the
 * document's sheet flag. A consumer sets `classes`, `position` and
 * `window.contentClasses` whole, lists its own view-only actions in a static
 * `VIEW_ACTIONS`, its two canvas widths in `FRAME_WIDTHS`, and runs its own
 * render steps after `super._onRender`. The decisions on plain data are
 * `frame-model.mjs`.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { atTypeScale } from "./util.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { moveBandIntoHeader } from "./header-band.mjs";
import { PressFocus } from "./press-focus.mjs";
import { FOLD_FLAG, SHEET_FLAG, sheetFlag, togglePin } from "./frame-model.mjs";

export { FOLD_FLAG, SHEET_FLAG, sheetFlag };

// eslint-disable-next-line jsdoc/reject-any-type -- TypeScript requires a mixin's base constructor to take `any[]` (TS2545)
/** @typedef {new (...args: any[]) => InstanceType<foundry.applications.api.HandlebarsApplicationMixin.Mix<typeof foundry.applications.api.DocumentSheetV2>>} SheetBase  A HandlebarsApplicationMixin over a DocumentSheetV2. */

/** @typedef {{el: HTMLElement, action: string | undefined, close: () => void, focus: number}} OpenMenu the menu open under a rail cell */

/** The frame's root class: the stylesheet's every selector hangs off it or its `__` members. */
export const FRAME_CLASS = "acks-extras-frame";

/** The lang root of the frame's own strings (fold, pin, roll, post); a sheet binds `makeLoc` to it beside its own root. */
export const FRAME_LANG_PREFIX = `${LANG_PREFIX}.frame`;

/** The frame's partials, preloaded by the lib at init; `rails.hbs` includes `cell.hbs` by path. */
export const FRAME_TEMPLATES = Object.freeze(
  ["band", "cell", "rails", "folded", "tabs"].map((n) => `modules/${MODULE_ID}/templates/lib/frame/${n}.hbs`),
);

/**
 * Actions that only LOOK — the fold and a tab change — and so stay live on a
 * sheet the viewer cannot edit. A consumer's `VIEW_ACTIONS` adds its own.
 */
export const FRAME_VIEW_ACTIONS = Object.freeze(["fold", "goTab", "tab"]);

/** The canvas widths a frame opens at and folds to, before the type-size ratio. */
export const FRAME_WIDTHS = Object.freeze({ open: 900, folded: 400 });

/** @typedef {{folded: boolean, setFold: (next: boolean) => Promise<void>, element: HTMLElement, changeTab: (tab: string, group: string) => void}} FrameHost the sheet a frame action is bound to */

/**
 * The frame's own actions, bound with `this` as the sheet; the mixin's
 * DEFAULT_OPTIONS merges them into a consumer's `actions`.
 */
export const FRAME_ACTIONS = Object.freeze({
  /**
   * Fold or unfold, for the viewing user.
   * @this {FrameHost}
   * @returns {Promise<void>}
   */
  async fold() {
    await this.setFold(!this.folded);
  },
  /**
   * Go to the tab the control names, on an open sheet that has it.
   * @this {FrameHost}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  goTab(event, target) {
    const { tab, group = "primary" } = target.dataset;
    if (this.folded || !tab) return;
    if (this.element.querySelector(`.tabs [data-group="${group}"][data-tab="${tab}"]`)) this.changeTab(tab, group);
  },
});

/** @typedef {{label: string, icon?: string, img?: string, value?: string | number | null, on?: boolean, disabled?: boolean, tip?: string} & Record<string, unknown>} FrameMenuItem one row of a frame menu; any other key rides along for the pick */

/** @typedef {{placement?: "rail"|"under", host?: HTMLElement | null, onClose?: (() => void) | null}} FrameMenuOptions */

/**
 * An element node, whichever window's document built it.
 * @param {Node | null | undefined} node
 * @returns {node is HTMLElement}
 */
const isElement = (node) => node?.nodeType === 1;

/**
 * One row of a frame menu as markup.
 * @param {FrameMenuItem} it
 * @param {number} i
 * @returns {string}
 */
function menuItemHtml(it, i) {
  let glyph = "";
  if (it.icon) glyph = `<i class="${it.icon}" inert></i>`;
  else if (it.img) glyph = `<img src="${it.img}" alt="" inert>`;
  const tip = it.tip ? ` data-tooltip-text="${foundry.utils.escapeHTML(it.tip)}"` : "";
  const value = it.value != null ? `<b>${foundry.utils.escapeHTML(String(it.value))}</b>` : "";
  return `<button type="button" class="${FRAME_CLASS}__menu-item${it.on ? " is-on" : ""}" data-menu-index="${i}"${it.disabled ? " disabled" : ""}${tip}>${glyph}<span>${foundry.utils.escapeHTML(it.label)}</span>${value}</button>`;
}

/**
 * The capture-phase click listener that notes each press on `root` in `press`.
 * @param {PressFocus} press
 * @param {HTMLElement} root
 * @returns {(event: Event) => void}
 */
const pressNoter = (press, root) => (event) => {
  press.note(/** @type {Node} */ (event.target), root);
};

/**
 * Re-enable the buttons a read-only seat keeps live, which DocumentSheetV2 disabled with the rest.
 * @param {HTMLElement} root
 * @param {Set<string>} live the `data-action` names that stay live
 */
function enableViewActions(root, live) {
  /** @type {NodeListOf<HTMLButtonElement>} */
  const buttons = root.querySelectorAll("button[data-action]");
  for (const button of buttons) {
    if (live.has(button.dataset["action"] ?? "")) button.disabled = false;
  }
}

/**
 * Run the action a menu's cell names again, with the cell as its target, when the cell is still there and enabled.
 * @param {{element: HTMLElement, options: {actions: Record<string, unknown>}}} sheet
 * @param {string | undefined} action
 */
function runMenuAction(sheet, action) {
  const anchor = sheet.element.querySelector(`[data-action="${action}"]:not(:disabled)`);
  const bound = action === undefined ? undefined : sheet.options.actions[action];
  const handler = bound && typeof bound === "object" && "handler" in bound ? bound.handler : bound;
  if (anchor && typeof handler === "function") handler.call(sheet, null, anchor);
}

/**
 * Run render steps one by one; a step that throws is logged and the rest still run.
 * @param {string} sheetName
 * @param {[string, () => void][]} steps
 */
function runSteps(sheetName, steps) {
  for (const [what, step] of steps) {
    try {
      step();
    } catch (err) {
      console.error(`${MODULE_ID} | ${sheetName}: ${what} failed`, err);
    }
  }
}

/** @returns {{deactivate?: () => void} | null | undefined} the tooltip manager, which a bare runtime does not have */
const tooltipOf = () => (typeof game === "undefined" ? null : game.tooltip);

/** @typedef {{id: string | null, getFlag: (scope: string, key: string) => unknown, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>}} FlagDocument a sheet's document as the frame reads and writes its flags */

/**
 * The sheet's document as the frame reads and writes its flags.
 * @param {{document: unknown}} sheet
 * @returns {FlagDocument}
 */
const flagDocOf = (sheet) => /** @type {FlagDocument} */ (sheet.document);

/**
 * Open a small menu from an anchor: one row per item, the current one marked;
 * a click on a row closes the menu and picks, a press anywhere else closes it.
 * Built by the anchor's own document, so a sheet in a detached window gets a
 * menu of that window's. The caller keeps the one menu open at a time.
 *
 * Placement `"rail"` (the default) hangs the menu from the anchor's rail, level
 * with the anchor. Placement `"under"` appends it to `host`, an element the
 * window root clips, and sets it under the anchor from the two bounding rects,
 * clamped inside the host: for an anchor no rail holds, such as a chip in the
 * window header, whose own box clips what overflows it.
 *
 * @param {HTMLElement} anchor the control the menu opens from
 * @param {FrameMenuItem[]} items `tip` is a tooltip assembled at render, written as text
 * @param {(item: FrameMenuItem, event: Event) => unknown} onPick called with the item picked and the click that picked it
 * @param {FrameMenuOptions} [opts] `host` is required by `"under"`; `onClose` runs once, whichever way the menu closes
 * @returns {{el: HTMLElement, close: () => void}} the menu's element and its closer
 */
export function openFrameMenu(anchor, items, onPick, { placement = "rail", host = null, onClose = null } = {}) {
  const doc = anchor.ownerDocument;
  const menu = doc.createElement("div");
  menu.className = `${FRAME_CLASS}__menu${placement === "under" ? ` ${FRAME_CLASS}__menu--under` : ""}`;
  menu.innerHTML = items.map(menuItemHtml).join("");
  if (placement === "under" && host) {
    host.append(menu);
    const a = anchor.getBoundingClientRect();
    const h = host.getBoundingClientRect();
    const top = a.bottom - h.top - host.clientTop;
    menu.style.top = `${top}px`;
    menu.style.maxHeight = `${Math.max(host.clientHeight - top, 0)}px`;
    menu.style.left = `${Math.max(0, Math.min(a.left - h.left - host.clientLeft, host.clientWidth - menu.offsetWidth))}px`;
  } else {
    const rail = anchor.closest(`.${FRAME_CLASS}__rail`) ?? anchor.parentElement;
    if (isElement(rail)) {
      rail.style.position = "relative";
      menu.style.top = `${anchor.offsetTop}px`;
      rail.append(menu);
    }
  }
  // The anchor's own tooltip, shown or still pending, would lie over the menu it opened; it comes back on the next hover.
  tooltipOf()?.deactivate?.();
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    menu.remove();
    doc.removeEventListener("pointerdown", onOutside, true);
    onClose?.();
  };
  /** @param {Event} ev */
  const onOutside = (ev) => {
    if (!menu.contains(/** @type {Node | null} */ (ev.target))) close();
  };
  setTimeout(() => {
    if (!closed) doc.addEventListener("pointerdown", onOutside, true);
  }, 0);
  menu.addEventListener("click", (ev) => {
    const target = /** @type {Node | null} */ (ev.target);
    const btn = isElement(target) ? target.closest("[data-menu-index]") : null;
    const item = items[Number(btn?.getAttribute("data-menu-index"))];
    if (!btn || !item) return;
    ev.preventDefault();
    ev.stopPropagation();
    close();
    Promise.resolve(onPick(item, ev)).catch((/** @type {unknown} */ err) => {
      console.error(`${MODULE_ID} | menu pick failed`, err);
    });
  });
  return { el: menu, close };
}

/**
 * The frame over a document sheet. `Base` is a HandlebarsApplicationMixin
 * over a DocumentSheetV2; the frame reads `this.document` and nothing of the
 * document's type.
 * @template {SheetBase} TBase
 * @param {TBase} Base
 */
export function FrameMixin(Base) {
  return class FrameSheet extends Base {
    static DEFAULT_OPTIONS = { actions: { ...FRAME_ACTIONS } };

    /** The actions a read-only seat keeps; a consumer lists its own beside the frame's. */
    static VIEW_ACTIONS = new Set(FRAME_VIEW_ACTIONS);

    /** The widths this sheet opens at and folds to; a consumer states its own canvas figures. */
    static FRAME_WIDTHS = FRAME_WIDTHS;

    /**
     * Open at the canvas width for the seat's type size. `DEFAULT_OPTIONS` is
     * evaluated before settings exist, so the scale is applied here at
     * construction instead; core clamps the result to the viewport.
     * @override
     * @param {foundry.applications.api.DocumentSheetV2.DefaultOptions} options
     */
    _initializeApplicationOptions(options) {
      const opts = super._initializeApplicationOptions(options);
      const { width } = opts.position;
      if (typeof width === "number" && width) opts.position.width = atTypeScale(width);
      return opts;
    }

    /**
     * Is this sheet folded for the viewing user?
     * @returns {boolean}
     */
    get folded() {
      const folds = game.user.getFlag(MODULE_ID, FOLD_FLAG);
      return isRecord(folds) && Boolean(folds[String(flagDocOf(this).id)]);
    }

    /**
     * Fold or unfold and re-render. The flag is written as an explicit true
     * or false per document: `setFlag` MERGES an object, so a key deleted
     * from a copy would survive the write.
     * @param {boolean} next
     */
    async setFold(next) {
      await game.user.setFlag(MODULE_ID, FOLD_FLAG, { [String(flagDocOf(this).id)]: next });
      void this.render();
    }

    /** @type {boolean | null} The fold state the window was last sized for. */
    #foldedWas = null;

    /**
     * Size the window to its state: the card narrows, the open sheet widens
     * back. Done after render, once the root carries `is-folded`, because the
     * open sheet's minimum width would otherwise clamp the card's.
     * @param {boolean} folded
     */
    _sizeForFold(folded) {
      if (this.#foldedWas === folded) return;
      this.#foldedWas = folded;
      const widths = /** @type {typeof FrameSheet} */ (this.constructor).FRAME_WIDTHS;
      this.setPosition({ width: atTypeScale(folded ? widths.folded : widths.open), height: "auto" });
    }

    /**
     * The frame's render pass: the fold on the root and the window's size,
     * the view-only actions re-enabled where DocumentSheetV2 disabled every
     * control, then the band into the header. A consumer's own steps follow
     * its `super._onRender`, through `_renderSteps`.
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderContext & {folded?: boolean}} context
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    async _onRender(context, options) {
      await super._onRender(context, options);
      const folded = context.folded ?? this.folded;
      this.element.classList.toggle("is-folded", folded);
      this._sizeForFold(folded);
      if (!this.isEditable) enableViewActions(this.element, /** @type {typeof FrameSheet} */ (this.constructor).VIEW_ACTIONS);
      this._renderSteps([
        [
          "band",
          () => {
            moveBandIntoHeader(this.element);
          },
        ],
      ]);
    }

    /** The press whose render is pending: where keyboard focus returns once the part's HTML is replaced. */
    #press = new PressFocus();

    /**
     * Note every `[data-action]` press as it lands, in the capture phase so
     * it runs ahead of the action's own handler. The root persists across
     * renders; only its parts' HTML is replaced.
     * @override
     */
    _attachFrameListeners() {
      super._attachFrameListeners();
      this.element.addEventListener("click", pressNoter(this.#press, this.element), { capture: true });
    }

    /**
     * After every hook has run: focus back on the control a press re-rendered (`press-focus.mjs`).
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    async _postRender(context, options) {
      await super._postRender(context, options);
      this._renderSteps([
        ["keeping the menu", () => this.#keepMenu()],
        ["restoring focus", () => this.#press.restore(this.element)],
      ]);
    }

    /** @type {OpenMenu | null} The menu open under a rail cell: `focus` is its row that held focus. Null while none is open. */
    #menu = null;

    /**
     * Note which row of the open menu holds focus, before its part is replaced.
     * @override
     * @param {string} partId
     * @param {HTMLElement} newElement
     * @param {HTMLElement} priorElement
     * @param {foundry.applications.api.HandlebarsApplicationMixin.PartState} state
     */
    _preSyncPartState(partId, newElement, priorElement, state) {
      super._preSyncPartState(partId, newElement, priorElement, state);
      const menu = this.#menu;
      const active = menu?.el.ownerDocument.activeElement;
      if (menu && priorElement.contains(menu.el)) menu.focus = active ? [...menu.el.children].indexOf(active) : -1;
    }

    /**
     * Open again a menu the render took with its part; a cell now gone or disabled leaves it closed.
     * @returns {boolean} whether a menu was taken and the cell's action run again
     */
    #keepMenu() {
      const menu = this.#menu;
      if (!menu || menu.el.isConnected) return false;
      menu.close();
      runMenuAction(this, menu.action);
      const row = this.#menu?.el.children[menu.focus];
      if (isElement(row)) row.focus({ preventScroll: true });
      return true;
    }

    /**
     * A closed window keeps no menu to open again.
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    _onClose(options) {
      super._onClose(options);
      this.#menu?.close();
    }

    /**
     * Run render steps one by one; a step that throws is logged and the rest still run.
     * @param {[string, () => void][]} steps
     */
    _renderSteps(steps) {
      runSteps(this.constructor.name, steps);
    }

    /**
     * A small menu under a rail cell (`openFrameMenu`), the one open at a time.
     * A render runs the cell's action again to keep it open, so the action's
     * handler reads no event and writes nothing before a pick.
     * @param {HTMLElement} anchor the cell the menu hangs under, with its `data-action`
     * @param {FrameMenuItem[]} items as `openFrameMenu`
     * @param {(item: FrameMenuItem, event: Event) => unknown} onPick called with the item picked and the click that picked it
     * @param {FrameMenuOptions} [opts] as `openFrameMenu`: `"under"` with the window root as `host` for a chip in the band, which the header's box clips
     */
    _frameMenu(anchor, items, onPick, opts = {}) {
      this.#menu?.close();
      const handle = openFrameMenu(anchor, items, onPick, {
        ...opts,
        onClose: () => {
          if (this.#menu === open) this.#menu = null;
        },
      });
      const open = { el: handle.el, action: anchor.dataset["action"], close: handle.close, focus: -1 };
      this.#menu = open;
    }

    /**
     * Star or unstar one id on the document's sheet flag.
     * @param {string | null | undefined} id
     */
    async _togglePinId(id) {
      if (!id) return;
      const doc = flagDocOf(this);
      const flag = foundry.utils.deepClone(sheetFlag(doc));
      flag.pins = /** @type {string[]} */ (togglePin(flag.pins, id));
      await doc.setFlag(MODULE_ID, SHEET_FLAG, flag);
    }
  };
}
