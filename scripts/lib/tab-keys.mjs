// @ts-check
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
 * A window's part is redrawn whole on each render, so the call belongs with
 * each: `keyboardWindow` makes it for every window of the module. Foundry-free:
 * it reads no global and tells nodes by the methods it calls, never by
 * `instanceof`.
 *
 * `keyboardButtons` is the same reach for a window that is not a `<form>`:
 * core's `KeyboardManager` takes a `<button>` as holding the keyboard only
 * inside a form, so Space on a button of any other window runs core's pause
 * keybinding, which cancels the press.
 */

/**
 * Make every tab of a tab bar under `root` reachable and pressable from the
 * keyboard. Answers with nothing done for a `root` that is not an element.
 *
 * @param {{querySelectorAll?: Element["querySelectorAll"]}|null|undefined} root  The window's element (or any ancestor of its `nav.tabs`).
 */
export function keyboardTabs(root) {
  if (!root || typeof root.querySelectorAll !== "function") return;
  /** @type {NodeListOf<HTMLElement>} */
  const tabs = root.querySelectorAll("nav.tabs [data-action=\"tab\"]");
  for (const tab of tabs) {
    if (tab.tagName.toLowerCase() === "button" || tab.hasAttribute("tabindex")) continue;
    tab.tabIndex = 0;
    tab.setAttribute("role", "button");
    tab.setAttribute("data-keyboard-focus", "true");
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      tab.click();
    });
  }
}

/**
 * The windows `keyboardButtons` already listens on, so a second call over one root adds no second listener.
 * @type {WeakSet<object>}
 */
const GUARDED_ROOTS = new WeakSet();

/**
 * Let every `<button>` of a window that is not a form take Space as a press.
 * Core's keyboard manager runs its keybindings from a button outside a form
 * (Space pauses the game and cancels the press), so each button is marked
 * `data-keyboard-focus` as it takes focus. One listener on the persistent
 * window root covers every redraw of its parts; a second call over the same
 * root adds nothing.
 *
 * @param {{addEventListener?: Element["addEventListener"]}|null|undefined} root  The window's element, which outlives its parts' redraws.
 */
export function keyboardButtons(root) {
  if (!root || typeof root.addEventListener !== "function" || GUARDED_ROOTS.has(root)) return;
  GUARDED_ROOTS.add(root);
  root.addEventListener("focusin", (event) => {
    const el = /** @type {Element | null} */ (event.target);
    if (el?.tagName.toLowerCase() !== "button" || el.hasAttribute("data-keyboard-focus")) return;
    el.setAttribute("data-keyboard-focus", "true");
  });
}

/** The lists of the shared frame and of a page, and a creature's texts: what may scroll by itself. */
const SCROLLERS = ".acks-extras-frame__list, .acks-extras-page__list, .acks-extras-monster__lore";

/** What takes the focus by itself, and brings its own place in a list into view. */
const FOCUSABLE = "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

/** @type {ResizeObserver | null} A list that has come to scroll, or to be read whole, takes the focus or leaves it as it stands. */
const scrolled = "ResizeObserver" in globalThis ? new ResizeObserver((entries) => {
  for (const target of new Set(entries.map((entry) => entry.target.closest(SCROLLERS) ?? entry.target))) {
    if (target.scrollHeight > target.clientHeight + 1 && [...target.querySelectorAll(FOCUSABLE)].every((el) => !el.checkVisibility({ visibilityProperty: true }))) target.setAttribute("tabindex", "0");
    else target.removeAttribute("tabindex");
  }
}) : null;

/**
 * Let the arrow keys scroll each list under `root` that is longer than its room and holds nothing to focus. A list on a
 * closed tab is judged as the tab opens.
 * @param {ParentNode} root
 */
function keyboardLists(root) {
  // Its rows are watched too: they can outgrow a list whose own box stands still.
  for (const list of root.querySelectorAll(SCROLLERS)) for (const el of [list, ...list.children]) scrolled?.observe(el);
}

/**
 * What every window of the module is given at each render: tabs the keyboard reaches, and lists it scrolls.
 * @param {Element | null | undefined} root the window's element; another module's or core's is left as it is
 */
export function keyboardWindow(root) {
  if (!root?.matches(".acks-extras")) return;
  keyboardTabs(root);
  keyboardLists(root);
}
