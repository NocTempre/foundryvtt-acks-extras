// @ts-check
/**
 * Open a window at one of its tabs. A window that waits on rules tables first
 * draws an outline with no tabs (`rules/rules-mixin.mjs`), and Foundry throws on
 * a turn to a tab that is not drawn, so the turn waits for the window's own parts.
 */

/**
 * @typedef {object} TabbedWindow
 * @property {HTMLElement} element
 * @property {(options: object) => Promise<unknown>} render
 * @property {(tab: string, group: string, options?: object) => void} [changeTab]
 * @property {() => Promise<boolean>} [rulesDrawn] what `RulesMixin` adds
 */

/**
 * @param {TabbedWindow} app
 * @param {string} [tab] a primary tab, none to leave the window at the one it is on
 * @returns {Promise<"open" | "missing" | "closed">} `missing` where the open window has no such tab for this seat, `closed` where it closed while it waited
 */
export async function openAtTab(app, tab = "") {
  await app.render({ force: true });
  if (await app.rulesDrawn?.() === false) return "closed";
  if (!tab) return "open";
  if (!app.element.querySelector(`.tabs [data-group="primary"][data-tab="${tab}"]`)) return "missing";
  app.changeTab?.(tab, "primary", { force: true });
  return "open";
}
