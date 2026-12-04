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

/**
 * Bind one button's click.
 * @param {HTMLElement} button
 * @param {(button: HTMLElement, event: Event) => unknown} run  the press; its result is what `spent` reads
 * @param {{busy?: boolean, spent?: (result: unknown) => boolean, failed?: string}} [options]
 *   `busy` (default true) disables the button while the press runs, then enables it again unless `spent` says the
 *   press used it up; with `busy` false the button is only disabled once `spent` says so. `failed` is the line
 *   logged after the module id when the press throws, which also enables a button the press held.
 */
export function bindCardButton(button, run, { busy = true, spent = () => false, failed = FAILED } = {}) {
  button.addEventListener("click", (event) => {
    event.preventDefault();
    if (busy) button.disabled = true;
    return new Promise((resolve) => resolve(run(button, event)))
      .then((result) => {
        const used = !!spent(result);
        if (busy || used) button.disabled = used;
      })
      .catch((err) => {
        console.error(`${MODULE_ID} | ${failed}`, err);
        if (busy) button.disabled = false;
      });
  });
}

/**
 * Bind every button under `root` that a selector names.
 * @param {{querySelectorAll?: Function}|null} root  an element, or anything with `querySelectorAll`
 * @param {Record<string, Function|{run: Function, busy?: boolean, spent?: Function, failed?: string}>} handlers
 *   selector to the press that runs for each match, or to `{run, ...options}` where one selector differs from `defaults`
 * @param {{busy?: boolean, spent?: Function, failed?: string}} [defaults]  `bindCardButton`'s options for every selector
 */
export function bindCardButtons(root, handlers, defaults = {}) {
  for (const [selector, entry] of Object.entries(handlers)) {
    const { run, ...own } = typeof entry === "function" ? { run: entry } : entry;
    for (const button of root?.querySelectorAll?.(selector) ?? []) bindCardButton(button, run, { ...defaults, ...own });
  }
}
