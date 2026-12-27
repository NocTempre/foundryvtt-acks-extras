// @ts-check
/* global Hooks, foundry */
/**
 * A module's own group kept at the end of an item sheet's Powers page, on a
 * sheet the module does not own. It is rebuilt on every render of the sheet, so
 * a write by an editor, the importer or a macro shows the moment it lands, and
 * goes where `findItemSheetHost` finds a Details host and nowhere else.
 */
import { MODULE_ID } from "./constants.mjs";
import { findItemSheetHost, scrollerOf } from "./item-sheet-host.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { elementOf } from "./util.mjs";

/**
 * @typedef {object} ItemGroup
 * @property {string} cls  the class the template's root carries, and no other group's root: it finds the copy to replace
 * @property {string} template  the template's path
 * @property {readonly string[]} types  the item types whose sheets wear the group
 * @property {(item: Item.Stored) => Record<string, unknown> | null} model  what the template draws; null draws no group
 * @property {(group: HTMLElement, item: Item.Stored) => void} wire  binds the group's controls: the host sheet has no such actions
 */

/**
 * The sheet's stored item where its type wears the group, else null.
 * @param {object | null | undefined} app
 * @param {readonly string[]} types
 * @returns {Item.Stored | null}
 */
function itemOf(app, types) {
  const doc = isRecord(app) ? app["document"] : undefined;
  const fits = isRecord(doc) && doc["documentName"] === "Item" && types.includes(String(doc["type"])) && typeof doc["id"] === "string";
  return fits ? /** @type {Item.Stored} */ (/** @type {unknown} */ (doc)) : null;
}

/**
 * Register the render hooks that keep a group on every open sheet of its item
 * types. The group lengthens its scroller, so the offset is read before the
 * render and put back once the group is in again.
 * @param {ItemGroup} group
 */
export function installItemGroup({ cls, template, types, model, wire }) {
  /** @type {WeakMap<object, number>} Scroll offsets read before a render. */
  const pendingScroll = new WeakMap();
  /** @type {WeakMap<object, number>} The render each sheet last began: an older one that finishes late places nothing. */
  const renders = new WeakMap();

  /**
   * @param {object} app
   * @param {Element} root
   */
  async function place(app, root) {
    const item = itemOf(app, types);
    if (!item) return;
    const drawn = model(item);
    const stamp = (renders.get(app) ?? 0) + 1;
    renders.set(app, stamp);
    const html = drawn ? await foundry.applications.handlebars.renderTemplate(template, drawn) : "";
    if (renders.get(app) !== stamp || !root.isConnected) return;
    root.querySelector(`.${cls}`)?.remove();
    const host = html ? findItemSheetHost(root, { detailsOnly: true }) : null;
    if (!host) return;
    const built = /** @type {HTMLElement} */ (foundry.utils.parseHTML(html));
    wire(built, item);
    host.appendChild(built);
    const saved = pendingScroll.get(app);
    pendingScroll.delete(app);
    const scroller = scrollerOf(built, root);
    if (scroller && saved !== undefined && saved > scroller.scrollTop) scroller.scrollTop = saved;
  }

  Hooks.on("preRenderApplicationV2", (app) => {
    try {
      if (!itemOf(app, types)) return;
      const root = elementOf(app.element);
      const built = root?.querySelector(`.${cls}`);
      const scroller = root && built ? scrollerOf(built, root) : null;
      if (scroller) pendingScroll.set(app, scroller.scrollTop);
    } catch (error) {
      console.error(`${MODULE_ID} | ${cls}: scroll read failed`, error);
    }
  });
  Hooks.on("renderApplicationV2", (app, element) => {
    const root = elementOf(element);
    if (!root || !itemOf(app, types)) return;
    place(app, root).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | ${cls}: the group was not placed`, error);
    });
  });
}
