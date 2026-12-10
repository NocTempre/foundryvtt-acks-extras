/**
 * Keyboard reach for Foundry's tab bar. Core's `generic/tab-navigation.hbs`
 * draws each tab as `<a data-action="tab" data-group data-tab>` with no `href`
 * and no `tabindex`, and such an anchor takes no focus, so a keyboard user can
 * never switch tabs. `keyboardTabs` puts each one in the tab order, names it
 * from its text as a button, and turns Enter and Space into the click that
 * core's click handler routes to its `tab` action. It also marks each tab
 * keyboard-focused (`data-keyboard-focus`), as core treats a form's button, so
 * core's `KeyboardManager` runs no keybinding from it: Space does not pause
 * the game, and Tab moves focus rather than cycling the canvas's tokens. A
 * tab that is already a `<button>`, or that carries a `tabindex`, is left as
 * it is, which also makes a second call over the same root add nothing.
 *
 * A window's part is redrawn whole on each render, so the call belongs in
 * `_onRender`. Foundry-free: it reads no global and tells nodes by the
 * methods it calls, never by `instanceof`.
 */

/**
 * Make every tab of a tab bar under `root` reachable and pressable from the
 * keyboard. Answers with nothing done for a `root` that is not an element.
 *
 * @param {Element|null|undefined} root  The window's element (or any ancestor of its `nav.tabs`).
 */
export function keyboardTabs(root) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  for (const tab of root.querySelectorAll('nav.tabs [data-action="tab"]')) {
    if (String(tab.tagName).toLowerCase() === "button" || tab.hasAttribute("tabindex")) continue;
    tab.tabIndex = 0;
    tab.setAttribute("role", "button");
    tab.setAttribute("data-keyboard-focus", "true");
    tab.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.currentTarget.click();
    });
  }
}
