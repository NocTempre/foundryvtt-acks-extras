// @ts-check
/**
 * The press binder for a chat card's buttons: chat content is markup, so a
 * handler is attached to the element core builds from it, on
 * `renderChatMessageHTML`. A press stops the default action, runs the
 * handler (sync or async), logs a failure under the module id, and leaves the
 * button as the options say. Seat gates, removal of a button a seat may not
 * press and the card's own redraw stay with the caller; a card that rebuilds
 * its `.message-content` binds the fresh buttons after the rebuild.
 *
 * The click listener returns the press's whole promise chain, so a caller (or
 * a test) that awaits the listener sees the press finished. Foundry-free
 * apart from `console`; module-internal.
 */
import { MODULE_ID } from "./constants.mjs";

const FAILED = "a chat card button failed";

/** @typedef {HTMLElement & {disabled: boolean}} CardButton  A `<button>`, or whatever the card lays out as one. */

/** @typedef {(button: CardButton, event: Event) => unknown} CardPress  A press; its result is what `spent` reads. */

/**
 * @typedef {object} CardOptions
 * @property {boolean} [busy]  default true: disables the button while the press runs, then enables it again unless `spent` says the press used it up; with false the button is only disabled once `spent` says so
 * @property {(result: unknown) => unknown} [spent]  whether a press's result used the button up
 * @property {boolean} [board]  a right click runs the press too, which reads the board's ask from its event (`throw-dialog.mjs` `asksBoard`)
 * @property {string} [failed]  the line logged after the module id when the press throws, which also enables a button the press held
 */

/**
 * Bind one button's click, and its right click with `board`.
 * @param {CardButton} button
 * @param {CardPress} run
 * @param {CardOptions} [options]
 */
export function bindCardButton(button, run, { busy = true, spent = () => false, board = false, failed = FAILED } = {}) {
  /**
   * @param {Event} event
   * @returns {Promise<void>}
   */
  const press = (event) => {
    event.preventDefault();
    if (board) event.stopPropagation();
    if (busy) button.disabled = true;
    return new Promise((resolve) => {
      resolve(run(button, event));
    })
      .then((result) => {
        const used = Boolean(spent(result));
        if (busy || used) button.disabled = used;
      })
      .catch((/** @type {unknown} */ error) => {
        console.error(`${MODULE_ID} | ${failed}`, error);
        if (busy) button.disabled = false;
      });
  };
  for (const type of board ? ["click", "contextmenu"] : ["click"]) button.addEventListener(type, press);
}

/**
 * Bind every button under `root` that a selector names.
 * @param {{querySelectorAll?: ParentNode["querySelectorAll"]}|null} root  an element, or anything with `querySelectorAll`
 * @param {Record<string, CardPress | (CardOptions & {run: CardPress})>} handlers
 *   selector to the press that runs for each match, or to `{run, ...options}` where one selector differs from `defaults`
 * @param {CardOptions} [defaults]  `bindCardButton`'s options for every selector
 */
export function bindCardButtons(root, handlers, defaults = {}) {
  for (const [selector, entry] of Object.entries(handlers)) {
    const { run, ...own } = typeof entry === "function" ? { run: entry } : entry;
    /** @type {NodeListOf<CardButton> | never[]} */
    const buttons = root?.querySelectorAll?.(selector) ?? [];
    for (const button of buttons) bindCardButton(button, run, { ...defaults, ...own });
  }
}
