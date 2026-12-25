// @ts-check
/**
 * Grouped tabs, for a sheet that can have eight or more: its groups stand in a
 * column down the side, and the tab row on top shows the open group's tabs
 * alone, or nothing where that group can only ever have one. A sheet names its groups in a
 * static `TAB_GROUPS`; its tabs, its panes and `changeTab` stay Foundry's.
 */
import { MODULE_ID } from "./constants.mjs";

/** @typedef {{id: string, icon: string, label: string, tabs: readonly string[]}} TabGroup `icon` is a Font Awesome glyph, `label` a language key */

/** @typedef {import("./frame.mjs").SheetBase} AppBase */

/** The class of the column, and of the box that holds it beside the panes. */
const RAIL_CLASS = `${MODULE_ID}-tabrail`;
const HOST_CLASS = `${MODULE_ID}-tabhost`;

/** The class a window with grouped tabs has from its first frame, before its column is drawn. */
const GROUPED_CLASS = `${MODULE_ID}-tabgroups`;

/** The count a tab asks attention with; a group shows the sum of its tabs'. */
const PENDING_CLASS = `${MODULE_ID}-frame__tab-pending`;

/** The button that folds a framed sheet to its card. */
const FOLD = '[data-action="fold"]';

/** @type {(root: HTMLElement) => HTMLElement[]} A sheet's own tabs, in their order. */
const tabsOf = (root) => [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('nav.tabs [data-action="tab"][data-group="primary"]'))];

/** @type {(tab: HTMLElement) => string} */
const idOf = (tab) => tab.dataset["tab"] ?? "";

/** @type {(rail: Element | null) => string | undefined} The group whose button holds the keyboard. */
const heldGroup = (rail) => /** @type {HTMLElement | null | undefined} */ (rail?.querySelector(":focus"))?.dataset["tabGroup"];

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
 * @returns {HTMLButtonElement}
 */
function groupButton(doc, group, pending) {
  const button = doc.createElement("button");
  const name = doc.createElement("span");
  const label = game.i18n.localize(group.label);
  button.type = "button";
  button.className = `${RAIL_CLASS}__group`;
  Object.assign(button.dataset, { action: "openTabGroup", tabGroup: group.id, tabs: group.tabs.join(" "), keyboardFocus: "true", tooltipText: label });
  button.setAttribute("aria-label", pending ? `${label} (${pending})` : label);
  name.textContent = label;
  button.append(glyph(doc, group.icon), name);
  if (pending) {
    const count = doc.createElement("span");
    count.className = `${PENDING_CLASS} acks-nums`;
    count.textContent = String(pending);
    button.append(count);
  }
  return button;
}

/**
 * The whole column.
 * @param {Document} doc
 * @param {readonly TabGroup[]} groups
 * @param {readonly HTMLElement[]} tabs
 * @param {Element | null | undefined} card the button that folds a framed sheet to its card, which stands in the tab row otherwise
 * @returns {HTMLElement}
 */
function railOf(doc, groups, tabs, card) {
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
  rail.append(head, ...groups.map((group) => groupButton(doc, group, group.tabs.reduce((sum, id) => sum + pendingOf(id), 0))));
  return rail;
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

    /** @type {Map<string, string>} The tab last open in each group. */
    #last = new Map();

    /** Is the column drawn as icons alone? */
    #narrow = false;

    /**
     * @this {GroupedTabsSheet}
     * @param {Event} _event
     * @param {HTMLElement} target
     */
    static _onOpenTabGroup(_event, target) {
      const tabs = (target.dataset["tabs"] ?? "").split(" ");
      const last = this.#last.get(target.dataset["tabGroup"] ?? "");
      const next = last && tabs.includes(last) ? last : tabs[0];
      if (next) this.changeTab(next, "primary");
    }

    /** @this {GroupedTabsSheet} */
    static _onFoldTabGroups() {
      this.#narrow = !this.#narrow;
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

    /** Draw the column beside the panes, anew on each render because a part's redraw replaces the tabs it reads. */
    #drawRail() {
      const root = this.element;
      const old = root.querySelector(`.${RAIL_CLASS}`);
      const held = heldGroup(old);
      old?.remove();
      const tabs = tabsOf(root);
      const nav = tabs[0]?.closest("nav");
      const host = nav && hostOf(root, nav);
      for (const box of root.querySelectorAll(`.${HOST_CLASS}`)) if (!host?.isSameNode(box)) box.classList.remove(HOST_CLASS);
      const strip = host && [...host.children].find((child) => child.contains(nav));
      if (!strip) return;
      const groups = groupTabs(/** @type {typeof GroupedTabsSheet} */ (this.constructor).TAB_GROUPS, tabs.map(idOf));
      const rail = railOf(root.ownerDocument, groups, tabs, nav.querySelector(FOLD) ?? old?.querySelector(FOLD));
      strip.before(rail);
      host.classList.add(HOST_CLASS);
      host.style.setProperty("grid-template-rows", `${"auto ".repeat([...host.children].indexOf(rail))}[tabs] auto [page] minmax(var(--acks-extras-rail-page), 1fr) [end]`);
      for (const child of host.children) child.classList.toggle(`${HOST_CLASS}__strip`, child === strip);
      this.#showGroup();
      if (held) /** @type {HTMLElement | null} */ (rail.querySelector(`[data-tab-group="${held}"]`))?.focus();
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
        const named = /** @type {typeof GroupedTabsSheet} */ (this.constructor).TAB_GROUPS.find((group) => group.id === button.dataset["tabGroup"]);
        most = Math.max(tabs.length, named?.tabs.length ?? 0);
        this.#last.set(button.dataset["tabGroup"] ?? "", open);
      }
      for (const tab of tabsOf(root)) tab.hidden = most < 2 || !mates.includes(idOf(tab));
      rail.classList.toggle("is-narrow", this.#narrow);
      const fold = rail.querySelector(`.${RAIL_CLASS}__fold`);
      const says = game.i18n.localize(this.#narrow ? "ACKS-LIB.tabGroup.widen" : "ACKS-LIB.tabGroup.narrow");
      fold?.setAttribute("aria-label", says);
      fold?.setAttribute("data-tooltip-text", says);
    }
  };
}
