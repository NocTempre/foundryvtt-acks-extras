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
