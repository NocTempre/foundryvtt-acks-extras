// @ts-check
/**
 * Grouped tabs, for a sheet that can have eight or more: its groups stand in a
 * column down the side, and the tab row on top shows the open group's tabs
 * alone, or nothing where that group can only ever have one. A sheet names its groups in a
 * static `TAB_GROUPS`; its tabs, its panes and `changeTab` stay Foundry's. With a static
 * `TAB_PAGES` the open group's tabs stand under it in the column and the row on top goes,
 * until the column is folded to icons, by a press or because its rows are higher than the window;
 * a column without pages folds too where the letters are large for the screen;
 * a group marked `onTop` keeps its row there all the same.
 */
import { dressTabs } from "./compact-tabs.mjs";
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{id: string, icon: string, label: string, meaning?: "magic", onTop?: boolean, tabs: readonly string[]}} TabGroup `icon` is a Font Awesome glyph, `label` a language key, `meaning` one the style board has a colour for */

/** @typedef {import("./frame.mjs").SheetBase} AppBase */

/** The class of the column, and of the box that holds it beside the panes. */
const RAIL_CLASS = `${MODULE_ID}-tabrail`;
const HOST_CLASS = `${MODULE_ID}-tabhost`;

/** The class a window with grouped tabs has from its first frame, before its column is drawn. */
const GROUPED_CLASS = `${MODULE_ID}-tabgroups`;

/** The count a tab asks attention with; a group shows the sum of its tabs'. */
const PENDING_CLASS = `${MODULE_ID}-frame__tab-pending`;

/** The glyph a tab takes while its page says something is missing; its group shows it too. */
const MISSING = "fa-triangle-exclamation";
export const MISSING_ICON = `fa-solid ${MISSING}`;

/** The class of a tab row whose tabs draw no icon, so they stand in one line. */
const TIGHT_CLASS = `${MODULE_ID}-tabs-tight`;
const ICONS_CLASS = `${MODULE_ID}-tabs-icons`;

/** The button that folds a framed sheet to its card. */
const FOLD = '[data-action="fold"]';

/** @type {(root: HTMLElement) => HTMLElement[]} A sheet's own tabs, in their order. */
const tabsOf = (root) => [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('nav.tabs [data-action="tab"][data-group="primary"]'))];

/** @type {(tab: HTMLElement | undefined) => boolean} A tab with nothing to show yet, which its sheet marks `aria-disabled`. */
const isShut = (tab) => tab?.getAttribute("aria-disabled") === "true";

/** @type {(tab: HTMLElement) => string} */
const idOf = (tab) => tab.dataset["tab"] ?? "";

/** @type {(nav: Element) => void} Leave the icons off a row whose tabs would stand in two lines, or, where that is not enough, every name but the open one's. */
function fitRow(nav) {
  const wraps = () => {
    const tops = [...nav.querySelectorAll('[data-action="tab"]:not([hidden])')].map((tab) => tab.getBoundingClientRect().top);
    return tops.some((top) => top > (tops[0] ?? top) + 1);
  };
  nav.classList.remove(TIGHT_CLASS, ICONS_CLASS);
  if (wraps()) nav.classList.add(TIGHT_CLASS);
  if (wraps()) nav.classList.replace(TIGHT_CLASS, ICONS_CLASS);
}

/** A screen lower than this many root letters shows a page too little of its height, so the page needs the column's width. */
const LOW_SCREEN = 32;

/** @type {(rail: Element, paged: boolean) => boolean} Is the column higher than the window, or are the letters large for the screen? Marked, so that a column folded for it keeps the window's least width. Folding a column of pages brings their row back, so only its own height folds that one. */
function isCrowded(rail, paged) {
  rail.classList.remove("is-crowded");
  const { documentElement: { clientHeight }, defaultView } = rail.ownerDocument;
  const letters = Number.parseFloat(defaultView?.getComputedStyle(rail.ownerDocument.documentElement).fontSize ?? "");
  const low = !paged && clientHeight < LOW_SCREEN * letters;
  return (low || rail.scrollHeight > rail.clientHeight + 1) && rail.classList.toggle("is-crowded", true);
}

/** @type {(rail: Element | null) => string} The group's or the page's button that holds the keyboard, as a selector. */
function heldButton(rail) {
  const { tabGroup = "", tab = "" } = /** @type {HTMLElement | null | undefined} */ (rail?.querySelector(":focus"))?.dataset ?? {};
  if (tabGroup) return `[data-tab-group="${tabGroup}"]`;
  return tab && `[data-tab="${tab}"]`;
}

