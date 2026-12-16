// @ts-check
/**
 * The module's one way to raise a warning or an error notification, in two
 * kinds. Foundry's `Notifications#notify` also writes a notification to the
 * browser console unless the call passes `console: false`, and the e2e gate
 * fails a test on any console warning or error, so the kind is the decision of
 * whether the toast also reaches the console.
 *
 * A notification that answers a user action the rules refuse, or that guides
 * the user (a refusal, a missing selection, a permission the user lacks, a
 * book to import first), is `notifyGuidance`: it stays on screen and leaves
 * the console clean. A notification that reports a fault (something threw, a
 * write failed, data is corrupt or unexpected) is `notifyFault`: it keeps
 * Foundry's default, so the console records it and a test that provokes it
 * fails. Where the kind is unclear, it is a fault. `validate` refuses a raw
 * `ui.notifications` warn or error call anywhere else in `scripts/`.
 *
 * Both read `globalThis.ui` when called and take the level first, so a site
 * whose level is computed passes it through. Foundry-free; imports nothing.
 */

/** Levels that Foundry writes to the console as a warning or an error. */
const CONSOLE_LEVELS = new Set(["warn", "error"]);

/**
 * Core's notifications app, or null before `ui` holds it: `ui.notifications` is
 * set during setup, which the platform's types do not allow for.
 * @returns {foundry.applications.ui.Notifications | null}
 */
function notices() {
  return typeof ui === "undefined" ? null : ui.notifications;
}

/**
 * Raise a guidance or refusal notification: shown on screen, kept off the
 * console. An `info` level passes through with the options as given.
 * @param {"info"|"warn"|"error"} level
 * @param {string} message
 * @param {foundry.applications.ui.Notifications.NotifyOptions} [options]   Foundry's notification options; `console` is forced to false.
 * @returns {unknown} Whatever the notifications app returns, or undefined with no `ui`.
 */
export function notifyGuidance(level, message, options) {
  const shown = CONSOLE_LEVELS.has(level) ? { ...options, console: false } : options;
  return notices()?.[level](message, shown);
}

/**
 * Raise a fault notification: shown on screen and written to the console by
 * Foundry's default, so a gate that reads the console sees it.
 * @param {"info"|"warn"|"error"} level
 * @param {string} message
 * @param {foundry.applications.ui.Notifications.NotifyOptions} [options]   Foundry's notification options, passed through untouched.
 * @returns {unknown} Whatever the notifications app returns, or undefined with no `ui`.
 */
export function notifyFault(level, message, options) {
  const app = notices();
  if (!app) return undefined;
  return options === undefined ? app[level](message) : app[level](message, options);
}
