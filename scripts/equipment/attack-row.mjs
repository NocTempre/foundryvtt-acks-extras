// @ts-check
/**
 * A row this feature adds to the system's attack window: the window's own
 * segmented group with one choice picked, placed above the direction. A row's
 * listener is heard before the window's change handler, which then builds the
 * throw again from the attack's context.
 */
import { actorToken } from "../lib/patches/attack-throw.mjs";
import { el } from "../lib/util.mjs";

/** The class of the system's attack window. */
export const ATTACK_DIALOG = "attack-throw-dialog";

/**
 * The attacker's own token on the map, or null.
 * @param {Actor.Implementation} actor
 * @returns {TokenDocument.Implementation | null}
 */
export function attackerToken(actor) {
  /** @type {unknown} */
  const token = actorToken(actor);
  return /** @type {TokenDocument.Implementation | null} */ (token);
}

/**
 * @typedef {object} Segments
 * @property {string} name  the radios' name
 * @property {string} label
 * @property {string} tip
 * @property {{value: string, label: string, off?: boolean}[]} options  `off` for one that cannot be picked now
 * @property {string} value  the one picked
 */

/**
 * A labelled row of choices, and the choice it shows.
 * @param {Segments} segments
 * @returns {{row: HTMLElement, picked: () => string | null}}
 */
export function segmentedRow({ name, label, tip, options, value }) {
  const row = el("div", "form-group");
  row.dataset["tooltipText"] = tip;
  const group = el("div", "form-fields attack-throw-segmented");
  for (const each of options) {
    const option = el("label", "attack-throw-segmented__option");
    const radio = /** @type {HTMLInputElement} */ (el("input"));
    radio.type = "radio";
    radio.name = name;
    radio.value = each.value;
    radio.defaultChecked = each.value === value;
    radio.disabled = each.off === true;
    option.append(radio, el("span", undefined, each.label));
    group.append(option);
  }
  row.append(el("label", undefined, label), group);
  return { row, picked: () => group.querySelector("input:checked")?.getAttribute("value") ?? null };
}

/**
 * The window's direction row, which a row of this feature goes above, once an
 * earlier drawing of that row is gone; null where the window shows none.
 * @param {HTMLElement} element
 * @param {string} rowClass  the class of the row about to be written
 * @returns {Element | null}
 */
export function placeAbove(element, rowClass) {
  for (const old of element.querySelectorAll(`.${rowClass}`)) old.remove();
  return element.querySelector('input[name="direction"]')?.closest(".form-group") ?? null;
}