/**
 * The nearest box that holds both the tab row and the panes.
 * @param {HTMLElement} root
 * @param {HTMLElement} nav
 * @returns {HTMLElement | null}
 */
function hostOf(root, nav) {
  const pane = root.querySelector('.tab[data-group="primary"][data-tab]:not(nav *)');
  let host = pane && nav.parentElement;
  while (host && !host.contains(pane)) host = host.parentElement;
  return host;
}

/**
 * The sheet's groups with the tabs this viewer has, a group with none dropped.
 * A tab no group names joins the first, so none is ever out of reach.
 * @param {readonly TabGroup[]} groups
 * @param {readonly string[]} present the ids of the tabs drawn, in their order
 * @returns {TabGroup[]}
 */
export function groupTabs(groups, present) {
  const named = new Set(groups.flatMap((group) => group.tabs));
  const stray = present.filter((id) => !named.has(id));
  return groups
    .map((group, index) => ({ ...group, tabs: [...group.tabs.filter((id) => present.includes(id)), ...(index === 0 ? stray : [])] }))
    .filter((group) => group.tabs.length > 0);
}

/**
 * A Font Awesome glyph that no reader speaks and no press lands on.
 * @param {Document} doc
 * @param {string} name
 * @returns {HTMLElement}
 */
function glyph(doc, name) {
  const icon = doc.createElement("i");
  icon.className = `fa-solid ${name}`;
  icon.setAttribute("inert", "");
  return icon;
}

/**
 * One group's button.
 * @param {Document} doc
 * @param {TabGroup} group
 * @param {number} pending
 * @param {boolean} missing does one of its tabs say that something is missing?
 * @returns {HTMLButtonElement}
 */
function groupButton(doc, group, pending, missing) {
  const button = doc.createElement("button");
  const name = doc.createElement("span");
  const label = game.i18n.localize(group.label);
  button.type = "button";
  button.className = `${RAIL_CLASS}__group`;
  Object.assign(button.dataset, { action: "openTabGroup", tabGroup: group.id, tabs: group.tabs.join(" "), keyboardFocus: "true", tooltipText: label });
  button.setAttribute("aria-label", pending ? `${label} (${pending})` : label);
  name.textContent = label;
  button.append(glyph(doc, group.icon), name);
  if (group.meaning) button.dataset["means"] = group.meaning;
  if (pending) {
    const count = doc.createElement("span");
    count.className = `${PENDING_CLASS} acks-nums`;
    count.textContent = String(pending);
    button.append(count);
  }
  if (missing) {
    const says = game.i18n.format("ACKS-LIB.tabGroup.missing", { name: label });
    const mark = glyph(doc, MISSING);
    mark.dataset["means"] = "careful";
    button.append(mark);
    button.dataset["tooltipText"] = says;
    button.setAttribute("aria-label", says);
  }
  return button;
}

/**
 * One tab of an open group, as a page under the group's button.
 * @param {HTMLElement} tab
 * @returns {HTMLButtonElement}
 */
function pageButton(tab) {
  const button = tab.ownerDocument.createElement("button");
  button.type = "button";
  button.className = `${RAIL_CLASS}__group ${RAIL_CLASS}__page`;
  Object.assign(button.dataset, { action: "tab", group: "primary", tab: idOf(tab), keyboardFocus: "true" });
  button.disabled = isShut(tab);
  button.append(...[...tab.childNodes].map((node) => node.cloneNode(true)));
  return button;
}

/**
 * The pages of one group, shown while it is the open one.
 * @param {Document} doc
 * @param {TabGroup} group
 * @param {readonly HTMLElement[]} tabs
 * @returns {HTMLElement}
 */
function pagesOf(doc, group, tabs) {
  const pages = doc.createElement("div");
  pages.className = `${RAIL_CLASS}__pages`;
  pages.dataset["pagesOf"] = group.id;
  pages.setAttribute("role", "group");
  pages.setAttribute("aria-label", game.i18n.localize(group.label));
  pages.append(...group.tabs.flatMap((id) => tabs.filter((tab) => idOf(tab) === id)).map(pageButton));
  return pages;
}

/**
 * The whole column.
 * @param {Document} doc
 * @param {readonly TabGroup[]} groups
 * @param {readonly HTMLElement[]} tabs
 * @param {Element | null | undefined} card the button that folds a framed sheet to its card, which stands in the tab row otherwise
 * @param {boolean} paged do a group's tabs stand under it?
 * @returns {HTMLElement}
 */
