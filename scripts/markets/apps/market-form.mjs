/* global foundry */
/**
 * The one frame of the market's single-submit questions (buy, sell, commission,
 * venture trade): a template rendered into `DialogV2.input`, whose one button
 * submits the form. The template holds the fields and no footer; the dialog
 * draws the button. `disabled` leaves the button dead for a template that has
 * no fields to submit (nothing to buy, nothing to trade); `why` greys it while
 * a rule refuses what the form holds, and says the reason beside it.
 */
import { holdForm } from "../../lib/greyed.mjs";
import { whyShut } from "../engine/refusal.mjs";

/** The classes every market question names, so its window gets the market frame and the scroll contract. */
const CLASSES = ["acks-ui", "acks-extras", "acks-extras-markets-dialog", "acks-extras-scroll"];

/**
 * Hold the button to the fields the form refuses: Foundry answers its press
 * before the browser has looked at them. The page that holds one is opened,
 * since the browser cannot point at a field while its page is hidden.
 * @param {foundry.applications.api.ApplicationV2.Any} dialog
 */
function showRefused(dialog) {
  dialog.element.addEventListener("invalid", (event) => {
    const page = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (event.target).closest(".tab[data-tab]"));
    if (page && !page.classList.contains("active")) dialog.changeTab(page.dataset["tab"] ?? "", page.dataset["group"] ?? "");
  }, true);
  dialog.element.addEventListener("click", (event) => {
    const form = /** @type {HTMLElement} */ (event.target).closest("button")?.closest("footer") ? dialog.element.querySelector("form") : null;
    if (!form || form.checkValidity()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    form.reportValidity();
  }, true);
}

/**
 * Ask a market question and answer what the form held.
 * @param {object} opts
 * @param {string} opts.title        the window title
 * @param {string} opts.template     the template path
 * @param {object} opts.context      what the template renders with
 * @param {string} opts.label        the submit button's words
 * @param {string} opts.icon         the submit button's icon class
 * @param {boolean} [opts.disabled]  the button is dead
 * @param {boolean} [opts.rolls]     the press throws dice, and the button says so
 * @param {"prompt"|"form"|"board"} [opts.size]  the window's opening size, by its name in the style board
 * @param {(root: HTMLElement) => void} [opts.wire]  wires the drawn form, where one field waits on another
 * @param {(values: Record<string, unknown>) => {error: string} | null} [opts.why]  the rule that refuses what the form holds, or null
 * @returns {Promise<object|null>} the form's fields, expanded by name, with `passes` where the Judge's right click sent it, or null when dismissed
 */
export async function askMarketForm({ title, template, context, label, icon, disabled = false, rolls = false, size = "prompt", wire, why }) {
  const content = await foundry.applications.handlebars.renderTemplate(template, context);
  let passed = () => false;
  const data = await foundry.applications.api.DialogV2.input({
    classes: [...CLASSES, "acks-extras-scroll", `acks-extras-win--${size}`],
    window: { title },
    content,
    ok: { label, icon, disabled, ...(rolls ? { class: "acks-btn--roll" } : {}) },
    render: (/** @type {Event} */ _event, /** @type {foundry.applications.api.ApplicationV2.Any} */ dialog) => {
      showRefused(dialog);
      wire?.(dialog.element);
      if (why) passed = holdForm(dialog.element, () => whyShut(why(foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(/** @type {HTMLFormElement} */ (dialog.element.querySelector("form"))).object))));
    },
  });
  return data && typeof data === "object" ? { ...foundry.utils.expandObject(data), ...(passed() ? { passes: true } : {}) } : null;
}
