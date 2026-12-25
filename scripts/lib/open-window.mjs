// @ts-check
/* global foundry */
/**
 * One window of a class, found through Foundry's own registry. Every
 * ApplicationV2 with a fixed `id` in its `DEFAULT_OPTIONS` registers itself in
 * `foundry.applications.instances` under that id once its first render has
 * drawn, so "is it open" needs no module-level variable.
 */

/**
 * @template {foundry.applications.api.ApplicationV2.Any} T
 * @typedef {(new (options: object) => T) & {DEFAULT_OPTIONS: {id?: string | undefined}}} WindowClass  A window class built from its options.
 */

/**
 * The rendered window `AppClass` has open under its fixed id, or null.
 *
 * @template {foundry.applications.api.ApplicationV2.Any} T
 * @param {WindowClass<T>} AppClass  A class whose `DEFAULT_OPTIONS.id` is fixed.
 * @returns {T | null}
 */
export function openWindowOf(AppClass) {
  const id = AppClass.DEFAULT_OPTIONS.id;
  const open = id === undefined ? undefined : foundry.applications.instances.get(id);
  return open instanceof AppClass && open.rendered ? open : null;
}

/**
 * Opens the window a class keeps one of: the open one is passed to `whenOpen`
 * (to aim it at what this call asks for) and raised, otherwise a new one is
 * built from `options` and rendered.
 * @template {foundry.applications.api.ApplicationV2.Any} T
 * @param {WindowClass<T>} AppClass  A class whose `DEFAULT_OPTIONS.id` is fixed.
 * @param {object} [options]  Constructor options for a new window.
 * @param {((open: T) => void) | null} [whenOpen]  Applied to an open window before it is raised.
 * @returns {T} The window, rendering when it is new.
 */
export function openSingleton(AppClass, options = {}, whenOpen = null) {
  const open = openWindowOf(AppClass);
  if (open) {
    whenOpen?.(open);
    open.bringToFront();
    return open;
  }
  const app = new AppClass(options);
  void app.render({ force: true });
  return app;
}

/** The room left between a window and the one it opened to the side of, in px. */
const GAP = 8;

/**
 * Where a window goes so as not to cover another: level with it, on its left
 * where the screen has the room, else on its right. Null where the two do not
 * overlap, or where neither side has the room.
 * @param {{left: number, right: number, top: number, bottom: number, width: number}} own
 * @param {{left: number, right: number, top: number, bottom: number}} other
 * @param {number} screenWidth
 * @returns {{left: number, top: number} | null}
 */
function sideOf(own, other, screenWidth) {
  if (own.right <= other.left || own.left >= other.right || own.bottom <= other.top || own.top >= other.bottom) return null;
  const left = other.left - GAP - own.width;
  if (left >= 0) return { left, top: other.top };
  const right = other.right + GAP;
  return right + own.width <= screenWidth ? { left: right, top: other.top } : null;
}

/**
 * Opens or raises one of two windows that are worked together. One that opens
 * over the other moves to its side; one already open stays where it stands.
 * @param {foundry.applications.api.ApplicationV2.Any} app
 * @param {string} otherId  The fixed id of the window it is worked with.
 * @returns {Promise<void>}
 */
export async function openBeside(app, otherId) {
  const opening = !app.rendered;
  await app.render({ force: true });
  const other = foundry.applications.instances.get(otherId);
  if (!opening || !other?.rendered) return;
  const at = sideOf(app.element.getBoundingClientRect(), other.element.getBoundingClientRect(), document.documentElement.clientWidth);
  if (at) app.setPosition(at);
}

/**
 * The hand-off for a settings-menu entry: Foundry builds its own instance for
 * a menu, and a second window under an id already drawn would replace the open
 * one's registry entry. Call it from the menu class's `render` and render
 * only when it answers false.
 * @param {foundry.applications.api.ApplicationV2.Any} app  The menu's own instance.
 * @returns {boolean} true when another window with this id is open and was raised.
 */
export function raiseOpenSibling(app) {
  const open = foundry.applications.instances.get(app.id);
  if (!open || open === app || !open.rendered) return false;
  open.bringToFront();
  return true;
}