function railOf(doc, groups, tabs, card, paged) {
  const rail = doc.createElement("nav");
  const head = doc.createElement("div");
  const fold = doc.createElement("button");
  rail.className = RAIL_CLASS;
  rail.setAttribute("aria-label", game.i18n.localize("ACKS-LIB.tabGroup.rail"));
  head.className = `${RAIL_CLASS}__head`;
  fold.type = "button";
  fold.className = `${RAIL_CLASS}__fold ${MODULE_ID}-ctl`;
  Object.assign(fold.dataset, { action: "foldTabGroups", keyboardFocus: "true" });
  fold.append(glyph(doc, "fa-angles-left"));
  head.append(...(card ? [card] : []), fold);
  const pendingOf = (/** @type {string} */ id) => Number(tabs.find((tab) => idOf(tab) === id)?.querySelector(`.${PENDING_CLASS}`)?.textContent) || 0;
  const missingIn = (/** @type {string} */ id) => Boolean(tabs.find((tab) => idOf(tab) === id)?.querySelector(`.${MISSING}`));
  const shut = (/** @type {TabGroup} */ group) => group.tabs.every((id) => isShut(tabs.find((tab) => idOf(tab) === id)));
  rail.append(head, ...groups.flatMap((group) => [
    Object.assign(groupButton(doc, group, group.tabs.reduce((sum, id) => sum + pendingOf(id), 0), group.tabs.some(missingIn)), { disabled: shut(group) }),
    ...(paged && !group.onTop && group.tabs.length > 1 ? [pagesOf(doc, group, tabs)] : []),
  ]));
  return rail;
}

/**
 * Show the pages of the group that holds the open tab, and mark that page.
 * @param {Element} rail
 * @param {string} open
 */
function showPages(rail, open) {
  for (const pages of /** @type {NodeListOf<HTMLElement>} */ (rail.querySelectorAll("[data-pages-of]"))) {
    const buttons = /** @type {HTMLElement[]} */ ([...pages.children]);
    pages.hidden = buttons.every((button) => idOf(button) !== open);
    for (const button of buttons) {
      const on = idOf(button) === open;
      button.classList.toggle("active", on);
      button.setAttribute("aria-pressed", String(on));
    }
  }
}

/**
 * Grouped tabs over a sheet whose class names its `TAB_GROUPS`.
 * @template {AppBase} TBase
 * @param {TBase} Base
 */
export function TabGroupsMixin(Base) {
  return class GroupedTabsSheet extends Base {
    static DEFAULT_OPTIONS = { classes: [GROUPED_CLASS], actions: { openTabGroup: GroupedTabsSheet._onOpenTabGroup, foldTabGroups: GroupedTabsSheet._onFoldTabGroups } };

    /** @type {readonly TabGroup[]} */
    static TAB_GROUPS = [];

    /** Do the open group's tabs stand under it in the column, in place of the row on top? */
    static TAB_PAGES = false;

    /**
     * The groups this window draws; one whose groups follow its document overrides it.
     * @returns {readonly TabGroup[]}
     */
    _tabGroups() {
      return /** @type {typeof GroupedTabsSheet} */ (this.constructor).TAB_GROUPS;
    }

    /** @type {Map<string, string>} The tab last open in each group. */
    #last = new Map();

    /** @type {boolean | null} Did a press fold the column to icons, or open it? Null until one does. */
    #folded = null;

    /** @type {ResizeObserver | null} Fits the row drawn last as its window changes width. */
    #fitter = null;

    /**
     * Open the group's last page, or its first where that one is shut now.
     * @this {GroupedTabsSheet}
     * @param {Event} _event
     * @param {HTMLElement} target
     */
    static _onOpenTabGroup(_event, target) {
      const tabs = (target.dataset["tabs"] ?? "").split(" ");
      const last = this.#last.get(target.dataset["tabGroup"] ?? "");
      const shut = new Set(tabsOf(this.element).filter(isShut).map(idOf));
      const open = tabs.filter((id) => !shut.has(id));
      const next = last && open.includes(last) ? last : open[0];
      if (next) this.changeTab(next, "primary");
    }

    /** @this {GroupedTabsSheet} */
    static _onFoldTabGroups() {
      this.#folded = !this.element.querySelector(`.${RAIL_CLASS}`)?.classList.contains("is-narrow");
      this.#showGroup();
    }

    /**
     * @override
     * @param {string} tab
     * @param {string} group
     * @param {object} [options]
     */
    changeTab(tab, group, options) {
      super.changeTab(tab, group, options);
      if (group === "primary") this.#showGroup();
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderContext} context
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    async _onRender(context, options) {
      await super._onRender(context, options);
      this.#drawRail();
    }

    /**
     * @override
     * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
     */
    _onClose(options) {
      super._onClose(options);
      this.#fitter?.disconnect();
    }

    /** Draw the column beside the panes, anew on each render because a part's redraw replaces the tabs it reads. */
    #drawRail() {
      const root = this.element;
      const old = root.querySelector(`.${RAIL_CLASS}`);
      const held = heldButton(old);
      old?.remove();
      this.#fitter?.disconnect();
      // A page's button copies its tab, so the tab has its icon first; the window's own render hook comes after this.
      dressTabs(this, root);
      const tabs = tabsOf(root);
      const nav = tabs[0]?.closest("nav");
      const host = nav && hostOf(root, nav);
      for (const box of root.querySelectorAll(`.${HOST_CLASS}`)) if (!host?.isSameNode(box)) box.classList.remove(HOST_CLASS);
      const strip = host && [...host.children].find((child) => child.contains(nav));
      if (!strip) return;
      const groups = groupTabs(this._tabGroups(), tabs.map(idOf));
      const rail = railOf(root.ownerDocument, groups, tabs, nav.querySelector(FOLD) ?? old?.querySelector(FOLD), /** @type {typeof GroupedTabsSheet} */ (this.constructor).TAB_PAGES);
      strip.before(rail);
      host.classList.add(HOST_CLASS);
      host.style.setProperty("grid-template-rows", `${"auto ".repeat([...host.children].indexOf(rail))}[tabs] auto [page] minmax(var(--acks-extras-rail-page), 1fr) [end]`);
      for (const child of host.children) child.classList.toggle(`${HOST_CLASS}__strip`, child === strip);
      this.#showGroup();
      this.#fitter = new ResizeObserver(() => {
        this.#showGroup();
      });
      this.#fitter.observe(host);
      if (held) /** @type {HTMLElement | null} */ (rail.querySelector(held))?.focus();
    }

    /**
     * Does the group of this tab keep its row on top?
     * @param {string} open
     */
    #keepsRow(open) {
      return this._tabGroups().some(({ onTop = false, tabs }) => onTop && tabs.includes(open));
    }

    /** Mark the open tab's group, and show that group's tabs alone. */
    #showGroup() {
      const root = this.element;
      const rail = root.querySelector(`.${RAIL_CLASS}`);
      if (!rail) return;
      const open = this.tabGroups["primary"] ?? "";
      /** @type {string[]} */
      let mates = [];
      let most = 0;
      /** @type {NodeListOf<HTMLElement>} */
      const buttons = rail.querySelectorAll("[data-tab-group]");
      for (const button of buttons) {
        const tabs = (button.dataset["tabs"] ?? "").split(" ");
        const on = tabs.includes(open);
        button.setAttribute("aria-pressed", String(on));
        if (!on) continue;
        mates = tabs;
        // A group that can have more keeps its row over a lone tab, so the page never shifts.
        const named = this._tabGroups().find((group) => group.id === button.dataset["tabGroup"]);
        most = Math.max(tabs.length, named?.tabs.length ?? 0);
        this.#last.set(button.dataset["tabGroup"] ?? "", open);
      }
      showPages(rail, open);
      const paged = /** @type {typeof GroupedTabsSheet} */ (this.constructor).TAB_PAGES;
      const row = tabsOf(root);
      const showRow = (/** @type {boolean} */ narrow) => {
        rail.classList.toggle("is-narrow", narrow);
        for (const tab of row) tab.hidden = (paged && !narrow && !this.#keepsRow(open)) || most < 2 || !mates.includes(idOf(tab));
      };
      showRow(this.#folded ?? false);
      if (this.#folded === null && isCrowded(rail, paged)) showRow(true);
      const nav = row[0]?.closest("nav");
      if (nav) fitRow(nav);
      const fold = rail.querySelector(`.${RAIL_CLASS}__fold`);
      const says = game.i18n.localize(rail.classList.contains("is-narrow") ? "ACKS-LIB.tabGroup.widen" : "ACKS-LIB.tabGroup.narrow");
      fold?.setAttribute("aria-label", says);
      fold?.setAttribute("data-tooltip-text", says);
    }
  };
}
